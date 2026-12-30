export type FloorMaterialType =
  | 'oak'
  | 'entrance'
  | 'bath'
  | 'balcony';

export type WallFinishType =
  | 'ivory'
  | 'accent'
  | 'terracotta'
  | 'bathTile'
  | 'marble'
  | 'balcony';

export interface OpeningDef {
  /** 벽의 시작점으로부터 개구부 시작 위치 (m) */
  start: number;
  /** 개구부 너비 (m) */
  width: number;
  /** 바닥으로부터 개구부 하단 높이 (m) - 문은 0 */
  bottom: number;
  /** 바닥으로부터 개구부 상단 높이 (m) */
  top: number;
  kind: 'door' | 'window' | 'open';
}

export interface WallDef {
  id: string;
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  thickness?: number;
  height?: number;
  /** BoxGeometry +Z 로컬면 마감 (+X벽: 남쪽, +Z벽: 서쪽) */
  finish?: WallFinishType;
  /** BoxGeometry -Z 로컬면 마감 (+X벽: 북쪽, +Z벽: 동쪽) */
  finishBack?: WallFinishType;
  openings?: OpeningDef[];
}

export interface RoomDef {
  id: string;
  name: string;
  numberLabel?: string;
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  floor: FloorMaterialType;
  floorY?: number;
  ceilingY?: number;
  coffered?: boolean;
  lightPos?: [number, number];
  lightIntensity?: number;
}

export interface DoorDef {
  id: string;
  label: string;
  kind: 'swing' | 'double' | 'sliding3' | 'sliding2';
  /** 경첩 또는 문 시작점 X */
  x: number;
  /** 경첩 또는 문 시작점 Z */
  z: number;
  /** 문 진행 방향 (0: +X, PI/2: +Z, PI: -X, -PI/2: -Z) */
  yaw: number;
  width: number;
  height: number;
  /** swing/double일 때 열림 각도 (rad, +는 로컬 -Z 방향, -는 로컬 +Z 방향) */
  openAngle?: number;
  initialOpen: boolean;
  isGlass?: boolean;
  /** 포탈 컬링용 연결 방 ID 쌍 (문으로 연결되는 두 방) */
  connects: [string, string];
}

export interface OpenPortalDef {
  id: string;
  a: string;
  b: string;
  x1: number;
  z1: number;
  x2: number;
  z2: number;
}

export interface WindowDef {
  id: string;
  wallId: string;
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  bottom: number;
  top: number;
  panes: number;
  hasRailing?: boolean;
  outwardNormal: [number, number];
}

export const CEILING_HEIGHT = 2.35;
export const COFFER_HEIGHT = 2.50;
export const WALL_THICKNESS = 0.14;
export const OUTER_WALL_THICKNESS = 0.20;

export const DEFAULT_HEIGHT_CM = 160;
export const MIN_HEIGHT_CM = 60;
export const MAX_HEIGHT_CM = 220;
export const HEIGHT_STEP_CM = 10;

/** 표시 키 180cm -> 실제 눈높이 170cm (1.70m) */
export function heightCmToEyeY(heightCm: number): number {
  return (heightCm - 10) / 100;
}

/**
 * 평면도(1440×808) 픽셀 1:1 실측 좌표 (오차 ±1cm 이내)
 * 기준 방 4번(침실):
 *   X: px [445.5..618.0] = 172.5px -> 2.70m (SX = 63.889 px/m)
 *   Z: px [438.5..660.0] = 221.5px -> 3.42m (SZ = 64.912 px/m)
 * 원점 (0, 0) = 4번 침실 북동 코너 (px=618.0, py=438.5)
 * +X 동쪽(거실/발코니), -X 서쪽(5번 침실), +Z 남쪽(창문/주방), -Z 북쪽(현관문)
 * 참고: 침실 남벽(z=3.42)과 거실/다용도실 북벽(z=3.30)의 12cm 단차,
 *       실외기실/발코니 벽(z=-3.02)과 안방욕실/9번드레스룸 벽(z=-2.88)의 14cm 단차까지 1:1 반영!
 */
