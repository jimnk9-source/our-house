import { doc, getDoc, onSnapshot, setDoc } from 'firebase/firestore';
import { getDb, isFirebaseConfigured } from './firebase';
import { FurnitureStoreData } from './furnitureTypes';

const API_URL = '/api/furniture';
const LOCAL_STORAGE_KEY = 'vico_our_house_furniture_v1';
const FIRESTORE_COLLECTION = 'houses';
const FIRESTORE_DOC_ID = 'main';

export const isCloudStorageEnabled = isFirebaseConfigured;

/**
 * Firestore는 undefined 값을 허용하지 않으므로 JSON 왕복으로 깨끗하게 직렬화
 */
function sanitizeStore(raw: unknown): FurnitureStoreData {
  if (!raw || typeof raw !== 'object') {
    return { templates: [], placed: [] };
  }
  const obj = raw as Partial<FurnitureStoreData>;
  const cleanTemplates = Array.isArray(obj.templates)
    ? JSON.parse(JSON.stringify(obj.templates))
    : [];
  const cleanPlaced = Array.isArray(obj.placed)
    ? JSON.parse(JSON.stringify(obj.placed))
    : [];
  return {
    templates: cleanTemplates,
    placed: cleanPlaced,
    updatedAt: typeof obj.updatedAt === 'number' ? obj.updatedAt : undefined,
  };
}

function cacheLocal(data: FurnitureStoreData) {
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(data));
  } catch {
    // ignore quota errors
  }
}

function readLocal(): FurnitureStoreData {
  try {
    const saved = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (saved) {
      return sanitizeStore(JSON.parse(saved));
    }
  } catch {
    // ignore parse errors
  }
  return { templates: [], placed: [] };
}

async function loadFromLocalApi(): Promise<FurnitureStoreData | null> {
  try {
    const res = await fetch(API_URL, { cache: 'no-store' });
    if (!res.ok) return null;
    const data = sanitizeStore(await res.json());
    cacheLocal(data);
    return data;
  } catch {
    return null;
  }
}

/**
 * 공용 가구/배치 데이터 로드
 * 1) Firebase Firestore 설정 시 단일 문서(`houses/main`) 조회 (읽기 1회)
 * 2) 문서가 아직 없거나 오프라인이면 로컬 서버 API(`/api/furniture`) 또는 localStorage 폴백
 */
export async function loadFurnitureData(): Promise<FurnitureStoreData> {
  const db = getDb();
  if (db) {
    try {
      const ref = doc(db, FIRESTORE_COLLECTION, FIRESTORE_DOC_ID);
      const snap = await getDoc(ref);
      if (snap.exists()) {
        const data = sanitizeStore(snap.data());
        cacheLocal(data);
        return data;
      }
      // Firestore에 아직 문서가 없을 때 로컬에 만들어 둔 가구가 있다면 불러와 보여줌
      const apiFallback = await loadFromLocalApi();
      if (apiFallback) return apiFallback;
      return { templates: [], placed: [] };
    } catch {
      // 권한/네트워크 오류 시 폴백
    }
  }

  const fromApi = await loadFromLocalApi();
  if (fromApi) return fromApi;

  return readLocal();
}

/**
 * 실시간 동기화 구독 (Firebase Firestore 전용)
 * 최초 연결 시 현재 데이터를 즉시 내려주고(읽기 1회),
 * 이후 다른 기기에서 가구를 만들거나 이동/수정하면 자동으로 실시간 반영됨.
 */
export function subscribeFurnitureData(
  onUpdate: (data: FurnitureStoreData, exists: boolean) => void,
  onError?: (err: unknown) => void,
): () => void {
  const db = getDb();
  if (!db) return () => {};

  const ref = doc(db, FIRESTORE_COLLECTION, FIRESTORE_DOC_ID);
  return onSnapshot(
    ref,
    (snap) => {
      // 내 기기에서 방금 쓴 낙관적 업데이트는 무시
      if (snap.metadata.hasPendingWrites) return;
      if (!snap.exists()) {
        onUpdate({ templates: [], placed: [] }, false);
        return;
      }
      const data = sanitizeStore(snap.data());
      cacheLocal(data);
      onUpdate(data, true);
    },
    (err) => {
      onError?.(err);
    },
  );
}

/**
 * 공용 가구/배치 데이터 저장
 * 1) localStorage 즉시 캐시
 * 2) Firebase Firestore 단일 문서(`houses/main`) 쓰기 (쓰기 1회)
 * 3) 로컬 개발 서버가 떠 있으면 `/api/furniture` 백업 동기화 (정적 배포 환경에선 조용히 무시)
 */
export async function saveFurnitureData(data: FurnitureStoreData): Promise<boolean> {
  const payload = sanitizeStore({
    templates: data.templates,
    placed: data.placed,
    updatedAt: Date.now(),
  });

  cacheLocal(payload);

  const db = getDb();
  let savedRemote = false;

  if (db) {
    try {
      const ref = doc(db, FIRESTORE_COLLECTION, FIRESTORE_DOC_ID);
      await setDoc(ref, payload);
      savedRemote = true;
    } catch {
      savedRemote = false;
    }
  }

  // 개발 환경(Vite 로컬 서버)에서는 data/furniture.json에도 백업 저장
  if (import.meta.env.DEV) {
    try {
      const res = await fetch(API_URL, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!db) savedRemote = res.ok;
    } catch {
      // ignore
    }
  }

  return savedRemote;
}
