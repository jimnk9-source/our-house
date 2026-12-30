export interface FurnitureBlock {
  id: string;
  /** 중심 X (cm) */
  x: number;
  /** 하단 기준이 아닌 중심 Y (cm, 바닥=0) */
  y: number;
  /** 중심 Z (cm) */
  z: number;
  /** 가로 X (cm) */
  w: number;
  /** 높이 Y (cm) */
  h: number;
  /** 깊이 Z (cm) */
  d: number;
  /** 회전 (도, degree) */
  rotX?: number;
  rotY?: number;
  rotZ?: number;
  /** 헥스 색상 */
  color: string;
}

export interface FurnitureTemplate {
  id: string;
  name: string;
  blocks: FurnitureBlock[];
  createdAt: number;
}

export interface PlacedFurniture {
  id: string;
  templateId: string;
  name: string;
  /** 집 월드 X (m) */
  x: number;
  /** 집 월드 바닥 높이 Y (m, 보통 0) */
  y: number;
  /** 집 월드 Z (m) */
  z: number;
  /** Y축 회전 (도, degree) */
  rotY: number;
  /** 선택적 X/Z 회전 (도, degree) */
  rotX?: number;
  rotZ?: number;
  /** X/Y/Z 스케일 배율 (1 = 원본 cm 크기 그대로) */
  scaleX: number;
  scaleY: number;
  scaleZ: number;
}

export interface FurnitureStoreData {
  templates: FurnitureTemplate[];
  placed: PlacedFurniture[];
  updatedAt?: number;
}

export interface SizeCm {
  w: number;
  h: number;
  d: number;
}

export const BLOCK_COLOR_PRESETS = [
  { label: '우드', hex: '#b8946e' },
  { label: '월넛', hex: '#7a5c42' },
  { label: '화이트', hex: '#eceae4' },
  { label: '그레이', hex: '#9ea3a8' },
  { label: '차콜', hex: '#3d4045' },
  { label: '세이지', hex: '#8fa396' },
];

export function uid(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function createDefaultBlock(index = 0): FurnitureBlock {
  return {
    id: uid('blk'),
    x: 0,
    y: 25 + index * 4,
    z: 0,
    w: 80,
    h: 50,
    d: 50,
    color: BLOCK_COLOR_PRESETS[0].hex,
  };
}

/** 가구 템플릿의 전체 바운딩 크기(cm) 계산 */
export function getTemplateSizeCm(blocks: FurnitureBlock[]): SizeCm {
  if (blocks.length === 0) return { w: 0, h: 0, d: 0 };
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const b of blocks) {
    minX = Math.min(minX, b.x - b.w / 2);
    maxX = Math.max(maxX, b.x + b.w / 2);
    minY = Math.min(minY, b.y - b.h / 2);
    maxY = Math.max(maxY, b.y + b.h / 2);
    minZ = Math.min(minZ, b.z - b.d / 2);
    maxZ = Math.max(maxZ, b.z + b.d / 2);
  }
  return {
    w: Math.round(maxX - minX),
    h: Math.round(maxY - minY),
    d: Math.round(maxZ - minZ),
  };
}

/** 블럭 묶음의 최저 Y를 바닥(0)에 맞추고, XZ 중심을 원점으로 정규화 */
export function normalizeBlocks(blocks: FurnitureBlock[]): FurnitureBlock[] {
  if (blocks.length === 0) return [];
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const b of blocks) {
    minX = Math.min(minX, b.x - b.w / 2);
    maxX = Math.max(maxX, b.x + b.w / 2);
    minY = Math.min(minY, b.y - b.h / 2);
    minZ = Math.min(minZ, b.z - b.d / 2);
    maxZ = Math.max(maxZ, b.z + b.d / 2);
  }
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  return blocks.map((b) => ({
    ...b,
    x: Math.round((b.x - cx) * 10) / 10,
    y: Math.round((b.y - minY) * 10) / 10,
    z: Math.round((b.z - cz) * 10) / 10,
  }));
}

export function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}