export const ROOMS: RoomDef[] = [
  {
    id: 'dress_5',
    name: '드레스룸',
    numberLabel: '8',
    x1: -5.91,
    z1: -2.88,
    x2: -4.47,
    z2: -1.12,
    floor: 'oak',
    lightIntensity: 1.0,
  },
  {
    id: 'bath_common',
    name: '공용 욕실',
    numberLabel: '3',
    x1: -3.46,
    z1: -2.88,
    x2: -1.11,
    z2: -1.12,
    floor: 'bath',
    floorY: -0.03,
    lightIntensity: 1.35,
  },
  {
    id: 'entrance',
    name: '현관',
    numberLabel: '1',
    x1: -1.11,
    z1: -2.88,
    x2: 0.57,
    z2: -1.12,
    floor: 'entrance',
    floorY: -0.05,
    lightIntensity: 1.45,
  },
  {
    id: 'pantry1',
    name: '현관 팬트리',
    numberLabel: '2',
    x1: 0.57,
    z1: -2.88,
    x2: 1.78,
    z2: -1.12,
    floor: 'entrance',
    floorY: -0.02,
    lightIntensity: 1.05,
  },
  {
    id: 'bath_master',
    name: '안방 욕실',
    x1: 1.78,
    z1: -2.88,
    x2: 4.17,
    z2: -1.12,
    floor: 'bath',
    floorY: -0.03,
    lightIntensity: 1.25,
  },
  {
    id: 'dress_9',
    name: '안방 드레스룸',
    numberLabel: '9',
    x1: 1.95,
    z1: -4.78,
    x2: 4.17,
    z2: -2.88,
    floor: 'oak',
    lightIntensity: 1.25,
  },
  {
    id: 'bedroom_7',
    name: '안방',
    numberLabel: '7',
    x1: 4.17,
    z1: -4.78,
    x2: 7.60,
    z2: -1.12,
    floor: 'oak',
    lightIntensity: 1.75,
  },
  {
    id: 'ac_room',
    name: '실외기실',
    x1: 7.60,
    z1: -4.78,
    x2: 9.12,
    z2: -3.02,
    floor: 'balcony',
    floorY: -0.04,
    lightIntensity: 0.75,
  },
  {
    id: 'balcony',
    name: '발코니',
    x1: 7.60,
    z1: -3.02,
    x2: 9.12,
    z2: -1.12,
    floor: 'balcony',
    floorY: -0.04,
    lightIntensity: 0.95,
  },
  {
    id: 'bedroom_5',
    name: '침실',
    numberLabel: '5',
    x1: -5.91,
    z1: -1.12,
    x2: -2.70,
    z2: 3.42,
    floor: 'oak',
    lightIntensity: 1.65,
  },
  {
    id: 'bedroom_4',
    name: '침실',
    numberLabel: '4',
    x1: -2.70,
    z1: 0.00,
    x2: 0.00,
    z2: 3.42,
    floor: 'oak',
    lightIntensity: 1.55,
  },
  {
    id: 'pantry2',
    name: '복도 팬트리',
    numberLabel: '6',
    x1: 0.00,
    z1: 0.00,
    x2: 1.31,
    z2: 1.66,
    floor: 'oak',
    lightIntensity: 0.95,
  },
  {
    id: 'dress_mid',
    name: '작은 드레스룸',
    x1: 0.00,
    z1: 1.66,
    x2: 1.31,
    z2: 3.42,
    floor: 'oak',
    lightIntensity: 0.9,
  },
  {
    id: 'hallway',
    name: '복도',
    x1: -2.70,
    z1: -1.12,
    x2: 4.17,
    z2: 0.00,
    floor: 'oak',
    lightIntensity: 1.15,
  },
  {
    id: 'living',
    name: '거실',
    numberLabel: '10',
    x1: 4.17,
    z1: -1.12,
    x2: 9.12,
    z2: 3.30,
    floor: 'oak',
    coffered: true,
    ceilingY: COFFER_HEIGHT,
    lightIntensity: 2.05,
  },
  {
    id: 'kitchen',
    name: '주방',
    numberLabel: '11',
    x1: 1.31,
    z1: 0.00,
    x2: 4.17,
    z2: 5.12,
    floor: 'oak',
    lightIntensity: 1.85,
  },
  {
    id: 'utility',
    name: '다용도실',
    numberLabel: '12',
    x1: 4.17,
    z1: 3.30,
    x2: 6.25,
    z2: 5.12,
    floor: 'balcony',
    floorY: -0.03,
    lightIntensity: 1.15,
  },
];

/**
 * 평면도 창문 1:1 실측 좌표 (모든 벽 개구부는 이 배열에서 자동 병합!)
 */
