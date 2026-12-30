import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { HouseScene, PlacedTransformPatch, PlayerState } from './house/HouseScene';
import {
  DEFAULT_HEIGHT_CM,
  HEIGHT_STEP_CM,
  MAX_HEIGHT_CM,
  MIN_HEIGHT_CM,
  SPAWN_POINT,
} from './house/plan';
import {
  FurnitureTemplate,
  getTemplateSizeCm,
  PlacedFurniture,
  round1,
  uid,
} from './house/furnitureTypes';
import {
  isCloudStorageEnabled,
  loadFurnitureData,
  saveFurnitureData,
  subscribeFurnitureData,
} from './house/furnitureStorage';
import FurnitureEditor from './components/FurnitureEditor';

const MOBILE_LOOK_SENSITIVITY = 0.0042;
const TAP_MOVE_THRESHOLD_PX = 10;
const TAP_MAX_DURATION_MS = 320;
const SAVE_DEBOUNCE_MS = 350;

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<HouseScene | null>(null);

  const [player, setPlayer] = useState<PlayerState>({
    x: SPAWN_POINT.x,
    z: SPAWN_POINT.z,
    yaw: SPAWN_POINT.yaw,
    heightCm: DEFAULT_HEIGHT_CM,
    eyeHeightCm: DEFAULT_HEIGHT_CM - 10,
    heightTick: 0,
    roomName: '현관',
    roomNumber: '1',
    nearbyDoorLabel: null,
    pointerLocked: false,
  });

  // 가구 데이터 & UI 상태
  const [storeLoaded, setStoreLoaded] = useState(false);
  const [templates, setTemplates] = useState<FurnitureTemplate[]>([]);
  const [placed, setPlaced] = useState<PlacedFurniture[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<FurnitureTemplate | null>(null);
  const [selectedPlacedId, setSelectedPlacedId] = useState<string | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const dirtySaveRef = useRef(false);
  const gizmoTouchId = useRef<number | null>(null);

  const [isTouchDevice, setIsTouchDevice] = useState(false);
  const [isPortrait, setIsPortrait] = useState(false);
  const [dismissRotate, setDismissRotate] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const onFsChange = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element | null };
      setIsFullscreen(Boolean(document.fullscreenElement || doc.webkitFullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange as EventListener);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange as EventListener);
    };
  }, []);

  const handleToggleFullscreen = useCallback(() => {
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    const root = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };
    if (document.fullscreenElement || doc.webkitFullscreenElement) {
      if (document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      } else {
        doc.webkitExitFullscreen?.();
      }
    } else if (root.requestFullscreen) {
      root.requestFullscreen().catch(() => {});
    } else {
      root.webkitRequestFullscreen?.();
    }
  }, []);

  // Mobile joystick UI state
  const joyWrapRef = useRef<HTMLDivElement | null>(null);
  const joyTouchId = useRef<number | null>(null);
  const joyCenter = useRef({ x: 0, y: 0 });
  const [joyKnob, setJoyKnob] = useState({ x: 0, y: 0 });

  // Mobile look / direct-door-tap touch state
  const lookTouch = useRef<{
    id: number | null;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    startTime: number;
    moved: boolean;
  }>({
    id: null,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    startTime: 0,
    moved: false,
  });

  const flashNotice = useCallback((text: string) => {
    setSaveNotice(text);
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      setSaveNotice(null);
      noticeTimerRef.current = null;
    }, 1800);
  }, []);

  const editorOpenRef = useRef(false);
  editorOpenRef.current = editorOpen;
  const lastSavedAtRef = useRef(0);

  // 초기 공유 가구 데이터 로드 + 실시간 동기화
  useEffect(() => {
    let active = true;

    if (isCloudStorageEnabled) {
      let seededChecked = false;
      const unsubscribe = subscribeFurnitureData(
        (data, exists) => {
          if (!active) return;
          if (!exists && !seededChecked) {
            seededChecked = true;
            // Firestore 문서가 아직 비어있다면 로컬 백업(data/furniture.json)을 불러와 표시
            loadFurnitureData().then((fallback) => {
              if (!active) return;
              setTemplates(fallback.templates);
              setPlaced(fallback.placed);
              setStoreLoaded(true);
            });
            return;
          }
          seededChecked = true;
          // 내 기기에서 저장 대기/편집 중인 상태라면 원격 에코로 덮어쓰지 않음
          if (dirtySaveRef.current || editorOpenRef.current) return;
          if (typeof data.updatedAt === 'number' && data.updatedAt < lastSavedAtRef.current) {
            return;
          }
          if (typeof data.updatedAt === 'number') {
            lastSavedAtRef.current = data.updatedAt;
          }
          setTemplates(data.templates);
          setPlaced(data.placed);
          setStoreLoaded(true);
        },
        () => {
          // 권한/네트워크 오류 시 로컬 폴백
          loadFurnitureData().then((fallback) => {
            if (!active) return;
            setTemplates(fallback.templates);
            setPlaced(fallback.placed);
            setStoreLoaded(true);
          });
        },
      );
      return () => {
        active = false;
        unsubscribe();
      };
    }

    loadFurnitureData().then((data) => {
      if (!active) return;
      setTemplates(data.templates);
      setPlaced(data.placed);
      setStoreLoaded(true);
    });
    return () => {
      active = false;
    };
  }, []);

  // 로컬 서버 모드일 때만 탭 복귀 시 최신 데이터 재조회 (Firebase는 실시간 구독이 처리)
  useEffect(() => {
    if (isCloudStorageEnabled) return;
    const onVisible = () => {
      if (document.visibilityState === 'visible' && !editorOpenRef.current && !dirtySaveRef.current) {
        loadFurnitureData().then((data) => {
          setTemplates(data.templates);
          setPlaced(data.placed);
        });
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  // 디바운스 자동 저장 (실제 변경 시에만 1회 저장 → Firebase 쓰기 한도 극최소화!)
  useEffect(() => {
    if (!storeLoaded || !dirtySaveRef.current) return;
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      dirtySaveRef.current = false;
      const ts = Date.now();
      lastSavedAtRef.current = ts;
      saveFurnitureData({ templates, placed, updatedAt: ts });
    }, SAVE_DEBOUNCE_MS);
    return () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
    };
  }, [storeLoaded, templates, placed]);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const checkDevice = () => {
      const touch =
        'ontouchstart' in window ||
        navigator.maxTouchPoints > 0 ||
        window.matchMedia('(pointer: coarse)').matches;
      setIsTouchDevice(touch);
      setIsPortrait(window.innerHeight > window.innerWidth);
    };
    checkDevice();
    window.addEventListener('resize', checkDevice);
    window.addEventListener('orientationchange', checkDevice);
    return () => {
      window.removeEventListener('resize', checkDevice);
      window.removeEventListener('orientationchange', checkDevice);
    };
  }, []);

  const handleToggleMenu = useCallback(() => {
    sceneRef.current?.exitPointerLock();
    setMenuOpen((prev) => !prev);
  }, []);

  const handleTransformCommit = useCallback((id: string, patch: PlacedTransformPatch) => {
    dirtySaveRef.current = true;
    setPlaced((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  }, []);

  useEffect(() => {
    if (!mountRef.current) return;
    const hs = new HouseScene(mountRef.current, {
      onStateChange: (st) => setPlayer(st),
      onSelectFurniture: (id) => {
        setSelectedPlacedId(id);
        if (id) setMenuOpen(false);
      },
      onTransformFurnitureCommit: handleTransformCommit,
      onOpenFurnitureMenu: handleToggleMenu,
    });
    sceneRef.current = hs;
    return () => {
      hs.dispose();
      sceneRef.current = null;
    };
  }, [handleTransformCommit, handleToggleMenu]);

  // 가구 3D 씬 동기화
  useEffect(() => {
    sceneRef.current?.syncFurniture(templates, placed, selectedPlacedId);
  }, [templates, placed, selectedPlacedId]);

  // 에디터 열릴 때 집 3D 씬 일시정지 (노트북 GPU/CPU 절약!)
  useEffect(() => {
    sceneRef.current?.setPaused(editorOpen);
  }, [editorOpen]);

  const selectedPlaced = useMemo(
    () => placed.find((p) => p.id === selectedPlacedId) ?? null,
    [placed, selectedPlacedId],
  );
  const selectedTemplate = useMemo(
    () => (selectedPlaced ? templates.find((t) => t.id === selectedPlaced.templateId) ?? null : null),
    [selectedPlaced, templates],
  );
  const selectedBaseSize = useMemo(
    () => (selectedTemplate ? getTemplateSizeCm(selectedTemplate.blocks) : { w: 100, h: 100, d: 100 }),
    [selectedTemplate],
  );

  // === 가구 만들기 / 수정 / 삭제 / 집에 배치 ===
  const openCreateEditor = () => {
    sceneRef.current?.exitPointerLock();
    setMenuOpen(false);
    setSelectedPlacedId(null);
    setEditingTemplate(null);
    setEditorOpen(true);
  };

  const openEditEditor = (tpl: FurnitureTemplate, e: React.MouseEvent) => {
    e.stopPropagation();
    sceneRef.current?.exitPointerLock();
    setMenuOpen(false);
    setSelectedPlacedId(null);
    setEditingTemplate(tpl);
    setEditorOpen(true);
  };

  const handleEditorComplete = (saved: FurnitureTemplate) => {
    dirtySaveRef.current = true;
    setTemplates((prev) => {
      const exists = prev.some((t) => t.id === saved.id);
      if (exists) {
        return prev.map((t) => (t.id === saved.id ? saved : t));
      }
      return [...prev, saved];
    });
    if (editingTemplate) {
      setPlaced((prev) =>
        prev.map((p) => (p.templateId === saved.id ? { ...p, name: saved.name } : p)),
      );
    }
    setEditorOpen(false);
    setEditingTemplate(null);
    setMenuOpen(true);
    flashNotice(`"${saved.name}" 저장됨`);
  };

  const handleDeleteTemplate = (tpl: FurnitureTemplate, e: React.MouseEvent) => {
    e.stopPropagation();
    dirtySaveRef.current = true;
    setTemplates((prev) => prev.filter((t) => t.id !== tpl.id));
    setPlaced((prev) => {
      const next = prev.filter((p) => p.templateId !== tpl.id);
      if (selectedPlaced && selectedPlaced.templateId === tpl.id) {
        setSelectedPlacedId(null);
      }
      return next;
    });
    flashNotice(`"${tpl.name}" 삭제됨`);
  };

  const handlePlaceTemplate = (tpl: FurnitureTemplate) => {
    const spot = sceneRef.current?.getSuggestedPlacement() ?? { x: 0, z: -1.5, rotY: 0 };
    const newItem: PlacedFurniture = {
      id: uid('pf'),
      templateId: tpl.id,
      name: tpl.name,
      x: spot.x,
      y: 0,
      z: spot.z,
      rotY: spot.rotY,
      scaleX: 1,
      scaleY: 1,
      scaleZ: 1,
    };
    dirtySaveRef.current = true;
    setPlaced((prev) => [...prev, newItem]);
    setSelectedPlacedId(newItem.id);
    setMenuOpen(false);
    flashNotice(`"${tpl.name}" 배치됨`);
  };

  const handleRemoveSelectedPlaced = () => {
    if (!selectedPlacedId) return;
    const name = selectedPlaced?.name ?? '가구';
    dirtySaveRef.current = true;
    setPlaced((prev) => prev.filter((p) => p.id !== selectedPlacedId));
    setSelectedPlacedId(null);
    flashNotice(`"${name}" 제거됨`);
  };

  // === 모바일 왼쪽 가상 조이스틱 ===
  const JOY_RADIUS = 44;
  const handleJoyStart = (e: React.TouchEvent) => {
    e.stopPropagation();
    if (joyTouchId.current !== null) return;
    const touch = e.changedTouches[0];
    joyTouchId.current = touch.identifier;
    const rect = joyWrapRef.current?.getBoundingClientRect();
    if (rect) {
      joyCenter.current = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    } else {
      joyCenter.current = { x: touch.clientX, y: touch.clientY };
    }
  };

  const handleJoyMove = (e: React.TouchEvent) => {
    e.stopPropagation();
    if (joyTouchId.current === null) return;
    const touch = Array.from(e.changedTouches).find((t) => t.identifier === joyTouchId.current);
    if (!touch) return;
    const dx = touch.clientX - joyCenter.current.x;
    const dy = touch.clientY - joyCenter.current.y;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(dist, JOY_RADIUS);
    const nx = dist > 0 ? (dx / dist) * clamped : 0;
    const ny = dist > 0 ? (dy / dist) * clamped : 0;
    setJoyKnob({ x: nx, y: ny });
    sceneRef.current?.setMobileMove(nx / JOY_RADIUS, -ny / JOY_RADIUS);
  };

  const handleJoyEnd = (e: React.TouchEvent) => {
    e.stopPropagation();
    const ended = Array.from(e.changedTouches).some((t) => t.identifier === joyTouchId.current);
    if (!ended) return;
    joyTouchId.current = null;
    setJoyKnob({ x: 0, y: 0 });
    sceneRef.current?.setMobileMove(0, 0);
  };

  // === 모바일 시점 전환(드래그) 및 가구 기즈모 드래그 / 가구·문 직접 터치 구분 ===
  const handleLookStart = (e: React.TouchEvent) => {
    if (gizmoTouchId.current !== null || lookTouch.current.id !== null) return;
    const touch = e.changedTouches[0];
    // 선택된 가구의 3종 통합 기즈모 핸들 터치 시 카메라 회전 대신 기즈모 조작
    if (sceneRef.current?.tryStartGizmoDrag(touch.clientX, touch.clientY, touch.identifier)) {
      gizmoTouchId.current = touch.identifier;
      return;
    }
    lookTouch.current = {
      id: touch.identifier,
      startX: touch.clientX,
      startY: touch.clientY,
      lastX: touch.clientX,
      lastY: touch.clientY,
      startTime: performance.now(),
      moved: false,
    };
  };

  const handleLookMove = (e: React.TouchEvent) => {
    if (gizmoTouchId.current !== null) {
      const gTouch = Array.from(e.changedTouches).find((t) => t.identifier === gizmoTouchId.current);
      if (gTouch) {
        sceneRef.current?.moveGizmoDrag(gTouch.clientX, gTouch.clientY, gTouch.identifier);
      }
      return;
    }
    const state = lookTouch.current;
    if (state.id === null) return;
    const touch = Array.from(e.changedTouches).find((t) => t.identifier === state.id);
    if (!touch) return;

    if (!state.moved) {
      const totalDist = Math.hypot(touch.clientX - state.startX, touch.clientY - state.startY);
      if (totalDist > TAP_MOVE_THRESHOLD_PX) {
        state.moved = true;
      } else {
        return;
      }
    }

    const dx = touch.clientX - state.lastX;
    const dy = touch.clientY - state.lastY;
    state.lastX = touch.clientX;
    state.lastY = touch.clientY;
    sceneRef.current?.rotateLook(dx, dy, MOBILE_LOOK_SENSITIVITY);
  };

  const handleLookEnd = (e: React.TouchEvent) => {
    if (gizmoTouchId.current !== null) {
      const gTouch = Array.from(e.changedTouches).find((t) => t.identifier === gizmoTouchId.current);
      if (gTouch) {
        sceneRef.current?.endGizmoDrag(gTouch.identifier);
        gizmoTouchId.current = null;
      }
      return;
    }
    const state = lookTouch.current;
    if (state.id === null) return;
    const touch = Array.from(e.changedTouches).find((t) => t.identifier === state.id);
    if (!touch) return;

    const elapsed = performance.now() - state.startTime;
    const isTap = !state.moved && elapsed <= TAP_MAX_DURATION_MS;
    state.id = null;

    if (isTap) {
      sceneRef.current?.tryTapAt(touch.clientX, touch.clientY);
    }
  };

  const curW = selectedPlaced ? round1(selectedBaseSize.w * selectedPlaced.scaleX) : 0;
  const curD = selectedPlaced ? round1(selectedBaseSize.d * selectedPlaced.scaleZ) : 0;
  const curH = selectedPlaced ? round1(selectedBaseSize.h * selectedPlaced.scaleY) : 0;

  return (
    <div className="app-root">
      <div ref={mountRef} className="canvas-container" />

      {!editorOpen && <div className="crosshair" />}

      {/* 저장 알림 토스트 */}
      {saveNotice && !editorOpen && (
        <div className="save-toast">{saveNotice}</div>
      )}

      {/* 오른쪽 위 전체화면 토글 버튼 */}
      {!editorOpen && (
        <button
          type="button"
          className="fullscreen-btn"
          onClick={handleToggleFullscreen}
          onMouseDown={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          aria-label={isFullscreen ? '전체화면 종료' : '전체화면'}
          title={isFullscreen ? '전체화면 종료' : '전체화면'}
        >
          {isFullscreen ? (
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3" />
            </svg>
          ) : (
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
            </svg>
          )}
        </button>
      )}

      {/* 모바일 왼쪽 위 + 버튼 */}
      {!editorOpen && isTouchDevice && (
        <button
          type="button"
          className={`fab-plus${menuOpen ? ' active' : ''}`}
          onClick={handleToggleMenu}
          onTouchStart={(e) => e.stopPropagation()}
          aria-label="가구 메뉴"
        >
          {menuOpen ? '×' : '+'}
        </button>
      )}

      {/* 왼쪽 위 가구 팝업 (PC: + 키, 모바일: + 버튼) */}
      {!editorOpen && menuOpen && (
        <div
          className={`furniture-popup${isTouchDevice ? ' with-fab' : ''}`}
          onMouseDown={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
        >
          <div className="fp-header">
            <span className="fp-title">만든 가구</span>
            <div className="fp-header-actions">
              <button type="button" className="fp-create-btn" onClick={openCreateEditor}>
                만들기
              </button>
              <button
                type="button"
                className="fp-close-btn"
                onClick={() => setMenuOpen(false)}
                aria-label="닫기"
              >
                ×
              </button>
            </div>
          </div>

          {templates.length === 0 ? (
            <div className="fp-empty">
              <p>아직 만든 가구가 없어요.</p>
              <button type="button" className="fp-create-btn wide" onClick={openCreateEditor}>
                + 새 가구 만들기
              </button>
            </div>
          ) : (
            <div className="fp-list">
              {templates.map((tpl) => {
                const sz = getTemplateSizeCm(tpl.blocks);
                const mainColor = tpl.blocks[0]?.color ?? '#b8946e';
                return (
                  <div
                    key={tpl.id}
                    className="fp-item"
                    onClick={() => handlePlaceTemplate(tpl)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handlePlaceTemplate(tpl);
                    }}
                  >
                    <div className="fp-item-swatch" style={{ background: mainColor }}>
                      <span>{tpl.blocks.length}</span>
                    </div>
                    <div className="fp-item-info">
                      <div className="fp-item-name">{tpl.name}</div>
                      <div className="fp-item-size">
                        {sz.w} × {sz.d} × {sz.h} cm
                      </div>
                    </div>
                    <div className="fp-item-btns">
                      <button
                        type="button"
                        className="fp-mini-btn"
                        onClick={(e) => openEditEditor(tpl, e)}
                      >
                        수정
                      </button>
                      <button
                        type="button"
                        className="fp-mini-btn danger"
                        onClick={(e) => handleDeleteTemplate(tpl, e)}
                      >
                        삭제
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 집에 배치된 가구 선택 시 하단 컴팩트 바 (이동·회전·크기는 3종 3D 기즈모로 직접 조작) */}
      {!editorOpen && selectedPlaced && (
        <div
          className="placed-panel compact"
          onMouseDown={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
        >
          <div className="pp-title-wrap">
            <strong>{selectedPlaced.name}</strong>
            <span className="pp-dim">
              {curW} × {curD} × {curH} cm
            </span>
          </div>
          <div className="pp-actions">
            <button
              type="button"
              className="ed-btn danger small"
              onClick={handleRemoveSelectedPlaced}
            >
              삭제
            </button>
            <button
              type="button"
              className="ed-btn primary small"
              onClick={() => setSelectedPlacedId(null)}
            >
              완료
            </button>
          </div>
        </div>
      )}

      {/* 모바일 터치 조작 레이어 */}
      {!editorOpen && isTouchDevice && (
        <>
          <div
            className="touch-look-zone"
            onTouchStart={handleLookStart}
            onTouchMove={handleLookMove}
            onTouchEnd={handleLookEnd}
            onTouchCancel={handleLookEnd}
          />

          <div className="mobile-height-controls">
            <button
              type="button"
              className="height-btn"
              disabled={player.heightCm >= MAX_HEIGHT_CM}
              onClick={() => sceneRef.current?.adjustHeight(HEIGHT_STEP_CM)}
              onTouchStart={(e) => e.stopPropagation()}
              aria-label="시점 위로 10cm"
            >
              ▲
            </button>
            <button
              type="button"
              className="height-btn"
              disabled={player.heightCm <= MIN_HEIGHT_CM}
              onClick={() => sceneRef.current?.adjustHeight(-HEIGHT_STEP_CM)}
              onTouchStart={(e) => e.stopPropagation()}
              aria-label="시점 아래로 10cm"
            >
              ▼
            </button>
          </div>

          <div
            ref={joyWrapRef}
            className="joystick-zone"
            onTouchStart={handleJoyStart}
            onTouchMove={handleJoyMove}
            onTouchEnd={handleJoyEnd}
            onTouchCancel={handleJoyEnd}
          >
            <div className="joystick-base">
              <div
                className="joystick-knob"
                style={{ transform: `translate(${joyKnob.x}px, ${joyKnob.y}px)` }}
              />
            </div>
          </div>
        </>
      )}

      {/* 가구 제작 에디터 전체 화면 전환 */}
      {editorOpen && (
        <FurnitureEditor
          initialTemplate={editingTemplate}
          defaultName={`가구 ${templates.length + 1}`}
          onComplete={handleEditorComplete}
          onCancel={() => {
            setEditorOpen(false);
            setEditingTemplate(null);
          }}
        />
      )}

      {/* 모바일 세로모드일 때 가로모드 권장 안내 */}
      {isTouchDevice && isPortrait && !dismissRotate && !editorOpen && (
        <div className="rotate-overlay">
          <div className="rotate-box">
            <div className="rotate-icon">📱↻</div>
            <h2>가로 모드로 돌려주세요</h2>
            <p>
              모바일에서는 왼쪽 이동·높이 버튼과 오른쪽 시점 전환을
              <br />
              가로 화면에서 가장 편하게 사용할 수 있습니다.
            </p>
            <button type="button" className="hud-btn primary" onClick={() => setDismissRotate(true)}>
              그대로 보기
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
