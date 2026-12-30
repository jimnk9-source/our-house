import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  CEILING_HEIGHT,
  COFFER_HEIGHT,
  DEFAULT_HEIGHT_CM,
  DOORS,
  DoorDef,
  FloorMaterialType,
  HEIGHT_STEP_CM,
  heightCmToEyeY,
  MAX_HEIGHT_CM,
  MIN_HEIGHT_CM,
  OPEN_PORTALS,
  OUTER_WALL_THICKNESS,
  PLAN_BOUNDS,
  PLAN_SCALE_X,
  PLAN_SCALE_Z,
  RoomDef,
  ROOMS,
  SPAWN_POINT,
  WALL_THICKNESS,
  WALLS,
  WallFinishType,
  WINDOWS,
} from './plan';
import { createHouseTextures, HouseTextures } from './textures';
import { buildHouseBuiltins, ColliderBox } from './builtins';
import { FurnitureTemplate, PlacedFurniture } from './furnitureTypes';
import { CombinedGizmo } from './CombinedGizmo';

export interface PlacedTransformPatch {
  x: number;
  y: number;
  z: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
}

export interface HouseSceneCallbacks {
  onStateChange: (state: PlayerState) => void;
  onSelectFurniture?: (id: string | null) => void;
  onTransformFurnitureCommit?: (id: string, patch: PlacedTransformPatch) => void;
  onOpenFurnitureMenu?: () => void;
}

interface PlacedEntry {
  group: THREE.Group;
  templateSignature: string;
  meshes: THREE.Mesh[];
  materials: THREE.Material[];
  outlines: THREE.LineSegments[];
}

export interface PlayerState {
  x: number;
  z: number;
  yaw: number;
  heightCm: number;
  eyeHeightCm: number;
  heightTick: number;
  roomName: string;
  roomNumber?: string;
  nearbyDoorLabel: string | null;
  pointerLocked: boolean;
}

interface NdcRect {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

const BOX_EDGES: [number, number][] = [
  [0, 1], [1, 3], [3, 2], [2, 0],
  [4, 5], [5, 7], [7, 6], [6, 4],
  [0, 4], [1, 5], [2, 6], [3, 7],
];

const LOOK_SENSITIVITY_POINTER_LOCK = 0.0015;
const LOOK_SENSITIVITY_DRAG = 0.0028;

interface DoorRuntime {
  def: DoorDef;
  pivot: THREE.Group;
  panels: THREE.Object3D[];
  outlines: THREE.LineSegments[];
  isOpen: boolean;
  progress: number;
  collider: ColliderBox;
  center: THREE.Vector3;
  portalBox: THREE.Box3;
  worldBox: THREE.Box3;
}

interface WallRuntime {
  group: THREE.Group;
  adjacentRooms: string[];
  worldBox: THREE.Box3;
}

interface RoomRuntime {
  def: RoomDef;
  group: THREE.Group;
  bounds: THREE.Box3;
  lightPos: THREE.Vector3;
  lightIntensity: number;
  lightRange: number;
}

interface PortalEdge {
  to: string;
  box: THREE.Box3;
  door?: DoorRuntime;
}

export class HouseScene {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private textures: HouseTextures;
  private builtinsCleanup?: () => void;

  private colliders: ColliderBox[] = [];
  private doors: DoorRuntime[] = [];
  private doorMap = new Map<string, DoorRuntime>();
  private walls: WallRuntime[] = [];
  private rooms = new Map<string, RoomRuntime>();
  private portalGraph = new Map<string, PortalEdge[]>();
  private interactiveMeshes: THREE.Object3D[] = [];

  // Shared cached materials & geometries for clean batching and disposal
  private floorMatCache = new Map<FloorMaterialType, THREE.Material>();
  private wallMatCache = new Map<WallFinishType, THREE.Material>();
  private sharedMaterials: THREE.Material[] = [];
  private sharedGeometries: THREE.BufferGeometry[] = [];

  private rafId = 0;
  private lastTime = 0;
  private lastUiEmit = 0;

  // Player state
  private heightCm = DEFAULT_HEIGHT_CM;
  private heightTick = 0;
  private pos = new THREE.Vector3(SPAWN_POINT.x, heightCmToEyeY(DEFAULT_HEIGHT_CM), SPAWN_POINT.z);
  private targetEyeY = heightCmToEyeY(DEFAULT_HEIGHT_CM);
  private yaw = SPAWN_POINT.yaw;
  private pitch = 0;

  // Input state
  private keys = new Set<string>();
  private moveInput = { x: 0, y: 0 };
  private isTouch = false;
  private isPointerLocked = false;
  private isMouseDragging = false;
  private lastDragPos = { x: 0, y: 0 };
  private pointerNdc = new THREE.Vector2(0, 0);
  private hoveredDoorId: string | null = null;
  private hoveredFurnitureId: string | null = null;
  private raycaster = new THREE.Raycaster();
  private rayNdc = new THREE.Vector2();

  // Reusable culling scratch objects (zero GC per frame)
  private frustum = new THREE.Frustum();
  private projScreenMatrix = new THREE.Matrix4();
  private visibleRooms = new Set<string>();
  private roomRects = new Map<string, NdcRect>();
  private cornerView = Array.from({ length: 8 }, () => new THREE.Vector3());
  private clipTemp = new THREE.Vector3();
  private bfsQueue: string[] = [];
  private cullDirty = true;
  private renderDirty = true;
  private lastCullX = NaN;
  private lastCullY = NaN;
  private lastCullZ = NaN;
  private lastCullYaw = NaN;
  private lastCullPitch = NaN;

  // State emission diff cache
  private lastEmittedState: PlayerState | null = null;

  private onStateChange: (state: PlayerState) => void;
  private onSelectFurniture?: (id: string | null) => void;
  private onTransformFurnitureCommit?: (id: string, patch: PlacedTransformPatch) => void;
  private onOpenFurnitureMenu?: () => void;
  private disposed = false;
  private paused = false;

  // Custom placed furniture state
  private furnitureRoot = new THREE.Group();
  private furnitureEntries = new Map<string, PlacedEntry>();
  private furnitureMeshes: THREE.Mesh[] = [];
  private unitBoxGeom?: THREE.BoxGeometry;
  private unitEdgesGeom?: THREE.EdgesGeometry;
  private furnitureOutlineMat?: THREE.LineBasicMaterial;
  private furnitureHoverOutlineMat?: THREE.LineBasicMaterial;
  private furnitureGizmo?: CombinedGizmo;
  private selectedFurnitureId: string | null = null;
  private draggingFurnitureId: string | null = null;
  private dragOffset = new THREE.Vector3();
  private dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private dragHitPoint = new THREE.Vector3();
  private dragMoved = false;