export const WINDOWS: WindowDef[] = [
  // 5번 침실 서쪽 창 (px=374..427 -> z=-0.99..-0.18)
  {
    id: 'win_bed5_w',
    wallId: 'outer_w_main',
    x1: -5.91,
    z1: -0.99,
    x2: -5.91,
    z2: -0.18,
    bottom: 1.05,
    top: 1.95,
    panes: 2,
    outwardNormal: [-1, 0],
  },
  // 5번 침실 남쪽 창 (px=298..389 -> x=-5.01..-3.58)
  {
    id: 'win_bed5_s',
    wallId: 'outer_s_bedrooms',
    x1: -5.01,
    z1: 3.42,
    x2: -3.58,
    z2: 3.42,
    bottom: 0.85,
    top: 2.15,
    panes: 2,
    hasRailing: true,
    outwardNormal: [0, 1],
  },
  // 4번 침실 남쪽 창 (px=489..573 -> x=-2.02..-0.70)
  {
    id: 'win_bed4_s',
    wallId: 'outer_s_bedrooms',
    x1: -2.02,
    z1: 3.42,
    x2: -0.70,
    z2: 3.42,
    bottom: 0.85,
    top: 2.15,
    panes: 2,
    hasRailing: true,
    outwardNormal: [0, 1],
  },
  // 주방 남쪽 싱크대 상부 창 (px=762..846 -> x=2.25..3.57)
  {
    id: 'win_kitchen',
    wallId: 'outer_s_kitchen',
    x1: 2.25,
    z1: 5.12,
    x2: 3.57,
    z2: 5.12,
    bottom: 1.05,
    top: 1.55,
    panes: 2,
    outwardNormal: [0, 1],
  },
  // 다용도실 남쪽 작은 창 (px=901..953 -> x=4.43..5.24)
  {
    id: 'win_utility',
    wallId: 'outer_s_utility',
    x1: 4.43,
    z1: 5.12,
    x2: 5.24,
    z2: 5.12,
    bottom: 1.05,
    top: 1.85,
    panes: 2,
    outwardNormal: [0, 1],
  },
  // 거실 동쪽 3분할 통창 (px=412..602 -> z=-0.41..2.52)
  {
    id: 'win_living',
    wallId: 'outer_e_living',
    x1: 9.12,
    z1: -0.41,
    x2: 9.12,
    z2: 2.52,
    bottom: 0.15,
    top: 2.18,
    panes: 3,
    hasRailing: true,
    outwardNormal: [1, 0],
  },
  // 발코니 동쪽 창 (px=254..340 -> z=-2.84..-1.52)
  {
    id: 'win_balcony',
    wallId: 'outer_e_balcony',
    x1: 9.12,
    z1: -2.84,
    x2: 9.12,
    z2: -1.52,
    bottom: 0.90,
    top: 2.15,
    panes: 2,
    hasRailing: true,
    outwardNormal: [1, 0],
  },
  // 실외기실 동쪽 루버창 (px=155..222 -> z=-4.37..-3.34)
  {
    id: 'win_ac',
    wallId: 'outer_e_ac',
    x1: 9.12,
    z1: -4.37,
    x2: 9.12,
    z2: -3.34,
    bottom: 0.85,
    top: 2.05,
    panes: 1,
    outwardNormal: [1, 0],
  },
];

/**
 * 전체 벽체 정의 (1:1 실측, 창문 개구부는 WINDOWS 기준으로 자동 병합)
 * finish = 로컬 +Z 면 (+X벽: 남쪽, +Z벽: 서쪽)
 * finishBack = 로컬 -Z 면 (+X벽: 북쪽, +Z벽: 동쪽)
 */
