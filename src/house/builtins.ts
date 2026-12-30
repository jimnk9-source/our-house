import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { HouseTextures } from './textures';
import { PLAN_SCALE_X, PLAN_SCALE_Z } from './plan';

export interface ColliderBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  dynamicId?: string;
}

export interface BuiltinResult {
  roomGroups: Map<string, THREE.Group>;
  colliders: ColliderBox[];
  dispose: () => void;
}

interface BatchEntry {
  roomId: string;
  matKey: string;
  castShadow: boolean;
  geoms: THREE.BufferGeometry[];
}

export function buildHouseBuiltins(textures: HouseTextures): BuiltinResult {
  const roomGroups = new Map<string, THREE.Group>();
  const colliders: ColliderBox[] = [];
  const disposableGeoms: THREE.BufferGeometry[] = [];
  const disposableMats: THREE.Material[] = [];

  const getRoomGroup = (roomId: string): THREE.Group => {
    let g = roomGroups.get(roomId);
    if (!g) {
      g = new THREE.Group();
      g.name = `builtins_${roomId}`;
      g.matrixAutoUpdate = false;
      g.updateMatrix();
      roomGroups.set(roomId, g);
    }
    return g;
  };

  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposableMats.push(m);
    return m;
  };

  const materials: Record<string, THREE.Material> = {
    creamCab: trackMat(new THREE.MeshLambertMaterial({ map: textures.cabinetCream })),
    warmGrayCab: trackMat(new THREE.MeshLambertMaterial({ map: textures.cabinetWarmGray })),
    marble: trackMat(new THREE.MeshLambertMaterial({ map: textures.marbleCounter })),
    whiteShelf: trackMat(new THREE.MeshLambertMaterial({ color: 0xefede8 })),
    blackMetal: trackMat(new THREE.MeshLambertMaterial({ color: 0x222326 })),
    silverMetal: trackMat(new THREE.MeshLambertMaterial({ color: 0xb2b8bf })),
    stainless: trackMat(new THREE.MeshLambertMaterial({ map: textures.stainless })),
    ceramicWhite: trackMat(new THREE.MeshLambertMaterial({ color: 0xfbfbfa })),
    mirror: trackMat(new THREE.MeshLambertMaterial({ color: 0xd8e2ea })),
    glassPart: trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xcbe4f2,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    ),
    darkPanel: trackMat(new THREE.MeshLambertMaterial({ color: 0x3b3d42 })),
    stoneZenda: trackMat(new THREE.MeshLambertMaterial({ color: 0x8f8578 })),
    shaftWall: trackMat(new THREE.MeshLambertMaterial({ map: textures.ivoryWallpaper })),
    bathShaft: trackMat(new THREE.MeshLambertMaterial({ map: textures.bathroomWallTile })),
    utilShaft: trackMat(new THREE.MeshLambertMaterial({ color: 0xc2c6c1 })),
    slatWood: trackMat(new THREE.MeshLambertMaterial({ color: 0xc0a78b })),
    warmLed: trackMat(new THREE.MeshBasicMaterial({ color: 0xffeec2 })),
    coolLed: trackMat(new THREE.MeshBasicMaterial({ color: 0xf2f7ff })),
  };

  // (roomId, matKey, castShadow) 단위로 지오메트리 병합 -> 드로우콜 대폭 절감!
  const batches = new Map<string, BatchEntry>();

  const pushGeom = (
    roomId: string,
    matKey: string,
    geom: THREE.BufferGeometry,
    castShadow: boolean,
  ) => {
    const key = `${roomId}|${matKey}|${castShadow ? 1 : 0}`;
    let entry = batches.get(key);
    if (!entry) {
      entry = { roomId, matKey, castShadow, geoms: [] };
      batches.set(key, entry);
    }
    const nonIdx = geom.index ? geom.toNonIndexed() : geom;
    if (nonIdx !== geom) geom.dispose();
    entry.geoms.push(nonIdx);
  };

  const addBox = (
    roomId: string,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    matKey: string,
    collide = false,
    castShadow = true,
  ) => {
    const g = new THREE.BoxGeometry(w, h, d);
    g.translate(x, y, z);
    pushGeom(roomId, matKey, g, castShadow);
    if (collide) {
      colliders.push({
        minX: x - w / 2,
        maxX: x + w / 2,
        minZ: z - d / 2,
        maxZ: z + d / 2,
      });
    }
  };

  /** 시스템 선반 (동일 재질끼리 자동 병합) */
  const addSystemRack = (
    roomId: string,
    x1: number,
    z1: number,
    x2: number,
    z2: number,
    depth: number,
    inwardDir: [number, number],
    frameMatKey: string,
    shelfHeights: number[],
    withRod = false,
    withLed = false,
  ) => {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    const ux = dx / len;
    const [nx, nz] = inwardDir;

    const bays = Math.max(1, Math.round(len / 0.72));
    for (let i = 0; i <= bays; i++) {
      const t = i / bays;
      const bx = x1 + dx * t;
      const bz = z1 + dz * t;
      const postH = 2.28;
      addBox(roomId, 0.028, postH, 0.028, bx + nx * 0.03, postH / 2, bz + nz * 0.03, frameMatKey, false, false);
      addBox(roomId, 0.028, postH, 0.028, bx + nx * (depth - 0.03), postH / 2, bz + nz * (depth - 0.03), frameMatKey, false, false);
    }

    const cx = (x1 + x2) / 2 + nx * (depth / 2);
    const cz = (z1 + z2) / 2 + nz * (depth / 2);
    const isAlongX = Math.abs(ux) > 0.5;
    const sw = isAlongX ? len : depth;
    const sd = isAlongX ? depth : len;

    shelfHeights.forEach((sy) => {
      addBox(roomId, sw, 0.026, sd, cx, sy, cz, 'whiteShelf', false, false);
      const fx = (x1 + x2) / 2 + nx * (depth - 0.015);
      const fz = (z1 + z2) / 2 + nz * (depth - 0.015);
      addBox(
        roomId,
        isAlongX ? len : 0.022,
        0.022,
        isAlongX ? 0.022 : len,
        fx,
        sy - 0.008,
        fz,
        frameMatKey,
        false,
        false,
      );
      if (withLed && sy > 1.65) {
        addBox(
          roomId,
          isAlongX ? len - 0.08 : 0.015,
          0.012,
          isAlongX ? 0.015 : len - 0.08,
          fx - nx * 0.04,
          sy - 0.018,
          fz - nz * 0.04,
          'coolLed',
          false,
          false,
        );
      }
    });

    if (withRod) {
      const rx = (x1 + x2) / 2 + nx * (depth * 0.55);
      const rz = (z1 + z2) / 2 + nz * (depth * 0.55);
      const rodGeom = new THREE.CylinderGeometry(0.013, 0.013, len - 0.06, 8);
      if (isAlongX) {
        rodGeom.rotateZ(Math.PI / 2);
      } else {
        rodGeom.rotateX(Math.PI / 2);
      }
      rodGeom.translate(rx, 1.78, rz);
      pushGeom(roomId, frameMatKey, rodGeom, false);
    }

    colliders.push({
      minX: Math.min(x1, x2, x1 + nx * depth, x2 + nx * depth),
      maxX: Math.max(x1, x2, x1 + nx * depth, x2 + nx * depth),
      minZ: Math.min(z1, z2, z1 + nz * depth, z2 + nz * depth),
      maxZ: Math.max(z1, z2, z1 + nz * depth, z2 + nz * depth),
    });
  };

  // =========================================================
  // 평면도 PD / PS 샤프트 (X 표시 구역, 1:1 실측)
  // =========================================================
  // 1) 안방 욕실 남서 PD 샤프트 (x=1.85..2.62, z=-1.70..-1.19)
  addBox('bath_master', 0.77, 2.38, 0.51, 2.235, 1.19, -1.445, 'bathShaft', true);
  // 2) 주방 북서 작은 PD 샤프트 (x=1.38..2.02, z=0.07..0.44)
  addBox('kitchen', 0.64, 2.38, 0.37, 1.70, 1.19, 0.255, 'shaftWall', true);
  // 3) 주방 남서 외부 PD 샤프트 (x=0.67..1.24, z=3.42..5.12)
  addBox('kitchen', 0.57, 2.38, 1.70, 0.955, 1.19, 4.27, 'shaftWall', true);
  // 4) 다용도실 남동 PD 샤프트 (x=5.40..6.16, z=4.49..5.03)
  addBox('utility', 0.76, 2.38, 0.54, 5.78, 1.19, 4.76, 'utilShaft', true);

  // =========================================================
  // 1. 현관 (사진 1): 서쪽 신발장(매립선반 포함), 동쪽 전신거울/일괄소등, 디딤석
  // =========================================================
  addBox('entrance', 1.24, 0.06, 0.22, -0.06, -0.02, -1.23, 'stoneZenda', false, false);
  // 서쪽 신발장 (x=-1.04..-0.70, z=-2.78..-1.20)
  addBox('entrance', 0.34, 0.88, 1.06, -0.87, 0.60, -2.25, 'creamCab', true);
  addBox('entrance', 0.34, 0.84, 1.06, -0.87, 1.88, -2.25, 'creamCab', false);
  addBox('entrance', 0.32, 0.025, 1.02, -0.87, 1.24, -2.25, 'warmGrayCab', false, false);
  addBox('entrance', 0.34, 2.16, 0.52, -0.87, 1.22, -1.46, 'creamCab', true);
  // 동쪽 벽 전신거울 + 일괄소등
  addBox('entrance', 0.02, 2.00, 0.36, 0.49, 1.02, -1.42, 'mirror', false, false);
  addBox('entrance', 0.03, 2.02, 0.025, 0.49, 1.02, -1.24, 'darkPanel', false, false);
  addBox('entrance', 0.03, 2.02, 0.025, 0.49, 1.02, -1.60, 'darkPanel', false, false);
  addBox('entrance', 0.02, 0.14, 0.08, 0.49, 1.25, -1.55, 'darkPanel', false, false);

  // =========================================================
  // 2. 현관 팬트리 (사진 2): 블랙 프레임 ㄱ자 시스템 선반 + 하부 서랍 2칸
  // =========================================================
  addSystemRack('pantry1', 0.72, -2.78, 1.68, -2.78, 0.34, [0, 1], 'blackMetal', [0.42, 0.82, 1.18, 1.54, 1.92]);
  addSystemRack('pantry1', 1.68, -2.78, 1.68, -1.24, 0.36, [-1, 0], 'blackMetal', [0.42, 0.82, 1.18, 1.54, 1.92]);
  addBox('pantry1', 0.36, 0.40, 0.56, 1.49, 0.20, -2.01, 'warmGrayCab', false, false);
  addBox('pantry1', 0.01, 0.012, 0.54, 1.305, 0.20, -2.01, 'blackMetal', false, false);

  // =========================================================
  // 3. 공용 욕실 (사진 3): 서쪽 욕조, 북쪽 젠다이·세면대·거울장·양변기
  // =========================================================
  addBox('bath_common', 0.70, 0.50, 1.58, -3.02, 0.22, -2.00, 'ceramicWhite', true);
  addBox('bath_common', 0.04, 0.48, 1.58, -2.66, 0.21, -2.00, 'stoneZenda', false, false);
  addBox('bath_common', 0.02, 0.85, 0.02, -3.33, 1.45, -2.00, 'stainless', false, false);
  addBox('bath_common', 1.52, 0.90, 0.14, -1.92, 0.42, -2.71, 'stoneZenda', false, false);
  addBox('bath_common', 0.54, 0.16, 0.42, -2.18, 0.78, -2.45, 'ceramicWhite', true);
  addBox('bath_common', 0.28, 0.28, 0.32, -2.18, 0.56, -2.49, 'ceramicWhite', false, false);
  addBox('bath_common', 0.04, 0.16, 0.04, -2.18, 0.94, -2.59, 'stainless', false, false);
  addBox('bath_common', 1.44, 0.80, 0.14, -1.92, 1.56, -2.71, 'mirror', false, false);
  addBox('bath_common', 1.44, 0.03, 0.14, -1.92, 1.15, -2.71, 'warmLed', false, false);
  addBox('bath_common', 0.38, 0.38, 0.22, -1.52, 0.62, -2.55, 'ceramicWhite', true);
  addBox('bath_common', 0.36, 0.38, 0.46, -1.52, 0.18, -2.25, 'ceramicWhite', true);

  // =========================================================
  // 5. 침실 (사진 5): 서쪽 테라코타 벽 하단 템바보드(루버) + 간접조명
  //    (37개 리브가 단일 merged 버퍼 지오메트리로 병합됨!)
  // =========================================================
  addBox('bedroom_5', 0.028, 0.88, 4.38, -5.80, 0.44, 1.15, 'slatWood', false, false);
  addBox('bedroom_5', 0.04, 0.022, 4.38, -5.79, 0.89, 1.15, 'warmLed', false, false);
  for (let z = -0.96; z <= 3.28; z += 0.12) {
    addBox('bedroom_5', 0.015, 0.84, 0.04, -5.782, 0.42, z, 'creamCab', false, false);
  }

  // =========================================================
  // 6. 복도 팬트리 (사진 6): 실버/화이트 프레임 ㄱ자 시스템 선반
  // =========================================================
  addSystemRack('pantry2', 0.09, 1.55, 1.21, 1.55, 0.34, [0, -1], 'silverMetal', [0.36, 0.76, 1.16, 1.56, 1.96]);
  addSystemRack('pantry2', 1.21, 0.12, 1.21, 1.55, 0.34, [-1, 0], 'silverMetal', [0.36, 0.76, 1.16, 1.56, 1.96]);

  // =========================================================
  // 작은 드레스룸 (4번 방 옆, 평면도: ㄷ자 선반)
  // =========================================================
  addSystemRack('dress_mid', 0.10, 1.77, 1.19, 1.77, 0.34, [0, 1], 'silverMetal', [0.40, 0.95, 1.92], true);
  addSystemRack('dress_mid', 1.19, 1.77, 1.19, 3.29, 0.36, [-1, 0], 'silverMetal', [0.40, 0.95, 1.92], true);
  addSystemRack('dress_mid', 0.10, 3.29, 1.19, 3.29, 0.34, [0, -1], 'silverMetal', [0.40, 0.95, 1.92], true);

  // =========================================================
  // 8. 5번 방 드레스룸 (사진 8): 화이트/실버 ㄱ자 시스템 선반 + 옷걸이봉
  // =========================================================
  addSystemRack('dress_5', -5.80, -2.78, -4.56, -2.78, 0.34, [0, 1], 'silverMetal', [0.95, 1.92], true);
  addSystemRack('dress_5', -5.80, -2.78, -5.80, -1.24, 0.34, [1, 0], 'silverMetal', [0.95, 1.92], true);

  // =========================================================
  // 9. 안방 드레스룸 (사진 9): 블랙 프레임 ㄷ자 시스템 선반 + LED + 서랍
  // =========================================================
  addSystemRack('dress_9', 2.07, -4.66, 4.02, -4.66, 0.38, [0, 1], 'blackMetal', [0.42, 0.86, 1.95], true, true);
  addBox('dress_9', 1.70, 0.40, 0.36, 3.01, 0.22, -4.47, 'whiteShelf', false, false);
  addSystemRack('dress_9', 2.07, -2.99, 3.92, -2.99, 0.36, [0, -1], 'blackMetal', [0.42, 0.86, 1.95], true, true);
  addSystemRack('dress_9', 2.07, -4.14, 2.07, -3.52, 0.32, [1, 0], 'blackMetal', [0.35, 0.72, 1.10, 1.95]);

  // =========================================================
  // 안방 욕실 (평면도 기준: 남쪽 젠다이·세면대·양변기·거울장, 서쪽 샤워 파티션)
  // =========================================================
  addBox('bath_master', 1.46, 0.90, 0.14, 3.35, 0.42, -1.26, 'stoneZenda', false, false);
  addBox('bath_master', 0.02, 1.95, 1.04, 2.62, 0.96, -2.24, 'glassPart', false, false);
  addBox('bath_master', 0.03, 1.96, 0.03, 2.62, 0.96, -2.75, 'silverMetal', false, false);
  addBox('bath_master', 0.02, 0.85, 0.02, 1.90, 1.45, -2.35, 'stainless', false, false);
  addBox('bath_master', 0.52, 0.16, 0.42, 3.00, 0.78, -1.52, 'ceramicWhite', true);
  addBox('bath_master', 0.28, 0.28, 0.32, 3.00, 0.56, -1.48, 'ceramicWhite', false, false);
  addBox('bath_master', 0.04, 0.16, 0.04, 3.00, 0.94, -1.39, 'stainless', false, false);
  addBox('bath_master', 0.38, 0.38, 0.22, 3.74, 0.62, -1.43, 'ceramicWhite', true);
  addBox('bath_master', 0.36, 0.38, 0.46, 3.74, 0.18, -1.73, 'ceramicWhite', true);
  addBox('bath_master', 1.40, 0.78, 0.14, 3.35, 1.56, -1.26, 'mirror', false, false);
  addBox('bath_master', 1.40, 0.03, 0.14, 3.35, 1.15, -1.26, 'warmLed', false, false);

  // =========================================================
  // 10. 거실 (사진 10): 우물천장 간접조명 & 월패드
  // =========================================================
  const cx = 6.645;
  const cz = 1.09;
  const cw = 3.60;
  const cd = 3.12;
  addBox('living', cw, 0.025, 0.03, cx, 2.38, cz - cd / 2, 'warmLed', false, false);
  addBox('living', cw, 0.025, 0.03, cx, 2.38, cz + cd / 2, 'warmLed', false, false);
  addBox('living', 0.03, 0.025, cd, cx - cw / 2, 2.38, cz, 'warmLed', false, false);
  addBox('living', 0.03, 0.025, cd, cx + cw / 2, 2.38, cz, 'warmLed', false, false);
  // 월패드
  addBox('living', 0.28, 0.18, 0.02, 5.45, 1.38, -1.00, 'darkPanel', false, false);

  // =========================================================
  // 11. 주방 (사진 4, 11): ㄱ자 싱크대 + 아일랜드 + 홈바 + 냉장고장 빈 틀
  // =========================================================
  // 남쪽 메인 하부장 (x=1.41..4.08, z=4.40..5.02)
  addBox('kitchen', 2.67, 0.84, 0.62, 2.745, 0.42, 4.71, 'creamCab', true);
  addBox('kitchen', 2.69, 0.04, 0.64, 2.745, 0.86, 4.71, 'marble', false, false);
  // 남쪽 상부장 (win_kitchen: x=2.25..3.57, y=1.05..1.55)
  addBox('kitchen', 0.84, 0.66, 0.34, 1.83, 1.94, 4.85, 'creamCab', false, false);
  addBox('kitchen', 1.32, 0.66, 0.34, 2.91, 1.94, 4.85, 'creamCab', false, false);
  addBox('kitchen', 0.51, 0.66, 0.34, 3.825, 1.94, 4.85, 'creamCab', false, false);
  // 싱크볼 & 수전 (win_kitchen 중앙 x=2.91 아래 정렬!)
  addBox('kitchen', 0.76, 0.03, 0.44, 2.91, 0.88, 4.70, 'stainless', false, false);
  addBox('kitchen', 0.035, 0.28, 0.035, 2.91, 1.02, 4.92, 'stainless', false, false);
  addBox('kitchen', 0.03, 0.03, 0.16, 2.91, 1.15, 4.84, 'stainless', false, false);

  // 서쪽 조리대 + 인덕션 자리 + 상부장 (x=1.41..2.03, z=2.70..4.40)
  addBox('kitchen', 0.62, 0.84, 1.70, 1.72, 0.42, 3.55, 'creamCab', true);
  addBox('kitchen', 0.64, 0.04, 1.72, 1.72, 0.86, 3.55, 'marble', false, false);
  addBox('kitchen', 0.50, 0.015, 0.56, 1.72, 0.89, 3.55, 'darkPanel', false, false);
  addBox('kitchen', 0.34, 0.66, 1.70, 1.58, 1.94, 3.55, 'creamCab', false, false);

  // 홈바 수납장 (PD 샤프트 바로 남쪽: z=0.46..1.20)
  addBox('kitchen', 0.62, 0.84, 0.74, 1.72, 0.42, 0.83, 'creamCab', true);
  addBox('kitchen', 0.64, 0.03, 0.74, 1.72, 0.85, 0.83, 'marble', false, false);
  addBox('kitchen', 0.44, 0.44, 0.74, 1.63, 2.10, 0.83, 'creamCab', false, false);
  addBox('kitchen', 0.32, 0.02, 0.70, 1.57, 1.32, 0.83, 'darkPanel', false, false);
  addBox('kitchen', 0.32, 0.02, 0.70, 1.57, 1.64, 0.83, 'darkPanel', false, false);

  // 냉장고장 빈 수납 프레임 (z=1.20..2.70)
  addBox('kitchen', 0.68, 2.30, 0.04, 1.75, 1.15, 1.22, 'creamCab', false, false);
  addBox('kitchen', 0.68, 2.30, 0.04, 1.75, 1.15, 2.68, 'creamCab', false, false);
  addBox('kitchen', 0.68, 0.42, 1.46, 1.75, 2.11, 1.95, 'creamCab', false, false);

  // 아일랜드 조리대 수납장 (평면도 1:1 길이 z=0.13..3.24, 다용도실 북벽/모서리에 빈틈 없이 밀착!)
  addBox('kitchen', 0.66, 0.85, 3.11, 3.77, 0.425, 1.685, 'creamCab', true, false);
  addBox('kitchen', 0.68, 0.04, 3.13, 3.76, 0.87, 1.675, 'marble', false, false);

  // 주방 천장 ㄱ자 리니어 LED
  addBox('kitchen', 1.88, 0.02, 0.05, 2.86, 2.33, 3.98, 'coolLed', false, false);
  addBox('kitchen', 0.05, 0.02, 2.62, 2.31, 2.33, 2.68, 'coolLed', false, false);

  // =========================================================
  // 12. 다용도실 (사진 12): 세탁기 단차(턱), 남쪽 보조 싱크대 하부장
  // =========================================================
  addBox('utility', 0.84, 0.09, 0.84, 5.74, 0.02, 3.80, 'stoneZenda', false, false);
  addBox('utility', 1.06, 0.80, 0.52, 4.82, 0.37, 4.76, 'warmGrayCab', true);
  addBox('utility', 1.08, 0.03, 0.54, 4.82, 0.78, 4.76, 'marble', false, false);
  addBox('utility', 0.42, 0.02, 0.36, 4.83, 0.79, 4.76, 'stainless', false, false);

  // === 배치 병합 실행 (안목 치수 보정 스케일 PLAN_SCALE_X / PLAN_SCALE_Z 일괄 적용) ===
  batches.forEach((entry) => {
    const merged = mergeGeometries(entry.geoms, false);
    entry.geoms.forEach((g) => g.dispose());
    if (!merged) return;
    merged.scale(PLAN_SCALE_X, 1, PLAN_SCALE_Z);
    merged.computeBoundingSphere();
    merged.computeBoundingBox();
    disposableGeoms.push(merged);
    const mesh = new THREE.Mesh(merged, materials[entry.matKey]);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    getRoomGroup(entry.roomId).add(mesh);
  });

  const scaledColliders: ColliderBox[] = colliders.map((c) => ({
    minX: c.minX * PLAN_SCALE_X,
    maxX: c.maxX * PLAN_SCALE_X,
    minZ: c.minZ * PLAN_SCALE_Z,
    maxZ: c.maxZ * PLAN_SCALE_Z,
    ...(c.dynamicId ? { dynamicId: c.dynamicId } : {}),
  }));

  return {
    roomGroups,
    colliders: scaledColliders,
    dispose: () => {
      disposableGeoms.forEach((g) => g.dispose());
      disposableMats.forEach((m) => m.dispose());
    },
  };
}