  constructor(container: HTMLElement, callbacks: HouseSceneCallbacks) {
    this.container = container;
    this.onStateChange = callbacks.onStateChange;
    this.onSelectFurniture = callbacks.onSelectFurniture;
    this.onTransformFurnitureCommit = callbacks.onTransformFurnitureCommit;
    this.onOpenFurnitureMenu = callbacks.onOpenFurnitureMenu;

    const isTouch =
      'ontouchstart' in window ||
      navigator.maxTouchPoints > 0 ||
      window.matchMedia('(pointer: coarse)').matches;
    this.isTouch = isTouch;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xcce0f2);
    this.scene.fog = new THREE.Fog(0xd8e6f2, 22, 48);

    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    this.camera = new THREE.PerspectiveCamera(75, w / h, 0.05, 65);
    this.camera.rotation.order = 'YXZ';

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(w, h);
    // 고해상도 노트북 성능 최적화 (계단현상 방지를 위해 antialias는 유지!)
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.25));
    // 최적화: 그림자 맵 비활성화
    this.renderer.shadowMap.enabled = false;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.96;
    container.appendChild(this.renderer.domElement);

    this.textures = createHouseTextures();

    this.setupLighting();
    this.buildRooms();
    this.buildWallsAndWindows();
    this.buildDoors();

    const builtins = buildHouseBuiltins(this.textures);
    this.builtinsCleanup = builtins.dispose;
    builtins.roomGroups.forEach((grp, roomId) => {
      const rr = this.rooms.get(roomId);
      if (rr) {
        rr.group.add(grp);
      } else {
        this.scene.add(grp);
      }
    });
    this.colliders.push(...builtins.colliders);

    this.buildPortalGraph();
    this.scene.add(this.furnitureRoot);
    this.unitBoxGeom = this.trackGeom(new THREE.BoxGeometry(1, 1, 1));
    this.unitEdgesGeom = this.trackGeom(new THREE.EdgesGeometry(this.unitBoxGeom));
    this.furnitureOutlineMat = this.trackMat(
      new THREE.LineBasicMaterial({ color: 0x38bdf8 }),
    );
    this.furnitureHoverOutlineMat = this.trackMat(
      new THREE.LineBasicMaterial({
        color: 0xffeaa8,
        transparent: true,
        opacity: 0.92,
      }),
    );
    const gizmo = new CombinedGizmo(this.camera, this.renderer.domElement, {
      onDragStart: () => {
        this.renderDirty = true;
      },
      onDrag: () => {
        this.renderDirty = true;
      },
      onDragEnd: (target) => {
        if (this.selectedFurnitureId) {
          this.commitFurnitureTransform(this.selectedFurnitureId, target);
        }
        this.renderDirty = true;
      },
    });
    gizmo.clampBoundsXZ = {
      minX: PLAN_BOUNDS.minX + 0.3,
      maxX: PLAN_BOUNDS.maxX - 0.3,
      minZ: PLAN_BOUNDS.minZ + 0.3,
      maxZ: PLAN_BOUNDS.maxZ - 0.3,
    };
    gizmo.minPosY = 0;
    gizmo.minScale = 0.1;
    gizmo.maxScale = 4.0;
    gizmo.anchorBottomOnScaleY = false;
    gizmo.gizmoSize = 0.24;
    this.scene.add(gizmo.root);
    this.furnitureGizmo = gizmo;
    this.updateCameraTransform();

    // 회전 시 첫 노출 프레임 끊김 방지: 모든 셰이더/버퍼를 시작 시 1회 사전 컴파일!
    this.renderer.compile(this.scene, this.camera);

    this.updateVisibilityCulling(true);

    this.bindEvents();
    this.emitState(true);

    this.lastTime = performance.now();
    this.animate(this.lastTime);
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.sharedMaterials.push(m);
    return m;
  }

  private trackGeom<T extends THREE.BufferGeometry>(g: T): T {
    this.sharedGeometries.push(g);
    return g;
  }

  private setupLighting() {
    // 은은한 색감이 하얗게 날아가지 않도록 균형 맞춘 전역 조명 + 경량 실내 PointLight 4개
    const hemi = new THREE.HemisphereLight(0xfbf6ee, 0xc2ab92, 1.32);
    hemi.position.set(1, 10, 0);
    this.scene.add(hemi);

    const amb = new THREE.AmbientLight(0xfff6e9, 0.68);
    this.scene.add(amb);

    // 주 방향광 (남동쪽 창가 느낌, 벽면 방향별 구분)
    const sun = new THREE.DirectionalLight(0xfff2dc, 0.72);
    sun.position.set(16, 12, 10);
    sun.castShadow = false;
    this.scene.add(sun);

    // 반대편 보조 방향광 (북/서쪽 벽 입체감)
    const fill = new THREE.DirectionalLight(0xe4edf7, 0.42);
    fill.position.set(-12, 8, -10);
    fill.castShadow = false;
    this.scene.add(fill);

    // 최소한의 실내 천장광 (빛반사 없는 Lambert 전용, decay=1로 고르고 따뜻하게 밝힘)
    const zoneLights: [number, number, number, number, number][] = [
      [-0.2 * PLAN_SCALE_X, 2.15, -1.6 * PLAN_SCALE_Z, 1.10, 10], // 현관·복도·공용욕실
      [-3.8 * PLAN_SCALE_X, 2.15, 0.8 * PLAN_SCALE_Z, 0.98, 10],  // 4·5번 침실
      [6.645 * PLAN_SCALE_X, 2.30, 1.09 * PLAN_SCALE_Z, 1.18, 12], // 거실·주방 (거실 우물천장 정중앙)
      [5.8 * PLAN_SCALE_X, 2.15, -2.9 * PLAN_SCALE_Z, 1.05, 10],  // 안방·안방욕실
    ];
    for (const [lx, ly, lz, intensity, distance] of zoneLights) {
      const pl = new THREE.PointLight(0xfff5e4, intensity, distance, 1.0);
      pl.position.set(lx, ly, lz);
      pl.matrixAutoUpdate = false;
      pl.updateMatrix();
      this.scene.add(pl);
    }

    const groundGeom = this.trackGeom(new THREE.PlaneGeometry(80, 80));
    const groundMat = this.trackMat(new THREE.MeshLambertMaterial({ color: 0x9ab095 }));
    const ground = new THREE.Mesh(groundGeom, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.18;
    ground.matrixAutoUpdate = false;
    ground.updateMatrix();
    this.scene.add(ground);
  }

  private getFloorMaterial(type: FloorMaterialType): THREE.Material {
    let mat = this.floorMatCache.get(type);
    if (!mat) {
      switch (type) {
        case 'entrance':
          mat = new THREE.MeshLambertMaterial({ map: this.textures.entranceTile });
          break;
        case 'bath':
          mat = new THREE.MeshLambertMaterial({ map: this.textures.bathroomTile });
          break;
        case 'balcony':
          mat = new THREE.MeshLambertMaterial({ map: this.textures.balconyTile });
          break;
        case 'oak':
        default:
          mat = new THREE.MeshLambertMaterial({ map: this.textures.oakFloor });
          break;
      }
      this.floorMatCache.set(type, this.trackMat(mat));
    }
    return mat;
  }

  private getWallMaterial(finish: WallFinishType = 'ivory'): THREE.Material {
    let mat = this.wallMatCache.get(finish);
    if (!mat) {
      switch (finish) {
        case 'accent':
          mat = new THREE.MeshLambertMaterial({ map: this.textures.accentWall });
          break;
        case 'terracotta':
          mat = new THREE.MeshLambertMaterial({ map: this.textures.terracottaWall });
          break;
        case 'bathTile':
          mat = new THREE.MeshLambertMaterial({ map: this.textures.bathroomWallTile });
          break;
        case 'marble':
          mat = new THREE.MeshLambertMaterial({ map: this.textures.marbleWall });
          break;
        case 'balcony':
          mat = new THREE.MeshLambertMaterial({ color: 0xc5c8c4 });
          break;
        case 'ivory':
        default:
          mat = new THREE.MeshLambertMaterial({ map: this.textures.ivoryWallpaper });
          break;
      }
      this.wallMatCache.set(finish, this.trackMat(mat));
    }
    return mat;
  }

  private buildRooms() {
    const ceilMat = this.trackMat(
      new THREE.MeshLambertMaterial({ map: this.textures.ceilingWhite }),
    );
    const ledMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
    );

    ROOMS.forEach((room) => {
      const grp = new THREE.Group();
      grp.name = `room_${room.id}`;
      grp.matrixAutoUpdate = false;
      grp.updateMatrix();

      const w = room.x2 - room.x1;
      const d = room.z2 - room.z1;
      const cx = (room.x1 + room.x2) / 2;
      const cz = (room.z1 + room.z2) / 2;
      const fy = room.floorY ?? 0;
      const cy = room.ceilingY ?? CEILING_HEIGHT;

      const addStaticMesh = (geom: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => {
        const mesh = new THREE.Mesh(this.trackGeom(geom), mat);
        mesh.position.set(x, y, z);
        mesh.matrixAutoUpdate = false;
        mesh.updateMatrix();
        grp.add(mesh);
      };

      // 바닥
      addStaticMesh(new THREE.BoxGeometry(w, 0.10, d), this.getFloorMaterial(room.floor), cx, fy - 0.05, cz);

      // 천장 (거실 우물천장 LED 라인과 정확히 정렬)
      if (room.coffered) {
        addStaticMesh(new THREE.BoxGeometry(w, 0.08, d), ceilMat, cx, COFFER_HEIGHT + 0.04, cz);
        const cw = 3.60 * PLAN_SCALE_X;
        const cd = 3.12 * PLAN_SCALE_Z;
        const borderH = COFFER_HEIGHT - CEILING_HEIGHT;
        const topDepth = Math.max(0.1, (d - cd) / 2);
        const sideWidth = Math.max(0.1, (w - cw) / 2);
        addStaticMesh(new THREE.BoxGeometry(w, borderH, topDepth), ceilMat, cx, CEILING_HEIGHT + borderH / 2, room.z1 + topDepth / 2);
        addStaticMesh(new THREE.BoxGeometry(w, borderH, topDepth), ceilMat, cx, CEILING_HEIGHT + borderH / 2, room.z2 - topDepth / 2);
        addStaticMesh(new THREE.BoxGeometry(sideWidth, borderH, cd), ceilMat, room.x1 + sideWidth / 2, CEILING_HEIGHT + borderH / 2, cz);
        addStaticMesh(new THREE.BoxGeometry(sideWidth, borderH, cd), ceilMat, room.x2 - sideWidth / 2, CEILING_HEIGHT + borderH / 2, cz);
      } else {
        addStaticMesh(new THREE.BoxGeometry(w, 0.08, d), ceilMat, cx, cy + 0.04, cz);
      }

      const lx = room.lightPos ? room.lightPos[0] : cx;
      const lz = room.lightPos ? room.lightPos[1] : cz;
      if (!room.coffered) {
        const size = Math.min(0.62, Math.min(w, d) * 0.42);
        addStaticMesh(new THREE.BoxGeometry(size, 0.025, size), ledMat, lx, cy - 0.012, lz);
      }

      this.scene.add(grp);
      this.rooms.set(room.id, {
        def: room,
        group: grp,
        bounds: new THREE.Box3(
          new THREE.Vector3(room.x1 - 0.25, -0.15, room.z1 - 0.25),
          new THREE.Vector3(room.x2 + 0.25, cy + 0.2, room.z2 + 0.25),
        ),
        lightPos: new THREE.Vector3(lx, cy - 0.24, lz),
        lightIntensity: room.lightIntensity ?? 1.2,
        lightRange: Math.max(6.5, Math.max(w, d) * 2.2),
      });
    });
  }

  private findAdjacentRooms(x1: number, z1: number, x2: number, z2: number): string[] {
    const minX = Math.min(x1, x2) - 0.30;
    const maxX = Math.max(x1, x2) + 0.30;
    const minZ = Math.min(z1, z2) - 0.30;
    const maxZ = Math.max(z1, z2) + 0.30;
    const list: string[] = [];
    for (const r of ROOMS) {
      if (r.x2 >= minX && r.x1 <= maxX && r.z2 >= minZ && r.z1 <= maxZ) {
        list.push(r.id);
      }
    }
    return list;
  }

  private buildWallsAndWindows() {
    const trimMat = this.trackMat(
      new THREE.MeshLambertMaterial({ map: this.textures.woodTrim }),
    );
    const sideMat = this.trackMat(
      new THREE.MeshLambertMaterial({ color: 0xd8cec0 }),
    );
    const frameMat = this.trackMat(
      new THREE.MeshLambertMaterial({ color: 0xe3dcd0 }),
    );
    const glassMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xcce5f4,
        transparent: true,
        opacity: 0.25,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    const railMat = this.trackMat(
      new THREE.MeshLambertMaterial({ color: 0x26282c }),
    );

    const wallMap = new Map<string, WallRuntime>();

    WALLS.forEach((wall) => {
      const dx = wall.x2 - wall.x1;
      const dz = wall.z2 - wall.z1;
      const len = Math.hypot(dx, dz);
      const ux = dx / len;
      const uz = dz / len;
      const angle = Math.atan2(dz, dx);
      const thick = wall.thickness ?? WALL_THICKNESS;
      const height = wall.height ?? CEILING_HEIGHT + 0.02;

      const autoWindowOpenings = WINDOWS.filter((w) => w.wallId === wall.id).map((win) => {
        const t1 = (win.x1 - wall.x1) * ux + (win.z1 - wall.z1) * uz;
        const t2 = (win.x2 - wall.x1) * ux + (win.z2 - wall.z1) * uz;
        return {
          start: Math.min(t1, t2),
          width: Math.abs(t2 - t1),
          bottom: win.bottom,
          top: win.top,
          kind: 'window' as const,
        };
      });

      const openings = [...(wall.openings ?? []), ...autoWindowOpenings].sort(
        (a, b) => a.start - b.start,
      );

      const wallGroup = new THREE.Group();
      wallGroup.position.set(wall.x1, 0, wall.z1);
      wallGroup.rotation.y = -angle;
      wallGroup.matrixAutoUpdate = false;
      wallGroup.updateMatrix();

      const matFront = this.getWallMaterial(wall.finish);
      const matBack = this.getWallMaterial(wall.finishBack ?? wall.finish);
      const wallMats = [sideMat, sideMat, sideMat, sideMat, matFront, matBack];

      const trimGeoms: THREE.BufferGeometry[] = [];
      const addTrimBox = (w: number, h: number, d: number, x: number, y: number, z: number) => {
        const g = new THREE.BoxGeometry(w, h, d);
        g.translate(x, y, z);
        const ni = g.index ? g.toNonIndexed() : g;
        if (ni !== g) g.dispose();
        trimGeoms.push(ni);
      };

      const addSegment = (
        sStart: number,
        sWidth: number,
        sBottom: number,
        sTop: number,
        addCollider: boolean,
        addBaseboard: boolean,
      ) => {
        if (sWidth <= 0.01 || sTop - sBottom <= 0.01) return;
        const sh = sTop - sBottom;
        const mesh = new THREE.Mesh(this.trackGeom(new THREE.BoxGeometry(sWidth, sh, thick)), wallMats);
        mesh.position.set(sStart + sWidth / 2, sBottom + sh / 2, 0);
        mesh.matrixAutoUpdate = false;
        mesh.updateMatrix();
        wallGroup.add(mesh);

        if (
          addBaseboard &&
          sBottom <= 0.01 &&
          wall.finish !== 'bathTile' &&
          wall.finishBack !== 'bathTile' &&
          wall.finish !== 'balcony' &&
          wall.finishBack !== 'balcony'
        ) {
          addTrimBox(sWidth, 0.075, thick + 0.016, sStart + sWidth / 2, 0.0375, 0);
        }

        if (addCollider) {
          const wx1 = wall.x1 + ux * sStart;
          const wz1 = wall.z1 + uz * sStart;
          const wx2 = wall.x1 + ux * (sStart + sWidth);
          const wz2 = wall.z1 + uz * (sStart + sWidth);
          this.colliders.push({
            minX: Math.min(wx1, wx2) - thick / 2,
            maxX: Math.max(wx1, wx2) + thick / 2,
            minZ: Math.min(wz1, wz2) - thick / 2,
            maxZ: Math.max(wz1, wz2) + thick / 2,
          });
        }
      };

      let cursor = 0;
      openings.forEach((op) => {
        if (op.start > cursor) {
          addSegment(cursor, op.start - cursor, 0, height, true, true);
        }
        if (op.bottom > 0.01) {
          addSegment(op.start, op.width, 0, op.bottom, true, true);
        }
        if (op.top < height) {
          addSegment(op.start, op.width, op.top, height, false, false);
        }
        if (op.kind === 'door' || op.kind === 'open') {
          const ft = thick + 0.032;
          addTrimBox(0.04, op.top, ft, op.start + 0.02, op.top / 2, 0);
          addTrimBox(0.04, op.top, ft, op.start + op.width - 0.02, op.top / 2, 0);
          addTrimBox(op.width, 0.045, ft, op.start + op.width / 2, op.top - 0.022, 0);
        }
        cursor = Math.max(cursor, op.start + op.width);
      });
      if (cursor < len) {
        addSegment(cursor, len - cursor, 0, height, true, true);
      }

      // 걸레받이 + 문틀 몰딩을 벽당 단 1개 드로우콜로 병합!
      if (trimGeoms.length > 0) {
        const mergedTrim = mergeGeometries(trimGeoms, false);
        trimGeoms.forEach((g) => g.dispose());
        if (mergedTrim) {
          const trimMesh = new THREE.Mesh(this.trackGeom(mergedTrim), trimMat);
          trimMesh.matrixAutoUpdate = false;
          trimMesh.updateMatrix();
          wallGroup.add(trimMesh);
        }
      }

      this.scene.add(wallGroup);

      const worldBox = new THREE.Box3(
        new THREE.Vector3(Math.min(wall.x1, wall.x2) - 0.35, -0.1, Math.min(wall.z1, wall.z2) - 0.35),
        new THREE.Vector3(Math.max(wall.x1, wall.x2) + 0.35, height + 0.1, Math.max(wall.z1, wall.z2) + 0.35),
      );
      const runtime: WallRuntime = {
        group: wallGroup,
        adjacentRooms: this.findAdjacentRooms(wall.x1, wall.z1, wall.x2, wall.z2),
        worldBox,
      };
      this.walls.push(runtime);
      wallMap.set(wall.id, runtime);
    });

    // 창문 프레임 / 유리 / 병합된 난간을 해당 벽 그룹에 포함 (벽 컬링 시 창문도 함께 숨김!)
    WINDOWS.forEach((win) => {
      const dx = win.x2 - win.x1;
      const dz = win.z2 - win.z1;
      const len = Math.hypot(dx, dz);
      const angle = Math.atan2(dz, dx);
      const h = win.top - win.bottom;

      const wg = new THREE.Group();
      wg.position.set((win.x1 + win.x2) / 2, win.bottom + h / 2, (win.z1 + win.z2) / 2);
      wg.rotation.y = -angle;
      wg.matrixAutoUpdate = false;
      wg.updateMatrix();

      const isWinAlongX = Math.abs(dx) >= Math.abs(dz);
      const thickScale = isWinAlongX ? PLAN_SCALE_Z : PLAN_SCALE_X;
      const depth = OUTER_WALL_THICKNESS * thickScale + 0.02;
      const frameGeoms: THREE.BufferGeometry[] = [];
      const pushFrame = (bw: number, bh: number, bd: number, bx: number, by: number, bz: number) => {
        const g = new THREE.BoxGeometry(bw, bh, bd);
        g.translate(bx, by, bz);
        const ni = g.index ? g.toNonIndexed() : g;
        if (ni !== g) g.dispose();
        frameGeoms.push(ni);
      };
      pushFrame(len, 0.055, depth, 0, h / 2 - 0.027, 0);
      pushFrame(len, 0.065, depth, 0, -h / 2 + 0.032, 0);
      pushFrame(0.055, h, depth, -len / 2 + 0.027, 0, 0);
      pushFrame(0.055, h, depth, len / 2 - 0.027, 0, 0);
      for (let i = 1; i < win.panes; i++) {
        pushFrame(0.05, h - 0.08, 0.09, -len / 2 + (len / win.panes) * i, 0, 0);
      }
      const mergedFrame = mergeGeometries(frameGeoms, false);
      frameGeoms.forEach((g) => g.dispose());
      if (mergedFrame) {
        const fMesh = new THREE.Mesh(this.trackGeom(mergedFrame), frameMat);
        fMesh.matrixAutoUpdate = false;
        fMesh.updateMatrix();
        wg.add(fMesh);
      }

      const glassMesh = new THREE.Mesh(this.trackGeom(new THREE.PlaneGeometry(len - 0.08, h - 0.08)), glassMat);
      glassMesh.matrixAutoUpdate = false;
      glassMesh.updateMatrix();
      wg.add(glassMesh);

      const parentWall = wallMap.get(win.wallId);
      if (parentWall) {
        // 월드 좌표계 창문 그룹을 벽 로컬 좌표 대신 직접 씬에 두고 동일 visibility 배열로 묶음
        this.scene.add(wg);
        const railGroups: THREE.Object3D[] = [wg];

        if (win.hasRailing) {
          const railOffset = 0.20 * thickScale;
          const railTopY = Math.max(1.22, win.bottom + 0.42);
          const railBotY = Math.max(0.28, win.bottom + 0.02);
          const railH = Math.max(0.32, railTopY - railBotY);
          const railCenterY = (railTopY + railBotY) / 2;

          const rGeoms: THREE.BufferGeometry[] = [];
          const pushRail = (bw: number, bh: number, bd: number, bx: number, by: number) => {
            const g = new THREE.BoxGeometry(bw, bh, bd);
            g.translate(bx, by, 0);
            const ni = g.index ? g.toNonIndexed() : g;
            if (ni !== g) g.dispose();
            rGeoms.push(ni);
          };
          pushRail(len, 0.035, 0.035, 0, railH / 2);
          pushRail(len, 0.025, 0.025, 0, -railH / 2);
          const bars = Math.max(4, Math.floor(len / 0.16));
          for (let i = 0; i <= bars; i++) {
            pushRail(0.016, railH, 0.016, -len / 2 + (len / bars) * i, 0);
          }
          const mergedRail = mergeGeometries(rGeoms, false);
          rGeoms.forEach((g) => g.dispose());
          if (mergedRail) {
            const rMesh = new THREE.Mesh(this.trackGeom(mergedRail), railMat);
            rMesh.position.set(
              win.outwardNormal[0] * railOffset + (win.x1 + win.x2) / 2,
              railCenterY,
              win.outwardNormal[1] * railOffset + (win.z1 + win.z2) / 2,
            );
            rMesh.rotation.y = -angle;
            rMesh.matrixAutoUpdate = false;
            rMesh.updateMatrix();
            this.scene.add(rMesh);
            railGroups.push(rMesh);
          }
        }

        // 창문/난간도 wallRuntime 목록에 등록해 보이지 않는 방 창문/난간 숨김!
        const winBox = new THREE.Box3(
          new THREE.Vector3(Math.min(win.x1, win.x2) - 0.35, win.bottom - 0.2, Math.min(win.z1, win.z2) - 0.35),
          new THREE.Vector3(Math.max(win.x1, win.x2) + 0.35, win.top + 0.2, Math.max(win.z1, win.z2) + 0.35),
        );
        railGroups.forEach((obj) => {
          this.walls.push({
            group: obj as THREE.Group,
            adjacentRooms: parentWall.adjacentRooms,
            worldBox: winBox,
          });
        });
      } else {
        this.scene.add(wg);
      }
    });
  }

  private buildDoors() {
    const doorMat = this.trackMat(
      new THREE.MeshLambertMaterial({ map: this.textures.doorWood }),
    );
    const frontDoorMat = this.trackMat(
      new THREE.MeshLambertMaterial({ color: 0x3b3d42 }),
    );
    const handleMat = this.trackMat(
      new THREE.MeshLambertMaterial({ color: 0x26282b }),
    );
    const glassMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xdff0f8,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );

    const handleGeom = this.trackGeom(new THREE.BoxGeometry(0.11, 0.025, 0.11));
    // 문짝 두께(0.04m)보다 앞뒤로 충분히 튀어나오게 해 Z-파이팅(깜빡임) 방지
    const gripGeom = this.trackGeom(new THREE.BoxGeometry(0.02, 0.14, 0.08));
    const outlineMat = this.trackMat(
      new THREE.LineBasicMaterial({
        color: 0xffeaa8,
        transparent: true,
        opacity: 0.92,
      }),
    );

    const makeOutline = (bw: number, bh: number, bd: number): THREE.LineSegments => {
      const boxG = new THREE.BoxGeometry(bw, bh, bd);
      const edgesG = this.trackGeom(new THREE.EdgesGeometry(boxG));
      boxG.dispose();
      const line = new THREE.LineSegments(edgesG, outlineMat);
      line.visible = false;
      return line;
    };

    DOORS.forEach((def) => {
      const pivot = new THREE.Group();
      pivot.position.set(def.x, 0, def.z);
      pivot.rotation.y = -def.yaw;

      const panels: THREE.Object3D[] = [];
      const outlines: THREE.LineSegments[] = [];
      const isFront = def.id === 'door_front';

      if (def.kind === 'swing') {
        const pw = def.width - 0.02;
        const ph = def.height - 0.02;
        const panel = new THREE.Mesh(
          this.trackGeom(new THREE.BoxGeometry(pw, ph, 0.045)),
          isFront ? frontDoorMat : doorMat,
        );
        panel.position.set(def.width / 2, def.height / 2, 0);
        panel.userData.doorId = def.id;
        const outline = makeOutline(pw + 0.012, ph + 0.012, 0.058);
        panel.add(outline);
        outlines.push(outline);
        pivot.add(panel);
        panels.push(panel);
        this.interactiveMeshes.push(panel);

        const h1 = new THREE.Mesh(handleGeom, handleMat);
        h1.position.set(def.width - 0.11, 0.98, 0);
        pivot.add(h1);
      } else if (def.kind === 'double') {
        // 양개도어 (좌·우 두 짝이 대칭으로 열림: openAngle > 0은 로컬 -Z, < 0은 로컬 +Z)
        const halfW = def.width / 2;
        const pw = halfW - 0.015;
        const ph = def.height - 0.02;
        const leftPivot = new THREE.Group();
        leftPivot.position.set(0, 0, 0);
        const leftPanel = new THREE.Mesh(
          this.trackGeom(new THREE.BoxGeometry(pw, ph, 0.04)),
          doorMat,
        );
        leftPanel.position.set(halfW / 2, def.height / 2, 0);
        leftPanel.userData.doorId = def.id;
        const leftOutline = makeOutline(pw + 0.012, ph + 0.012, 0.054);
        leftPanel.add(leftOutline);
        outlines.push(leftOutline);
        leftPivot.add(leftPanel);
        const leftGrip = new THREE.Mesh(gripGeom, handleMat);
        leftGrip.position.set(halfW - 0.055, 0.98, 0);
        leftPivot.add(leftGrip);

        const rightPivot = new THREE.Group();
        rightPivot.position.set(def.width, 0, 0);
        const rightPanel = new THREE.Mesh(
          this.trackGeom(new THREE.BoxGeometry(pw, ph, 0.04)),
          doorMat,
        );
        rightPanel.position.set(-halfW / 2, def.height / 2, 0);
        rightPanel.userData.doorId = def.id;
        const rightOutline = makeOutline(pw + 0.012, ph + 0.012, 0.054);
        rightPanel.add(rightOutline);
        outlines.push(rightOutline);
        rightPivot.add(rightPanel);
        const rightGrip = new THREE.Mesh(gripGeom, handleMat);
        rightGrip.position.set(-halfW + 0.055, 0.98, 0);
        rightPivot.add(rightGrip);

        pivot.add(leftPivot, rightPivot);
        panels.push(leftPivot, rightPivot);
        this.interactiveMeshes.push(leftPanel, rightPanel);
      } else {
        const count = def.kind === 'sliding3' ? 3 : 2;
        const pw = def.width / count + 0.03;
        const frameMat = def.isGlass ? handleMat : doorMat;
        for (let i = 0; i < count; i++) {
          const pg = new THREE.Group();
          const baseX = (i + 0.5) * (def.width / count);
          pg.position.set(baseX, def.height / 2, (i - (count - 1) / 2) * 0.024);
          pg.userData.baseX = baseX;
          pg.userData.panelIndex = i;
          pg.userData.count = count;

          if (def.isGlass) {
            const glass = new THREE.Mesh(
              this.trackGeom(new THREE.PlaneGeometry(pw - 0.05, def.height - 0.08)),
              glassMat,
            );
            glass.userData.doorId = def.id;
            pg.add(glass);
            this.interactiveMeshes.push(glass);

            const stGeoms: THREE.BufferGeometry[] = [];
            const pushSt = (bw: number, bh: number, bx: number, by: number) => {
              const g = new THREE.BoxGeometry(bw, bh, 0.025);
              g.translate(bx, by, 0);
              const ni = g.index ? g.toNonIndexed() : g;
              if (ni !== g) g.dispose();
              stGeoms.push(ni);
            };
            pushSt(0.035, def.height, -pw / 2 + 0.017, 0);
            pushSt(0.035, def.height, pw / 2 - 0.017, 0);
            pushSt(pw, 0.04, 0, def.height / 2 - 0.02);
            pushSt(pw, 0.05, 0, -def.height / 2 + 0.025);
            const mergedSt = mergeGeometries(stGeoms, false);
            stGeoms.forEach((g) => g.dispose());
            if (mergedSt) {
              pg.add(new THREE.Mesh(this.trackGeom(mergedSt), frameMat));
            }
            const glassOutline = makeOutline(pw + 0.012, def.height + 0.012, 0.04);
            pg.add(glassOutline);
            outlines.push(glassOutline);
          } else {
            const solid = new THREE.Mesh(
              this.trackGeom(new THREE.BoxGeometry(pw - 0.01, def.height - 0.03, 0.028)),
              doorMat,
            );
            solid.userData.doorId = def.id;
            const solidOutline = makeOutline(pw + 0.004, def.height - 0.018, 0.042);
            solid.add(solidOutline);
            outlines.push(solidOutline);
            pg.add(solid);
            this.interactiveMeshes.push(solid);

            const grip = new THREE.Mesh(gripGeom, handleMat);
            grip.position.set(i === 0 ? pw / 2 - 0.06 : -pw / 2 + 0.06, -0.05, 0);
            pg.add(grip);
          }

          pivot.add(pg);
          panels.push(pg);
        }
      }

      this.scene.add(pivot);

      const cos = Math.cos(def.yaw);
      const sin = Math.sin(def.yaw);
      const x2 = def.x + cos * def.width;
      const z2 = def.z + sin * def.width;
      const pad = 0.30;

      const collider: ColliderBox = {
        minX: Math.min(def.x, x2) - 0.06,
        maxX: Math.max(def.x, x2) + 0.06,
        minZ: Math.min(def.z, z2) - 0.06,
        maxZ: Math.max(def.z, z2) + 0.06,
        dynamicId: def.id,
      };
      this.colliders.push(collider);

      const portalBox = new THREE.Box3(
        new THREE.Vector3(Math.min(def.x, x2) - pad, 0, Math.min(def.z, z2) - pad),
        new THREE.Vector3(Math.max(def.x, x2) + pad, def.height + 0.2, Math.max(def.z, z2) + pad),
      );
      const worldBox = new THREE.Box3(
        new THREE.Vector3(Math.min(def.x, x2) - def.width, 0, Math.min(def.z, z2) - def.width),
        new THREE.Vector3(Math.max(def.x, x2) + def.width, def.height + 0.2, Math.max(def.z, z2) + def.width),
      );

      const runtime: DoorRuntime = {
        def,
        pivot,
        panels,
        outlines,
        isOpen: def.initialOpen,
        progress: def.initialOpen ? 1 : 0,
        collider,
        center: new THREE.Vector3((def.x + x2) / 2, 1.1, (def.z + z2) / 2),
        portalBox,
        worldBox,
      };
      this.applyDoorTransform(runtime);
      this.doors.push(runtime);
      this.doorMap.set(def.id, runtime);
    });
  }

  private buildPortalGraph() {
    const addEdge = (from: string, edge: PortalEdge) => {
      let arr = this.portalGraph.get(from);
      if (!arr) {
        arr = [];
        this.portalGraph.set(from, arr);
      }
      arr.push(edge);
    };

    // 문으로 연결되는 양방향 포탈
    this.doors.forEach((d) => {
      const [a, b] = d.def.connects;
      if (a === b) return;
      addEdge(a, { to: b, box: d.portalBox, door: d });
      addEdge(b, { to: a, box: d.portalBox, door: d });
    });

    // 문 없는 오픈 공간 연결부 (복도-거실, 복도-주방, 주방-거실)
    OPEN_PORTALS.forEach((op) => {
      const box = new THREE.Box3(
        new THREE.Vector3(Math.min(op.x1, op.x2) - 0.35, 0, Math.min(op.z1, op.z2) - 0.35),
        new THREE.Vector3(Math.max(op.x1, op.x2) + 0.35, CEILING_HEIGHT, Math.max(op.z1, op.z2) + 0.35),
      );
      addEdge(op.a, { to: op.b, box });
      addEdge(op.b, { to: op.a, box });
    });
  }

  private applyDoorTransform(d: DoorRuntime) {
    if (d.def.kind === 'swing') {
      const target = (d.def.openAngle ?? -Math.PI * 0.48) * d.progress;
      d.pivot.rotation.y = -d.def.yaw + target;
    } else if (d.def.kind === 'double') {
      const target = (d.def.openAngle ?? Math.PI * 0.48) * d.progress;
      d.panels[0].rotation.y = target;
      d.panels[1].rotation.y = -target;
    } else {
      d.panels.forEach((pg) => {
        const baseX = pg.userData.baseX as number;
        const idx = pg.userData.panelIndex as number;
        const count = pg.userData.count as number;
        const openX = d.def.width / count / 2 + 0.02;
        if (idx > 0) {
          pg.position.x = THREE.MathUtils.lerp(baseX, openX + idx * 0.015, d.progress);
        }
      });
    }
  }

  /**
   * 3D 박스의 12개 모서리를 카메라 뷰 공간에서 near 평면으로 클리핑한 뒤 NDC 화면 사각형 반환.
   * 카메라 완전히 뒤에 있으면 null 반환, 카메라가 박스 내부에 있으면 전체 화면 반환.
   */
  private projectBoxToNdcRect(box: THREE.Box3): NdcRect | null {
    if (box.containsPoint(this.pos)) {
      return { minX: -1, maxX: 1, minY: -1, maxY: 1 };
    }
    const near = this.camera.near;
    const min = box.min;
    const max = box.max;
    const viewMat = this.camera.matrixWorldInverse;
    const projMat = this.camera.projectionMatrix;

    let idx = 0;
    for (let ix = 0; ix < 2; ix++) {
      const cx = ix === 0 ? min.x : max.x;
      for (let iy = 0; iy < 2; iy++) {
        const cy = iy === 0 ? min.y : max.y;
        for (let iz = 0; iz < 2; iz++) {
          const cz = iz === 0 ? min.z : max.z;
          this.cornerView[idx++].set(cx, cy, cz).applyMatrix4(viewMat);
        }
      }
    }

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let anyVisible = false;

    const includePoint = (v: THREE.Vector3) => {
      this.clipTemp.copy(v).applyMatrix4(projMat);
      if (this.clipTemp.x < minX) minX = this.clipTemp.x;
      if (this.clipTemp.x > maxX) maxX = this.clipTemp.x;
      if (this.clipTemp.y < minY) minY = this.clipTemp.y;
      if (this.clipTemp.y > maxY) maxY = this.clipTemp.y;
      anyVisible = true;
    };

    for (let i = 0; i < BOX_EDGES.length; i++) {
      const [ia, ib] = BOX_EDGES[i];
      const a = this.cornerView[ia];
      const b = this.cornerView[ib];
      const aIn = a.z < -near;
      const bIn = b.z < -near;
      if (!aIn && !bIn) continue;
      if (aIn && bIn) {
        includePoint(a);
        includePoint(b);
      } else {
        const t = (-near - a.z) / (b.z - a.z);
        this.clipTemp.set(
          a.x + (b.x - a.x) * t,
          a.y + (b.y - a.y) * t,
          -near,
        );
        const clippedX = this.clipTemp.x;
        const clippedY = this.clipTemp.y;
        const clippedZ = this.clipTemp.z;
        includePoint(aIn ? a : b);
        this.clipTemp.set(clippedX, clippedY, clippedZ);
        includePoint(this.clipTemp);
      }
    }

    if (!anyVisible) return null;
    if (maxX < -1 || minX > 1 || maxY < -1 || minY > 1) return null;
    return {
      minX: Math.max(-1, minX),
      maxX: Math.min(1, maxX),
      minY: Math.max(-1, minY),
      maxY: Math.min(1, maxY),
    };
  }

  private intersectNdcRect(a: NdcRect, b: NdcRect): NdcRect | null {
    const minX = a.minX > b.minX ? a.minX : b.minX;
    const maxX = a.maxX < b.maxX ? a.maxX : b.maxX;
    const minY = a.minY > b.minY ? a.minY : b.minY;
    const maxY = a.maxY < b.maxY ? a.maxY : b.maxY;
    if (minX >= maxX || minY >= maxY) return null;
    return { minX, maxX, minY, maxY };
  }

  /**
   * 화면 공간 포탈 클리핑 + 오클루전 + 프러스텀 컬링:
   * - 현재 방에서 출발해 문/오픈 통로 포탈의 2D 화면 영역(NDC Rect)을 계속 좁히며 BFS 탐색!
   * - 벽 뒤에 가려져 이전 문틈으로 보이지 않는 방/복도, 닫힌 문 뒤 방, 시야 밖 요소는 모두 숨김 처리!
   */
  private updateVisibilityCulling(force = false) {
    if (
      !force &&
      !this.cullDirty &&
      this.pos.x === this.lastCullX &&
      this.pos.y === this.lastCullY &&
      this.pos.z === this.lastCullZ &&
      this.yaw === this.lastCullYaw &&
      this.pitch === this.lastCullPitch
    ) {
      return;
    }

    this.cullDirty = false;
    this.lastCullX = this.pos.x;
    this.lastCullY = this.pos.y;
    this.lastCullZ = this.pos.z;
    this.lastCullYaw = this.yaw;
    this.lastCullPitch = this.pitch;

    this.camera.updateMatrixWorld();
    this.projScreenMatrix.multiplyMatrices(
      this.camera.projectionMatrix,
      this.camera.matrixWorldInverse,
    );
    this.frustum.setFromProjectionMatrix(this.projScreenMatrix);

    const startRoom = this.getCurrentRoom() ?? this.getClosestRoom();
    this.visibleRooms.clear();
    this.roomRects.clear();
    this.bfsQueue.length = 0;

    if (startRoom) {
      this.visibleRooms.add(startRoom.id);
      this.roomRects.set(startRoom.id, { minX: -1, maxX: 1, minY: -1, maxY: 1 });
      this.bfsQueue.push(startRoom.id);
    }

    let head = 0;
    const eps = 0.006;
    while (head < this.bfsQueue.length && head < 64) {
      const curId = this.bfsQueue[head++];
      const curRect = this.roomRects.get(curId);
      const edges = this.portalGraph.get(curId);
      if (!curRect || !edges) continue;

      for (let i = 0; i < edges.length; i++) {
        const edge = edges[i];
        // 닫힌 불투명 문은 뒤쪽 공간을 완벽히 차단!
        if (edge.door && !edge.door.def.isGlass && edge.door.progress <= 0.02) {
          continue;
        }
        const targetRoom = this.rooms.get(edge.to);
        if (!targetRoom) continue;

        // 포탈이 현재 보이는 개구부 창(curRect) 안에 실제로 들어오는지 2D 클리핑 검사
        const portalRect = this.projectBoxToNdcRect(edge.box);
        if (!portalRect) continue;
        const throughRect = this.intersectNdcRect(curRect, portalRect);
        if (!throughRect) continue;

        const roomProj = this.projectBoxToNdcRect(targetRoom.bounds);
        if (!roomProj) continue;
        const nextRect = this.intersectNdcRect(throughRect, roomProj);
        if (!nextRect) continue;

        const prevRect = this.roomRects.get(edge.to);
        if (!prevRect) {
          this.visibleRooms.add(edge.to);
          this.roomRects.set(edge.to, nextRect);
          this.bfsQueue.push(edge.to);
        } else {
          // 다른 포탈로 더 넓은 시야가 열리면 영역 확장 후 재전파
          const uMinX = prevRect.minX < nextRect.minX ? prevRect.minX : nextRect.minX;
          const uMaxX = prevRect.maxX > nextRect.maxX ? prevRect.maxX : nextRect.maxX;
          const uMinY = prevRect.minY < nextRect.minY ? prevRect.minY : nextRect.minY;
          const uMaxY = prevRect.maxY > nextRect.maxY ? prevRect.maxY : nextRect.maxY;
          if (
            uMinX < prevRect.minX - eps ||
            uMaxX > prevRect.maxX + eps ||
            uMinY < prevRect.minY - eps ||
            uMaxY > prevRect.maxY + eps
          ) {
            prevRect.minX = uMinX;
            prevRect.maxX = uMaxX;
            prevRect.minY = uMinY;
            prevRect.maxY = uMaxY;
            this.bfsQueue.push(edge.to);
          }
        }
      }
    }

    // 1. 방 그룹 가시성 적용 (바닥 + 천장 + 천장등 + 병합된 빌트인 + 실링팬 일괄 컬링)
    this.rooms.forEach((rr, id) => {
      rr.group.visible = this.visibleRooms.has(id);
    });

    // 2. 벽/창문/난간 가시성 (인접 보이는 방의 클리핑 화면 영역과 실제로 겹칠 때만 렌더링!)
    for (let i = 0; i < this.walls.length; i++) {
      const w = this.walls[i];
      if (!this.frustum.intersectsBox(w.worldBox)) {
        w.group.visible = false;
        continue;
      }
      let wRect: NdcRect | null = null;
      let vis = false;
      for (let j = 0; j < w.adjacentRooms.length; j++) {
        const adjRect = this.roomRects.get(w.adjacentRooms[j]);
        if (!adjRect) continue;
        if (adjRect.minX <= -0.999 && adjRect.maxX >= 0.999 && adjRect.minY <= -0.999 && adjRect.maxY >= 0.999) {
          vis = true;
          break;
        }
        if (wRect === null) {
          wRect = this.projectBoxToNdcRect(w.worldBox);
          if (!wRect) break;
        }
        if (this.intersectNdcRect(adjRect, wRect)) {
          vis = true;
          break;
        }
      }
      w.group.visible = vis;
    }

    // 3. 문 가시성 (인접 보이는 방의 클리핑 영역 + 프러스텀)
    for (let i = 0; i < this.doors.length; i++) {
      const d = this.doors[i];
      if (!this.frustum.intersectsBox(d.worldBox)) {
        d.pivot.visible = false;
        continue;
      }
      const [a, b] = d.def.connects;
      const rA = this.roomRects.get(a);
      const rB = this.roomRects.get(b);
      if (!rA && !rB) {
        d.pivot.visible = false;
        continue;
      }
      let vis = false;
      if (
        (rA && rA.minX <= -0.999 && rA.maxX >= 0.999) ||
        (rB && rB.minX <= -0.999 && rB.maxX >= 0.999)
      ) {
        vis = true;
      } else {
        const dRect = this.projectBoxToNdcRect(d.worldBox);
        if (dRect) {
          vis =
            (rA !== undefined && this.intersectNdcRect(rA, dRect) !== null) ||
            (rB !== undefined && this.intersectNdcRect(rB, dRect) !== null);
        }
      }
      d.pivot.visible = vis;
    }
  }

  public adjustHeight(deltaCm: number) {
    const next = Math.max(MIN_HEIGHT_CM, Math.min(MAX_HEIGHT_CM, this.heightCm + deltaCm));
    this.heightTick += 1;
    if (next !== this.heightCm) {
      this.heightCm = next;
      this.targetEyeY = heightCmToEyeY(next);
      this.renderDirty = true;
    }
    this.emitState(true);
  }

  private setHoveredDoor(nextId: string | null) {
    if (this.hoveredDoorId === nextId) return;
    if (this.hoveredDoorId) {
      const prev = this.doorMap.get(this.hoveredDoorId);
      if (prev) prev.outlines.forEach((o) => (o.visible = false));
    }
    this.hoveredDoorId = nextId;
    if (nextId) {
      const next = this.doorMap.get(nextId);
      if (next) next.outlines.forEach((o) => (o.visible = true));
    }
    this.renderDirty = true;
  }

  private setHoveredFurniture(nextId: string | null) {
    if (this.hoveredFurnitureId === nextId) return;
    const prevId = this.hoveredFurnitureId;
    this.hoveredFurnitureId = nextId;
    if (prevId) {
      this.refreshFurnitureOutline(prevId);
    }
    if (nextId) {
      this.refreshFurnitureOutline(nextId);
    }
    this.renderDirty = true;
  }

  private refreshFurnitureOutline(id: string) {
    const entry = this.furnitureEntries.get(id);
    if (!entry) return;
    const isSel = id === this.selectedFurnitureId;
    const isHover = !isSel && id === this.hoveredFurnitureId;
    const mat = isSel ? this.furnitureOutlineMat : this.furnitureHoverOutlineMat;
    for (let i = 0; i < entry.outlines.length; i++) {
      const o = entry.outlines[i];
      o.visible = isSel || isHover;
      if (mat && o.material !== mat) {
        o.material = mat;
      }
    }
  }

  private updateHoveredDoor() {
    // 모바일에서는 항상 화면 중앙 점(0, 0), PC는 포인터 락일 때 중앙 점 / 아닐 때 마우스 좌표
    const useCenter = this.isTouch || this.isPointerLocked;
    this.rayNdc.set(
      useCenter ? 0 : this.pointerNdc.x,
      useCenter ? 0 : this.pointerNdc.y,
    );
    this.raycaster.setFromCamera(this.rayNdc, this.camera);

    let bestDoorId: string | null = null;
    let bestDoorDist = Infinity;
    const doorHits = this.raycaster.intersectObjects(this.interactiveMeshes, false);
    for (let i = 0; i < doorHits.length; i++) {
      const hit = doorHits[i];
      if (hit.distance > 4.0) break;
      if (!this.isObjectVisibleInHierarchy(hit.object)) continue;
      const doorId = hit.object.userData.doorId as string | undefined;
      if (doorId) {
        bestDoorId = doorId;
        bestDoorDist = hit.distance;
        break;
      }
    }

    let bestFurnId: string | null = null;
    let bestFurnDist = Infinity;
    if (this.furnitureMeshes.length > 0) {
      const furnHits = this.raycaster.intersectObjects(this.furnitureMeshes, false);
      for (let i = 0; i < furnHits.length; i++) {
        const hit = furnHits[i];
        if (hit.distance > 6.5) break;
        if (!this.isObjectVisibleInHierarchy(hit.object)) continue;
        const furnId = hit.object.userData.furnitureId as string | undefined;
        if (furnId) {
          bestFurnId = furnId;
          bestFurnDist = hit.distance;
          break;
        }
      }
    }

    // 더 가까운 대상 하나만 은은한 띠(외곽선)로 강조
    if (bestFurnId && bestFurnDist < bestDoorDist) {
      this.setHoveredDoor(null);
      this.setHoveredFurniture(bestFurnId);
    } else if (bestDoorId) {
      this.setHoveredFurniture(null);
      this.setHoveredDoor(bestDoorId);
    } else {
      this.setHoveredDoor(null);
      this.setHoveredFurniture(null);
    }
  }

  public toggleNearbyDoor() {
    if (!this.isTouch && this.hoveredDoorId) {
      const door = this.doorMap.get(this.hoveredDoorId);
      if (door) {
        door.isOpen = !door.isOpen;
        this.cullDirty = true;
        this.renderDirty = true;
        this.emitState(true);
      }
    }
  }

  public setPaused(paused: boolean) {
    if (this.paused === paused) return;
    this.paused = paused;
    if (paused) {
      this.keys.clear();
      this.isMouseDragging = false;
      this.draggingFurnitureId = null;
      this.moveInput.x = 0;
      this.moveInput.y = 0;
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    } else if (!this.disposed) {
      this.lastTime = performance.now();
      this.renderDirty = true;
      this.cullDirty = true;
      this.animate(this.lastTime);
    }
  }

  public exitPointerLock() {
    if (document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock?.();
    }
  }

  /** 현재 카메라 정면 바닥에 배치할 추천 좌표(m) 반환 */
  public getSuggestedPlacement(): { x: number; z: number; rotY: number } {
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    const dist = 1.45;
    const tx = THREE.MathUtils.clamp(this.pos.x - sin * dist, PLAN_BOUNDS.minX + 0.6, PLAN_BOUNDS.maxX - 0.6);
    const tz = THREE.MathUtils.clamp(this.pos.z - cos * dist, PLAN_BOUNDS.minZ + 0.6, PLAN_BOUNDS.maxZ - 0.6);
    const rotY = Math.round(((this.yaw * 180) / Math.PI) / 90) * 90;
    return {
      x: Math.round(tx * 100) / 100,
      z: Math.round(tz * 100) / 100,
      rotY: ((rotY % 360) + 360) % 360,
    };
  }

  private commitFurnitureTransform(id: string, obj: THREE.Object3D) {
    const euler = new THREE.Euler().setFromQuaternion(obj.quaternion, 'YXZ');
    this.onTransformFurnitureCommit?.(id, {
      x: Math.round(obj.position.x * 100) / 100,
      y: Math.max(0, Math.round(obj.position.y * 100) / 100),
      z: Math.round(obj.position.z * 100) / 100,
      rotX: ((Math.round(THREE.MathUtils.radToDeg(euler.x)) % 360) + 360) % 360,
      rotY: ((Math.round(THREE.MathUtils.radToDeg(euler.y)) % 360) + 360) % 360,
      rotZ: ((Math.round(THREE.MathUtils.radToDeg(euler.z)) % 360) + 360) % 360,
      scaleX: Math.round(obj.scale.x * 1000) / 1000,
      scaleY: Math.round(obj.scale.y * 1000) / 1000,
      scaleZ: Math.round(obj.scale.z * 1000) / 1000,
    });
  }

  public tryStartGizmoDrag(clientX: number, clientY: number, pointerId: number): boolean {
    if (!this.furnitureGizmo || !this.selectedFurnitureId) return false;
    const hit = this.furnitureGizmo.tryStartDrag(clientX, clientY, pointerId);
    if (hit) this.renderDirty = true;
    return hit;
  }

  public moveGizmoDrag(clientX: number, clientY: number, pointerId: number): boolean {
    if (!this.furnitureGizmo) return false;
    const handled = this.furnitureGizmo.handlePointerMove(clientX, clientY, pointerId);
    if (handled) this.renderDirty = true;
    return handled;
  }

  public endGizmoDrag(pointerId: number): boolean {
    if (!this.furnitureGizmo) return false;
    const ended = this.furnitureGizmo.endDrag(true, pointerId);
    if (ended) this.renderDirty = true;
    return ended;
  }

  /** 배치된 커스텀 가구 목록 및 선택 상태를 3D 씬에 동기화 */
  public syncFurniture(
    templates: FurnitureTemplate[],
    placed: PlacedFurniture[],
    selectedId: string | null,
  ) {
    this.selectedFurnitureId = selectedId;
    if (!this.unitBoxGeom || !this.unitEdgesGeom || !this.furnitureOutlineMat) return;

    const tplMap = new Map<string, FurnitureTemplate>();
    for (const t of templates) tplMap.set(t.id, t);

    const aliveIds = new Set(placed.map((p) => p.id));

    // 삭제된 배치 가구 정리
    this.furnitureEntries.forEach((entry, id) => {
      if (!aliveIds.has(id) || !tplMap.has(placed.find((p) => p.id === id)?.templateId ?? '')) {
        if (this.furnitureGizmo?.attachedObject === entry.group) {
          this.furnitureGizmo.attach(null);
        }
        this.furnitureRoot.remove(entry.group);
        entry.materials.forEach((m) => m.dispose());
        this.furnitureEntries.delete(id);
      }
    });

    const nextMeshes: THREE.Mesh[] = [];
    let selectedGroup: THREE.Group | null = null;
    for (const item of placed) {
      const tpl = tplMap.get(item.templateId);
      if (!tpl || tpl.blocks.length === 0) continue;

      const sig = JSON.stringify(tpl.blocks);
      let entry = this.furnitureEntries.get(item.id);
      if (entry && entry.templateSignature !== sig) {
        if (this.furnitureGizmo?.attachedObject === entry.group) {
          this.furnitureGizmo.attach(null);
        }
        this.furnitureRoot.remove(entry.group);
        entry.materials.forEach((m) => m.dispose());
        this.furnitureEntries.delete(item.id);
        entry = undefined;
      }

      if (!entry) {
        const group = new THREE.Group();
        const meshes: THREE.Mesh[] = [];
        const materials: THREE.Material[] = [];
        const outlines: THREE.LineSegments[] = [];

        for (const blk of tpl.blocks) {
          const mat = new THREE.MeshLambertMaterial({ color: blk.color });
          const mesh = new THREE.Mesh(this.unitBoxGeom, mat);
          mesh.position.set(blk.x / 100, blk.y / 100, blk.z / 100);
          mesh.scale.set(blk.w / 100, blk.h / 100, blk.d / 100);
          mesh.rotation.set(
            THREE.MathUtils.degToRad(blk.rotX ?? 0),
            THREE.MathUtils.degToRad(blk.rotY ?? 0),
            THREE.MathUtils.degToRad(blk.rotZ ?? 0),
            'YXZ',
          );
          mesh.userData.furnitureId = item.id;
          const outline = new THREE.LineSegments(this.unitEdgesGeom, this.furnitureOutlineMat);
          outline.scale.set(1.015, 1.015, 1.015);
          outline.visible = item.id === selectedId;
          mesh.add(outline);
          group.add(mesh);
          meshes.push(mesh);
          materials.push(mat);
          outlines.push(outline);
        }

        this.furnitureRoot.add(group);
        entry = { group, templateSignature: sig, meshes, materials, outlines };
        this.furnitureEntries.set(item.id, entry);
      }

      entry.group.position.set(item.x, item.y, item.z);
      entry.group.rotation.set(
        THREE.MathUtils.degToRad(item.rotX ?? 0),
        THREE.MathUtils.degToRad(item.rotY),
        THREE.MathUtils.degToRad(item.rotZ ?? 0),
        'YXZ',
      );
      entry.group.scale.set(item.scaleX, item.scaleY, item.scaleZ);
      const isSel = item.id === selectedId;
      if (isSel) selectedGroup = entry.group;
      const isHover = !isSel && item.id === this.hoveredFurnitureId;
      const outlineMat = isSel ? this.furnitureOutlineMat : this.furnitureHoverOutlineMat;
      for (let i = 0; i < entry.outlines.length; i++) {
        entry.outlines[i].visible = isSel || isHover;
        if (outlineMat && entry.outlines[i].material !== outlineMat) {
          entry.outlines[i].material = outlineMat;
        }
      }
      for (let i = 0; i < entry.meshes.length; i++) {
        nextMeshes.push(entry.meshes[i]);
      }
    }

    this.furnitureMeshes = nextMeshes;
    this.furnitureGizmo?.attach(selectedGroup);
    this.furnitureGizmo?.update();
    this.renderDirty = true;
  }

  public resetToEntrance() {
    this.pos.set(SPAWN_POINT.x, this.targetEyeY, SPAWN_POINT.z);
    this.yaw = SPAWN_POINT.yaw;
    this.pitch = 0;
    this.cullDirty = true;
    this.renderDirty = true;
    this.updateCameraTransform();
    this.emitState(true);
  }

  public setMobileMove(x: number, y: number) {
    this.moveInput.x = x;
    this.moveInput.y = y;
  }

  public rotateLook(deltaX: number, deltaY: number, sensitivity = 0.0042) {
    if (deltaX === 0 && deltaY === 0) return;
    // 느리게 움직일 때는 기본 감도(1.0x), 빠르게 돌릴수록 부드럽게 가속 (최대 2.4x)
    const speed = Math.hypot(deltaX, deltaY);
    const excess = Math.max(0, speed - 6);
    const accel = 1 + Math.min(1.4, excess * 0.045);
    const effectiveSensitivity = sensitivity * accel;
    this.yaw -= deltaX * effectiveSensitivity;
    this.pitch = THREE.MathUtils.clamp(
      this.pitch - deltaY * effectiveSensitivity,
      -1.25,
      1.25,
    );
    this.renderDirty = true;
    this.updateCameraTransform();
  }

  private findNearestDoor(maxDist: number): DoorRuntime | null {
    let best: DoorRuntime | null = null;
    let bestDist = maxDist;
    for (let i = 0; i < this.doors.length; i++) {
      const d = this.doors[i];
      const dist = Math.hypot(d.center.x - this.pos.x, d.center.z - this.pos.z);
      if (dist < bestDist) {
        bestDist = dist;
        best = d;
      }
    }
    return best;
  }

  private getCurrentRoom(): RoomDef | null {
    for (let i = 0; i < ROOMS.length; i++) {
      const r = ROOMS[i];
      if (this.pos.x >= r.x1 && this.pos.x <= r.x2 && this.pos.z >= r.z1 && this.pos.z <= r.z2) {
        return r;
      }
    }
    return null;
  }

  private getClosestRoom(): RoomDef | null {
    let best: RoomDef | null = null;
    let bestSq = Infinity;
    for (let i = 0; i < ROOMS.length; i++) {
      const r = ROOMS[i];
      const cx = (r.x1 + r.x2) / 2;
      const cz = (r.z1 + r.z2) / 2;
      const dSq = (cx - this.pos.x) ** 2 + (cz - this.pos.z) ** 2;
      if (dSq < bestSq) {
        bestSq = dSq;
        best = r;
      }
    }
    return best;
  }

  private updateCameraTransform() {
    this.camera.position.copy(this.pos);
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch;
    if (this.furnitureGizmo && this.selectedFurnitureId) {
      this.furnitureGizmo.update();
    }
  }

  private canMoveTo(nx: number, nz: number): boolean {
    const r = 0.24;
    const rSq = r * r;
    for (let i = 0; i < this.colliders.length; i++) {
      const box = this.colliders[i];
      if (box.dynamicId) {
        const door = this.doorMap.get(box.dynamicId);
        if (door && door.progress > 0.45) continue;
      }
      const cx = nx < box.minX ? box.minX : nx > box.maxX ? box.maxX : nx;
      const cz = nz < box.minZ ? box.minZ : nz > box.maxZ ? box.maxZ : nz;
      const dx = nx - cx;
      const dz = nz - cz;
      if (dx * dx + dz * dz < rSq) {
        return false;
      }
    }
    return true;
  }

  private animate = (now: number) => {
    if (this.disposed || this.paused) return;
    this.rafId = requestAnimationFrame(this.animate);

    const dt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;

    let needsRender = this.renderDirty;

    // 문 애니메이션 (움직일 때만 포탈 컬링 및 렌더링 갱신)
    let doorMoving = false;
    for (let i = 0; i < this.doors.length; i++) {
      const d = this.doors[i];
      const target = d.isOpen ? 1 : 0;
      if (Math.abs(d.progress - target) > 0.002) {
        d.progress = THREE.MathUtils.lerp(d.progress, target, Math.min(1, dt * 6.5));
        if (Math.abs(d.progress - target) <= 0.002) d.progress = target;
        this.applyDoorTransform(d);
        doorMoving = true;
      }
    }
    if (doorMoving) {
      this.cullDirty = true;
      needsRender = true;
    }

    // 시점 높이 부드러운 보간
    if (Math.abs(this.pos.y - this.targetEyeY) > 0.002) {
      this.pos.y = THREE.MathUtils.lerp(this.pos.y, this.targetEyeY, Math.min(1, dt * 10));
      if (Math.abs(this.pos.y - this.targetEyeY) <= 0.002) this.pos.y = this.targetEyeY;
      this.updateCameraTransform();
      needsRender = true;
    }

    // 이동 처리 (PC: WASD 전용 / 모바일: 왼쪽 가상 조이스틱)
    let forward = this.moveInput.y;
    let right = this.moveInput.x;
    if (this.keys.has('KeyW')) forward += 1;
    if (this.keys.has('KeyS')) forward -= 1;
    if (this.keys.has('KeyD')) right += 1;
    if (this.keys.has('KeyA')) right -= 1;

    const len = Math.hypot(forward, right);
    if (len > 0.01) {
      const speed = 2.35;
      const inv = len > 1 ? 1 / len : 1;
      const fn = forward * inv;
      const rn = right * inv;

      const sin = Math.sin(this.yaw);
      const cos = Math.cos(this.yaw);
      const vx = (-sin * fn + cos * rn) * speed * dt;
      const vz = (-cos * fn - sin * rn) * speed * dt;

      let moved = false;
      if (this.canMoveTo(this.pos.x + vx, this.pos.z)) {
        this.pos.x += vx;
        moved = true;
      }
      if (this.canMoveTo(this.pos.x, this.pos.z + vz)) {
        this.pos.z += vz;
        moved = true;
      }
      if (moved) {
        this.updateCameraTransform();
        needsRender = true;
      }
    }

    // 정지 상태(변경 사항 없음)에서는 컬링/렌더링을 건너뛰어 GPU·발열 최소화!
    if (!needsRender && !this.cullDirty) {
      return;
    }

    this.renderDirty = false;
    this.updateVisibilityCulling(false);
    this.updateHoveredDoor();

    if (now - this.lastUiEmit > 90) {
      this.emitState(false);
      this.lastUiEmit = now;
    }

    this.renderer.render(this.scene, this.camera);
  };

  private emitState(force: boolean) {
    const room = this.getCurrentRoom();
    const nearDoor = this.findNearestDoor(2.1);
    const next: PlayerState = {
      x: this.pos.x,
      z: this.pos.z,
      yaw: this.yaw,
      heightCm: this.heightCm,
      eyeHeightCm: this.heightCm - 10,
      heightTick: this.heightTick,
      roomName: room ? room.name : '집 내부',
      roomNumber: room?.numberLabel,
      nearbyDoorLabel: nearDoor ? `${nearDoor.def.label} ${nearDoor.isOpen ? '닫기' : '열기'}` : null,
      pointerLocked: this.isPointerLocked,
    };

    const prev = this.lastEmittedState;
    if (
      !force &&
      prev &&
      Math.abs(prev.x - next.x) < 0.01 &&
      Math.abs(prev.z - next.z) < 0.01 &&
      Math.abs(prev.yaw - next.yaw) < 0.01 &&
      prev.heightCm === next.heightCm &&
      prev.heightTick === next.heightTick &&
      prev.roomName === next.roomName &&
      prev.roomNumber === next.roomNumber &&
      prev.nearbyDoorLabel === next.nearbyDoorLabel &&
      prev.pointerLocked === next.pointerLocked
    ) {
      return;
    }
    this.lastEmittedState = next;
    this.onStateChange(next);
  }

  private onKeyDown = (e: KeyboardEvent) => {
    if (this.paused) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    if (e.key === '+' || e.key === '=' || e.code === 'NumpadAdd') {
      e.preventDefault();
      this.onOpenFurnitureMenu?.();
      return;
    }

    this.keys.add(e.code);
    if (e.code === 'ArrowUp') {
      e.preventDefault();
      this.adjustHeight(HEIGHT_STEP_CM);
    } else if (e.code === 'ArrowDown') {
      e.preventDefault();
      this.adjustHeight(-HEIGHT_STEP_CM);
    } else if (e.code === 'KeyE') {
      this.toggleNearbyDoor();
    } else if (e.code === 'KeyR') {
      this.resetToEntrance();
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private hitFurnitureAt(clientX: number, clientY: number, useCenter: boolean): { id: string; distance: number } | null {
    if (this.furnitureMeshes.length === 0) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.rayNdc.set(
      useCenter ? 0 : ((clientX - rect.left) / rect.width) * 2 - 1,
      useCenter ? 0 : -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.rayNdc, this.camera);
    const hits = this.raycaster.intersectObjects(this.furnitureMeshes, false);
    if (hits.length > 0 && hits[0].distance < 8.5) {
      const id = hits[0].object.userData.furnitureId as string | undefined;
      if (id) return { id, distance: hits[0].distance };
    }
    return null;
  }

  private onMouseDown = (e: MouseEvent) => {
    if (this.paused || e.button !== 0) return;

    // 0) 선택된 가구의 3종 통합 기즈모 핸들 우선 검사
    if (!this.isPointerLocked && this.furnitureGizmo?.tryStartDrag(e.clientX, e.clientY, -1)) {
      this.renderDirty = true;
      return;
    }

    // 1) 배치된 가구 클릭 검사 (선택 및 바닥 드래그 이동 시작)
    const furnHit = this.hitFurnitureAt(e.clientX, e.clientY, this.isPointerLocked);
    if (furnHit && !this.isPointerLocked) {
      if (furnHit.id === this.selectedFurnitureId) {
        // 이미 선택된 가구를 누르면 바닥 평면 드래그 이동 시작
        const entry = this.furnitureEntries.get(furnHit.id);
        if (entry) {
          const rect = this.renderer.domElement.getBoundingClientRect();
          this.rayNdc.set(
            ((e.clientX - rect.left) / rect.width) * 2 - 1,
            -((e.clientY - rect.top) / rect.height) * 2 + 1,
          );
          this.raycaster.setFromCamera(this.rayNdc, this.camera);
          if (this.raycaster.ray.intersectPlane(this.dragPlane, this.dragHitPoint)) {
            this.draggingFurnitureId = furnHit.id;
            this.dragMoved = false;
            this.dragOffset.set(
              entry.group.position.x - this.dragHitPoint.x,
              0,
              entry.group.position.z - this.dragHitPoint.z,
            );
            return;
          }
        }
      }
      this.onSelectFurniture?.(furnHit.id);
      return;
    }

    // 2) 문 클릭 검사
    const hit = this.tryClickDoor(e.clientX, e.clientY);
    if (hit && !this.isPointerLocked) {
      return;
    }

    // 포인터 락 상태에서 가구를 클릭하면 선택 해제 후 UI 사용 가능하게 전환
    if (furnHit && this.isPointerLocked) {
      this.exitPointerLock();
      this.onSelectFurniture?.(furnHit.id);
      return;
    }

    this.isMouseDragging = true;
    this.lastDragPos = { x: e.clientX, y: e.clientY };

    if (!this.isPointerLocked && document.pointerLockElement !== this.renderer.domElement) {
      try {
        const el = this.renderer.domElement as HTMLCanvasElement & {
          requestPointerLock?: (options?: { unadjustedMovement?: boolean }) => Promise<void> | void;
        };
        const res = el.requestPointerLock?.({ unadjustedMovement: true });
        if (res && typeof (res as Promise<void>).catch === 'function') {
          (res as Promise<void>).catch(() => {
            el.requestPointerLock?.();
          });
        }
      } catch {
        // 드래그 폴백
      }
    }
  };

  private onMouseUp = () => {
    if (this.furnitureGizmo?.endDrag(true, -1)) {
      this.renderDirty = true;
      return;
    }
    if (this.draggingFurnitureId) {
      const id = this.draggingFurnitureId;
      const entry = this.furnitureEntries.get(id);
      this.draggingFurnitureId = null;
      if (this.dragMoved && entry) {
        this.commitFurnitureTransform(id, entry.group);
      }
      this.dragMoved = false;
    }
    this.isMouseDragging = false;
  };

  private onMouseMove = (e: MouseEvent) => {
    if (this.paused) return;

    if (this.furnitureGizmo?.isDragging) {
      this.furnitureGizmo.handlePointerMove(e.clientX, e.clientY, -1);
      this.renderDirty = true;
      return;
    }

    if (this.draggingFurnitureId) {
      const entry = this.furnitureEntries.get(this.draggingFurnitureId);
      if (entry) {
        const rect = this.renderer.domElement.getBoundingClientRect();
        this.rayNdc.set(
          ((e.clientX - rect.left) / rect.width) * 2 - 1,
          -((e.clientY - rect.top) / rect.height) * 2 + 1,
        );
        this.raycaster.setFromCamera(this.rayNdc, this.camera);
        if (this.raycaster.ray.intersectPlane(this.dragPlane, this.dragHitPoint)) {
          const nx = THREE.MathUtils.clamp(
            this.dragHitPoint.x + this.dragOffset.x,
            PLAN_BOUNDS.minX + 0.35,
            PLAN_BOUNDS.maxX - 0.35,
          );
          const nz = THREE.MathUtils.clamp(
            this.dragHitPoint.z + this.dragOffset.z,
            PLAN_BOUNDS.minZ + 0.35,
            PLAN_BOUNDS.maxZ - 0.35,
          );
          entry.group.position.x = nx;
          entry.group.position.z = nz;
          this.dragMoved = true;
          this.renderDirty = true;
        }
      }
      return;
    }

    if (this.isPointerLocked) {
      // 브라우저 포인터락 간헐적 튐(spike) 방지 클램프
      const mx = Math.max(-80, Math.min(80, e.movementX));
      const my = Math.max(-80, Math.min(80, e.movementY));
      this.rotateLook(mx, my, LOOK_SENSITIVITY_POINTER_LOCK);
    } else {
      const rect = this.renderer.domElement.getBoundingClientRect();
      this.pointerNdc.set(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1,
      );
      if (this.isMouseDragging) {
        const dx = Math.max(-80, Math.min(80, e.clientX - this.lastDragPos.x));
        const dy = Math.max(-80, Math.min(80, e.clientY - this.lastDragPos.y));
        this.lastDragPos = { x: e.clientX, y: e.clientY };
        this.rotateLook(dx, dy, LOOK_SENSITIVITY_DRAG);
      } else {
        if (this.furnitureGizmo?.handlePointerHover(e.clientX, e.clientY)) {
          this.renderDirty = true;
        }
        this.updateHoveredDoor();
      }
    }
  };

  private isObjectVisibleInHierarchy(obj: THREE.Object3D): boolean {
    let cur: THREE.Object3D | null = obj;
    while (cur) {
      if (!cur.visible) return false;
      cur = cur.parent;
    }
    return true;
  }

  /** 모바일 탭 처리: 중앙 점이 가리켜 띠로 빛나는 문/가구가 있으면 화면 아무 곳이나 탭해도 즉시 상호작용 */
  public tryTapAt(_clientX: number, _clientY: number): boolean {
    if (this.hoveredFurnitureId) {
      this.onSelectFurniture?.(this.hoveredFurnitureId);
      this.setHoveredFurniture(null);
      return true;
    }
    if (this.hoveredDoorId) {
      const door = this.doorMap.get(this.hoveredDoorId);
      if (door) {
        door.isOpen = !door.isOpen;
        this.cullDirty = true;
        this.renderDirty = true;
        this.emitState(true);
        return true;
      }
    }
    return false;
  }

  /** 모바일 직접 터치용: 화면 좌표 (clientX, clientY)의 보이는 문을 바로 여닫음 */
  public tryToggleDoorAt(clientX: number, clientY: number): boolean {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.rayNdc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.rayNdc, this.camera);
    const hits = this.raycaster.intersectObjects(this.interactiveMeshes, false);
    for (let i = 0; i < hits.length; i++) {
      const hit = hits[i];
      if (hit.distance > 4.5) break;
      if (!this.isObjectVisibleInHierarchy(hit.object)) continue;
      const doorId = hit.object.userData.doorId as string | undefined;
      if (doorId) {
        const door = this.doorMap.get(doorId);
        if (door) {
          door.isOpen = !door.isOpen;
          this.cullDirty = true;
          this.renderDirty = true;
          this.emitState(true);
          return true;
        }
      }
    }
    return false;
  }

  private tryClickDoor(clientX: number, clientY: number): boolean {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.rayNdc.set(
      this.isPointerLocked ? 0 : ((clientX - rect.left) / rect.width) * 2 - 1,
      this.isPointerLocked ? 0 : -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.rayNdc, this.camera);
    const hits = this.raycaster.intersectObjects(this.interactiveMeshes, false);
    for (let i = 0; i < hits.length; i++) {
      const hit = hits[i];
      if (hit.distance > 3.6) break;
      if (!this.isObjectVisibleInHierarchy(hit.object)) continue;
      const doorId = hit.object.userData.doorId as string | undefined;
      if (doorId) {
        const door = this.doorMap.get(doorId);
        if (door) {
          door.isOpen = !door.isOpen;
          this.cullDirty = true;
          this.renderDirty = true;
          this.emitState(true);
          return true;
        }
      }
    }
    return false;
  }

  private onPointerLockChange = () => {
    this.isPointerLocked = document.pointerLockElement === this.renderer.domElement;
    this.emitState(true);
  };

  private onResize = () => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.cullDirty = true;
    this.renderDirty = true;
  };

  private bindEvents() {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('resize', this.onResize);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('mousemove', this.onMouseMove);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    this.renderer.domElement.addEventListener('mousedown', this.onMouseDown);
  }

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    this.renderer.domElement.removeEventListener('mousedown', this.onMouseDown);
    this.builtinsCleanup?.();
    this.furnitureGizmo?.dispose();
    this.furnitureEntries.forEach((entry) => {
      entry.materials.forEach((m) => m.dispose());
    });
    this.furnitureEntries.clear();
    this.sharedGeometries.forEach((g) => g.dispose());
    this.sharedMaterials.forEach((m) => m.dispose());
    this.textures.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