export const WALLS: WallDef[] = [
  // === 북쪽 외벽 ===
  {
    id: 'outer_n_west',
    x1: -5.91,
    z1: -2.88,
    x2: 1.78,
    z2: -2.88,
    thickness: OUTER_WALL_THICKNESS,
    finish: 'ivory',
    finishBack: 'ivory',
    openings: [
      // 현관문 (평면도 중심 x=-0.20, 폭 0.80m -> -0.60..0.20)
      { start: 5.31, width: 0.80, bottom: 0, top: 2.15, kind: 'door' },
    ],
  },
  // 9번 드레스룸 서벽 (x=1.95)
  {
    id: 'outer_w_dress9',
    x1: 1.95,
    z1: -4.78,
    x2: 1.95,
    z2: -2.88,
    thickness: OUTER_WALL_THICKNESS,
    finish: 'ivory',
    finishBack: 'accent',
  },
  // 9번 드레스룸 ~ 안방(7) ~ 실외기실 북벽 (z=-4.78)
  {
    id: 'outer_n_east',
    x1: 1.95,
    z1: -4.78,
    x2: 9.12,
    z2: -4.78,
    thickness: OUTER_WALL_THICKNESS,
    finish: 'ivory',
    finishBack: 'ivory',
  },
  // 안방욕실 NW 연결벽 (x=1.78..1.95, z=-2.88)
  {
    id: 'outer_n_bathm_gap',
    x1: 1.78,
    z1: -2.88,
    x2: 1.95,
    z2: -2.88,
    thickness: OUTER_WALL_THICKNESS,
    finish: 'bathTile',
    finishBack: 'ivory',
  },

  // === 동쪽 외벽 ===
  {
    id: 'outer_e_ac',
    x1: 9.12,
    z1: -4.78,
    x2: 9.12,
    z2: -3.02,
    thickness: OUTER_WALL_THICKNESS,
    finish: 'balcony',
    finishBack: 'ivory',
  },
  {
    id: 'outer_e_balcony',
    x1: 9.12,
    z1: -3.02,
    x2: 9.12,
    z2: -1.12,
    thickness: OUTER_WALL_THICKNESS,
    finish: 'balcony',
    finishBack: 'ivory',
  },
  {
    id: 'outer_e_living',
    x1: 9.12,
    z1: -1.12,
    x2: 9.12,
    z2: 3.30,
    thickness: OUTER_WALL_THICKNESS,
    finish: 'ivory',
    finishBack: 'ivory',
  },

  // === 남쪽 외벽 ===
  // 거실 남벽 동쪽 (z=3.30, x=6.25..9.12)
  {
    id: 'outer_s_living',
    x1: 6.25,
    z1: 3.30,
    x2: 9.12,
    z2: 3.30,
    thickness: OUTER_WALL_THICKNESS,
    finish: 'ivory',
    finishBack: 'ivory',
  },
  // 다용도실 동벽 (x=6.25, z=3.30..5.12)
  {
    id: 'outer_e_utility',
    x1: 6.25,
    z1: 3.30,
    x2: 6.25,
    z2: 5.12,
    thickness: OUTER_WALL_THICKNESS,
    finish: 'balcony',
    finishBack: 'ivory',
  },
  // 다용도실 남벽 (z=5.12, x=4.17..6.25)
  {
    id: 'outer_s_utility',
    x1: 4.17,
    z1: 5.12,
    x2: 6.25,
    z2: 5.12,
    thickness: OUTER_WALL_THICKNESS,
    finish: 'ivory',
    finishBack: 'balcony',
  },
  // 주방 남벽 (z=5.12, x=1.31..4.17)
  {
    id: 'outer_s_kitchen',
    x1: 1.31,
    z1: 5.12,
    x2: 4.17,
    z2: 5.12,
    thickness: OUTER_WALL_THICKNESS,
    finish: 'ivory',
    finishBack: 'marble',
  },
  // 주방 서벽 하단 (x=1.31, z=3.42..5.12)
  {
    id: 'outer_w_kitchen_ext',
    x1: 1.31,
    z1: 3.42,
    x2: 1.31,
    z2: 5.12,
    thickness: OUTER_WALL_THICKNESS,
    finish: 'ivory',
    finishBack: 'marble',
  },
  // 5번 방 ~ 4번 방 ~ 작은 드레스룸 남벽 (z=3.42, x=-5.91..1.31)
  {
    id: 'outer_s_bedrooms',
    x1: -5.91,
    z1: 3.42,
    x2: 1.31,
    z2: 3.42,
    thickness: OUTER_WALL_THICKNESS,
    finish: 'ivory',
    finishBack: 'ivory',
  },

  // === 서쪽 외벽 ===
  {
    id: 'outer_w_dress8',
    x1: -5.91,
    z1: -2.88,
    x2: -5.91,
    z2: -1.12,
    thickness: OUTER_WALL_THICKNESS,
    finish: 'ivory',
    finishBack: 'accent',
  },
  {
    id: 'outer_w_main',
    x1: -5.91,
    z1: -1.12,
    x2: -5.91,
    z2: 3.42,
    thickness: OUTER_WALL_THICKNESS,
    finish: 'ivory',
    finishBack: 'terracotta',
  },

  // === 내벽: 북쪽 열 ===
  {
    id: 'inner_dress8_e',
    x1: -4.47,
    z1: -2.88,
    x2: -4.47,
    z2: -1.12,
    finish: 'accent',
    finishBack: 'ivory',
  },
  {
    id: 'inner_bath_common_w',
    x1: -3.46,
    z1: -2.88,
    x2: -3.46,
    z2: -1.12,
    finish: 'ivory',
    finishBack: 'bathTile',
  },
  {
    id: 'inner_bath_ent',
    x1: -1.11,
    z1: -2.88,
    x2: -1.11,
    z2: -1.12,
    finish: 'bathTile',
    finishBack: 'ivory',
  },
  {
    id: 'inner_ent_pantry1',
    x1: 0.57,
    z1: -2.88,
    x2: 0.57,
    z2: -1.12,
    finish: 'ivory',
    finishBack: 'accent',
    openings: [
      // 현관 팬트리(2) 슬라이딩 문 (중심 z=-2.01, 폭 0.84m -> -2.43..-1.59)
      { start: 0.45, width: 0.84, bottom: 0, top: 2.10, kind: 'open' },
    ],
  },
  {
    id: 'inner_pantry1_bathm',
    x1: 1.78,
    z1: -2.88,
    x2: 1.78,
    z2: -1.12,
    finish: 'accent',
    finishBack: 'bathTile',
  },
  {
    id: 'inner_dress9_bathm',
    x1: 1.95,
    z1: -2.88,
    x2: 4.17,
    z2: -2.88,
    finish: 'bathTile',
    finishBack: 'accent',
  },
  {
    id: 'inner_dress9_e',
    x1: 4.17,
    z1: -4.78,
    x2: 4.17,
    z2: -2.88,
    finish: 'accent',
    finishBack: 'ivory',
    openings: [
      // 9번 드레스룸 출입구 (중심 z=-3.75, 폭 0.84m -> -4.17..-3.33)
      { start: 0.61, width: 0.84, bottom: 0, top: 2.10, kind: 'open' },
    ],
  },
  {
    id: 'inner_bathm_e',
    x1: 4.17,
    z1: -2.88,
    x2: 4.17,
    z2: -1.12,
    finish: 'bathTile',
    finishBack: 'ivory',
    openings: [
      // 안방 욕실 문 (중심 z=-2.42, 폭 0.74m -> -2.79..-2.05)
      { start: 0.09, width: 0.74, bottom: 0, top: 2.10, kind: 'door' },
    ],
  },
  {
    id: 'inner_master_balcony',
    x1: 7.60,
    z1: -4.78,
    x2: 7.60,
    z2: -1.12,
    finish: 'ivory',
    finishBack: 'balcony',
    openings: [
      // 안방 -> 발코니 슬라이딩 유리문 (z=-2.81..-1.55, 폭 1.26m)
      { start: 1.97, width: 1.26, bottom: 0, top: 2.15, kind: 'open' },
    ],
  },
  {
    id: 'inner_ac_balcony',
    x1: 7.60,
    z1: -3.02,
    x2: 9.12,
    z2: -3.02,
    finish: 'balcony',
    finishBack: 'balcony',
    openings: [
      // 실외기실 문 (중심 x=8.30, 폭 0.72m -> 7.94..8.66)
      { start: 0.34, width: 0.72, bottom: 0, top: 2.05, kind: 'door' },
    ],
  },

  // === 복도 북쪽 경계벽 (z=-1.12) ===
  {
    id: 'inner_hall_n_dress8',
    x1: -5.91,
    z1: -1.12,
    x2: -3.46,
    z2: -1.12,
    finish: 'ivory',
    finishBack: 'accent',
    openings: [
      // 8번 드레스룸 슬라이딩 문 (중심 x=-4.96, 폭 0.76m -> -5.34..-4.58)
      { start: 0.57, width: 0.76, bottom: 0, top: 2.10, kind: 'open' },
    ],
  },
  {
    id: 'inner_hall_n_bathc',
    x1: -3.46,
    z1: -1.12,
    x2: -1.11,
    z2: -1.12,
    finish: 'ivory',
    finishBack: 'bathTile',
    openings: [
      // 공용 욕실 문 (중심 x=-1.57, 폭 0.74m -> -1.94..-1.20)
      { start: 1.52, width: 0.74, bottom: 0, top: 2.10, kind: 'door' },
    ],
  },
  {
    id: 'inner_ent_mid_door',
    x1: -1.11,
    z1: -1.12,
    x2: 0.57,
    z2: -1.12,
    finish: 'ivory',
    finishBack: 'ivory',
    openings: [
      // 3연동 슬라이딩 중문 (px=577..651 -> x=-0.64..0.52, 폭 1.16m)
      { start: 0.47, width: 1.16, bottom: 0, top: 2.16, kind: 'open' },
    ],
  },
  {
    id: 'inner_hall_n_pantry1',
    x1: 0.57,
    z1: -1.12,
    x2: 1.78,
    z2: -1.12,
    finish: 'ivory',
    finishBack: 'accent',
  },
  {
    id: 'inner_hall_n_bathm',
    x1: 1.78,
    z1: -1.12,
    x2: 4.17,
    z2: -1.12,
    finish: 'ivory',
    finishBack: 'bathTile',
  },
  {
    id: 'inner_hall_n_master',
    x1: 4.17,
    z1: -1.12,
    x2: 9.12,
    z2: -1.12,
    finish: 'ivory',
    finishBack: 'ivory',
    openings: [
      // 안방 문 (중심 x=4.63, 폭 0.80m -> 4.23..5.03)
      { start: 0.06, width: 0.80, bottom: 0, top: 2.10, kind: 'door' },
    ],
  },

  // === 내벽: 남쪽 구역 ===
  {
    id: 'inner_bed5_e',
    x1: -2.70,
    z1: -1.12,
    x2: -2.70,
    z2: 3.42,
    finish: 'ivory',
    finishBack: 'ivory',
    openings: [
      // 5번 침실 문 (px=379..437 -> z=-0.92..-0.02, 폭 0.90m)
      { start: 0.20, width: 0.90, bottom: 0, top: 2.10, kind: 'door' },
    ],
  },
  {
    id: 'inner_bed4_n',
    x1: -2.70,
    z1: 0.00,
    x2: 0.00,
    z2: 0.00,
    finish: 'ivory',
    finishBack: 'ivory',
    openings: [
      // 4번 침실 문 (중심 x=-0.48, 폭 0.82m -> -0.89..-0.07)
      { start: 1.81, width: 0.82, bottom: 0, top: 2.10, kind: 'door' },
    ],
  },
  {
    id: 'inner_pantry2_n',
    x1: 0.00,
    z1: 0.00,
    x2: 1.31,
    z2: 0.00,
    finish: 'accent',
    finishBack: 'ivory',
    openings: [
      // 6번 팬트리 슬라이딩 문 (중심 x=0.52, 폭 0.80m -> 0.12..0.92)
      { start: 0.12, width: 0.80, bottom: 0, top: 2.10, kind: 'open' },
    ],
  },
  {
    id: 'inner_bed4_e',
    x1: 0.00,
    z1: 0.00,
    x2: 0.00,
    z2: 3.42,
    finish: 'ivory',
    finishBack: 'accent',
    openings: [
      // 작은 드레스룸 슬라이딩 문 (중심 z=2.53, 폭 0.76m -> 2.15..2.91)
      { start: 2.15, width: 0.76, bottom: 0, top: 2.10, kind: 'open' },
    ],
  },
  {
    id: 'inner_pantry2_dressm',
    x1: 0.00,
    z1: 1.66,
    x2: 1.31,
    z2: 1.66,
    finish: 'accent',
    finishBack: 'accent',
  },
  {
    id: 'inner_kitchen_w',
    x1: 1.31,
    z1: 0.00,
    x2: 1.31,
    z2: 3.42,
    finish: 'accent',
    finishBack: 'ivory',
  },
  {
    id: 'inner_utility_n',
    x1: 4.17,
    z1: 3.30,
    x2: 6.25,
    z2: 3.30,
    finish: 'balcony',
    finishBack: 'ivory',
  },
  {
    id: 'inner_kitchen_utility',
    x1: 4.17,
    z1: 3.30,
    x2: 4.17,
    z2: 5.12,
    finish: 'marble',
    finishBack: 'balcony',
    openings: [
      // 다용도실 출입문 (중심 z=3.73, 폭 0.74m -> 3.36..4.10)
      { start: 0.06, width: 0.74, bottom: 0, top: 2.10, kind: 'door' },
    ],
  },
];

/**
 * 문 목록 (평면도 호/경첩 기준 — 모든 방 문 안쪽 열림!)
 */
export const DOORS: DoorDef[] = [
  // 현관문: 바깥(-Z)으로 열림 (소방 규정, 평면도 일치)
  {
    id: 'door_front',
    label: '현관문',
    kind: 'swing',
    x: -0.60,
    z: -2.88,
    yaw: 0,
    width: 0.80,
    height: 2.15,
    openAngle: Math.PI * 0.45,
    initialOpen: false,
    connects: ['entrance', 'entrance'],
  },
  // 현관 중문 (3연동 슬라이딩 유리문)
  {
    id: 'door_mid_entrance',
    label: '현관 중문',
    kind: 'sliding3',
    x: -0.64,
    z: -1.12,
    yaw: 0,
    width: 1.16,
    height: 2.16,
    initialOpen: true,
    isGlass: true,
    connects: ['entrance', 'hallway'],
  },
  // 현관 팬트리(2) 양개도어: 좌·우가 바깥쪽(-X, 현관/내 쪽)으로 열림 (초기: 닫힘)
  {
    id: 'door_pantry1',
    label: '현관 팬트리 문',
    kind: 'double',
    x: 0.57,
    z: -2.43,
    yaw: Math.PI / 2,
    width: 0.84,
    height: 2.10,
    openAngle: -Math.PI * 0.48,
    initialOpen: false,
    connects: ['entrance', 'pantry1'],
  },
  // 공용 욕실(3) 문: 힌지 동쪽(-1.20), 안쪽(-Z)으로 열림
  {
    id: 'door_bath_common',
    label: '공용 욕실 문',
    kind: 'swing',
    x: -1.20,
    z: -1.12,
    yaw: Math.PI,
    width: 0.74,
    height: 2.10,
    openAngle: -Math.PI * 0.48,
    initialOpen: true,
    connects: ['hallway', 'bath_common'],
  },
  // 8번 드레스룸 양개도어: 좌·우가 안쪽(-Z, 드레스룸 안)으로 열림 (초기: 닫힘)
  {
    id: 'door_dress8',
    label: '드레스룸(8번) 문',
    kind: 'double',
    x: -5.34,
    z: -1.12,
    yaw: 0,
    width: 0.76,
    height: 2.10,
    openAngle: Math.PI * 0.48,
    initialOpen: false,
    connects: ['bedroom_5', 'dress_5'],
  },
  // 5번 침실 문: 힌지 북쪽(-0.92), 안쪽(-X)으로 열림
  {
    id: 'door_bed5',
    label: '침실(5번) 문',
    kind: 'swing',
    x: -2.70,
    z: -0.92,
    yaw: Math.PI / 2,
    width: 0.90,
    height: 2.10,
    openAngle: -Math.PI * 0.48,
    initialOpen: true,
    connects: ['hallway', 'bedroom_5'],
  },
  // 4번 침실 문: 힌지 동쪽(-0.07), 안쪽(+Z)으로 열림
  {
    id: 'door_bed4',
    label: '침실(4번) 문',
    kind: 'swing',
    x: -0.07,
    z: 0.00,
    yaw: Math.PI,
    width: 0.82,
    height: 2.10,
    openAngle: Math.PI * 0.48,
    initialOpen: true,
    connects: ['hallway', 'bedroom_4'],
  },
  // 6번 복도 팬트리 양개도어: 좌·우가 바깥쪽(-Z, 복도/내 쪽)으로 열림 (초기: 닫힘)
  {
    id: 'door_pantry2',
    label: '복도 팬트리 문',
    kind: 'double',
    x: 0.12,
    z: 0.00,
    yaw: 0,
    width: 0.80,
    height: 2.10,
    openAngle: Math.PI * 0.48,
    initialOpen: false,
    connects: ['hallway', 'pantry2'],
  },
  // 4번 방 작은 드레스룸 양개도어: 좌·우가 바깥쪽(-X, 4번 침실/내 쪽)으로 열림 (초기: 닫힘)
  {
    id: 'door_dress_mid',
    label: '작은 드레스룸 문',
    kind: 'double',
    x: 0.00,
    z: 2.15,
    yaw: Math.PI / 2,
    width: 0.76,
    height: 2.10,
    openAngle: -Math.PI * 0.48,
    initialOpen: false,
    connects: ['bedroom_4', 'dress_mid'],
  },
  // 7번 안방 드레스룸 양개도어: 좌·우가 바깥쪽(+X, 안방/내 쪽)으로 열림 (초기: 닫힘)
  {
    id: 'door_dress9',
    label: '안방 드레스룸 문',
    kind: 'double',
    x: 4.17,
    z: -4.17,
    yaw: Math.PI / 2,
    width: 0.84,
    height: 2.10,
    openAngle: Math.PI * 0.48,
    initialOpen: false,
    connects: ['bedroom_7', 'dress_9'],
  },
  // 안방(7) 문: 힌지 서쪽(4.23), 안쪽(-Z)으로 열림
  {
    id: 'door_master',
    label: '안방(7번) 문',
    kind: 'swing',
    x: 4.23,
    z: -1.12,
    yaw: 0,
    width: 0.80,
    height: 2.10,
    openAngle: Math.PI * 0.48,
    initialOpen: true,
    connects: ['living', 'bedroom_7'],
  },
  // 안방 욕실 문: 힌지 북쪽(-2.79), 안쪽(-X)으로 열림
  {
    id: 'door_bath_master',
    label: '안방 욕실 문',
    kind: 'swing',
    x: 4.17,
    z: -2.79,
    yaw: Math.PI / 2,
    width: 0.74,
    height: 2.10,
    openAngle: -Math.PI * 0.48,
    initialOpen: true,
    connects: ['bedroom_7', 'bath_master'],
  },
  // 안방 -> 발코니 슬라이딩 유리문
  {
    id: 'door_balcony',
    label: '발코니 창문',
    kind: 'sliding2',
    x: 7.60,
    z: -2.81,
    yaw: Math.PI / 2,
    width: 1.26,
    height: 2.15,
    initialOpen: true,
    isGlass: true,
    connects: ['bedroom_7', 'balcony'],
  },
  // 실외기실 문: 평면도 호대로 발코니(+Z)로 열림
  {
    id: 'door_ac',
    label: '실외기실 문',
    kind: 'swing',
    x: 8.66,
    z: -3.02,
    yaw: Math.PI,
    width: 0.72,
    height: 2.05,
    openAngle: Math.PI * 0.46,
    initialOpen: false,
    connects: ['balcony', 'ac_room'],
  },
  // 다용도실(12) 문: 힌지 북쪽(3.36), 안쪽(+X)으로 열림
  {
    id: 'door_utility',
    label: '다용도실 문',
    kind: 'swing',
    x: 4.17,
    z: 3.36,
    yaw: Math.PI / 2,
    width: 0.74,
    height: 2.10,
    openAngle: Math.PI * 0.48,
    initialOpen: true,
    connects: ['kitchen', 'utility'],
  },
];

/**
 * 문 없는 오픈 공간 연결부 (포탈 컬링용)
 */
export const OPEN_PORTALS: OpenPortalDef[] = [
  { id: 'op_hall_living', a: 'hallway', b: 'living', x1: 4.17, z1: -1.12, x2: 4.17, z2: 0.00 },
  { id: 'op_hall_kitchen', a: 'hallway', b: 'kitchen', x1: 1.31, z1: 0.00, x2: 4.17, z2: 0.00 },
  { id: 'op_kitchen_living', a: 'kitchen', b: 'living', x1: 4.17, z1: 0.00, x2: 4.17, z2: 3.30 },
];

/**
 * 시작 위치 (현관 안쪽에서 중문/+Z 방향 바라봄)
 */
export const SPAWN_POINT = {
  x: -0.06,
  z: -2.42,
  yaw: Math.PI,
};

/**
 * 미니맵용 전체 바운딩 박스
 */
export const PLAN_BOUNDS = {
  minX: -6.22,
  maxX: 9.48,
  minZ: -5.12,
  maxZ: 5.45,
};

/**
 * 평면도 4번 침실 실측 치수(2.70m × 3.42m)는 벽체 중심선이 아닌 '내부 안목(벽면~벽면)' 치수.
 * 기존 중심선 기준 배치에서 벽 두께(내벽 0.14m, 외벽 0.20m)만큼 내부가 좁아졌던 오차를
 * 전체 평면 X/Z 스케일 보정으로 정확히 일치시킴 (Y 높이 및 재질·조명 설정은 유지).
 *   - 4번 침실 X 안목: 2.70 - 0.07(서내벽) - 0.07(동내벽) = 2.56m -> 2.70m
 *   - 4번 침실 Z 안목: 3.42 - 0.07(북내벽) - 0.10(남외벽) = 3.25m -> 3.42m
 */
export const PLAN_SCALE_X = 2.70 / 2.56;
export const PLAN_SCALE_Z = 3.42 / 3.25;

// 1:1 보정 적용 (모듈 로드 시 1회 실행)
for (const r of ROOMS) {
  r.x1 *= PLAN_SCALE_X;
  r.x2 *= PLAN_SCALE_X;
  r.z1 *= PLAN_SCALE_Z;
  r.z2 *= PLAN_SCALE_Z;
  if (r.lightPos) {
    r.lightPos = [r.lightPos[0] * PLAN_SCALE_X, r.lightPos[1] * PLAN_SCALE_Z];
  }
}

for (const w of WINDOWS) {
  w.x1 *= PLAN_SCALE_X;
  w.x2 *= PLAN_SCALE_X;
  w.z1 *= PLAN_SCALE_Z;
  w.z2 *= PLAN_SCALE_Z;
}

for (const wall of WALLS) {
  const isAlongX = Math.abs(wall.x2 - wall.x1) >= Math.abs(wall.z2 - wall.z1);
  const lenScale = isAlongX ? PLAN_SCALE_X : PLAN_SCALE_Z;
  const thickScale = isAlongX ? PLAN_SCALE_Z : PLAN_SCALE_X;
  wall.x1 *= PLAN_SCALE_X;
  wall.x2 *= PLAN_SCALE_X;
  wall.z1 *= PLAN_SCALE_Z;
  wall.z2 *= PLAN_SCALE_Z;
  wall.thickness = (wall.thickness ?? WALL_THICKNESS) * thickScale;
  if (wall.openings) {
    for (const op of wall.openings) {
      op.start *= lenScale;
      op.width *= lenScale;
    }
  }
}

for (const door of DOORS) {
  const isAlongX = Math.abs(Math.cos(door.yaw)) >= Math.abs(Math.sin(door.yaw));
  door.x *= PLAN_SCALE_X;
  door.z *= PLAN_SCALE_Z;
  door.width *= isAlongX ? PLAN_SCALE_X : PLAN_SCALE_Z;
}

for (const op of OPEN_PORTALS) {
  op.x1 *= PLAN_SCALE_X;
  op.x2 *= PLAN_SCALE_X;
  op.z1 *= PLAN_SCALE_Z;
  op.z2 *= PLAN_SCALE_Z;
}

SPAWN_POINT.x *= PLAN_SCALE_X;
SPAWN_POINT.z *= PLAN_SCALE_Z;

PLAN_BOUNDS.minX *= PLAN_SCALE_X;
PLAN_BOUNDS.maxX *= PLAN_SCALE_X;
PLAN_BOUNDS.minZ *= PLAN_SCALE_Z;
PLAN_BOUNDS.maxZ *= PLAN_SCALE_Z;
