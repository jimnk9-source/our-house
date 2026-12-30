import * as THREE from 'three';

export type GizmoHandleId =
  | 'moveX'
  | 'moveY'
  | 'moveZ'
  | 'rotX'
  | 'rotY'
  | 'rotZ'
  | 'scaleX'
  | 'scaleY'
  | 'scaleZ'
  | 'scaleXYZ';

export type GizmoChangeMode = 'move' | 'rotate' | 'scale';

export interface CombinedGizmoCallbacks {
  onDragStart?: (handle: GizmoHandleId, mode: GizmoChangeMode) => void;
  onDrag?: (target: THREE.Object3D, handle: GizmoHandleId, mode: GizmoChangeMode) => void;
  onDragEnd?: (target: THREE.Object3D, handle: GizmoHandleId, mode: GizmoChangeMode) => void;
}

interface HandleMeta {
  id: GizmoHandleId;
  mode: GizmoChangeMode;
  visuals: THREE.Mesh[];
  baseColor: number;
  axisVec: THREE.Vector3;
}

const COLOR_X = 0xef4444; // red
const COLOR_Y = 0x22c55e; // green
const COLOR_Z = 0x3b82f6; // blue
const COLOR_ALL = 0xf8fafc; // white
const COLOR_ACTIVE = 0xfacc15; // highlight yellow

/**
 * 이동(화살표) + 회전(원형 링) + 크기(큐브 + 중앙 흰 큐브) 3종 기즈모를
 * 동시에 표시하고 직접 드래그로 조작할 수 있는 경량 3D 기즈모.
 * PC 마우스와 모바일 터치 모두 동작하며, 정지 시에는 렌더 비용이 없습니다.
 */
export class CombinedGizmo {
  public readonly root = new THREE.Group();
  private target: THREE.Object3D | null = null;
  private camera: THREE.Camera;
  private domElement: HTMLElement;
  private callbacks: CombinedGizmoCallbacks;

  private pickers: THREE.Mesh[] = [];
  private handles = new Map<GizmoHandleId, HandleMeta>();
  private disposableGeoms: THREE.BufferGeometry[] = [];
  private disposableMats: THREE.Material[] = [];

  private hoveredId: GizmoHandleId | null = null;
  private activeId: GizmoHandleId | null = null;
  private activePointerId: number | null = null;

  // Constraints
  public minPosY = 0;
  public minScale = 0.02;
  public maxScale = 4.0;
  public clampBoundsXZ: { minX: number; maxX: number; minZ: number; maxZ: number } | null = null;
  /** Y 스케일 조절 시 하단을 고정할지 여부 */
  public anchorBottomOnScaleY = false;
  /** 화면 공간 대비 기즈모 크기 계수 */
  public gizmoSize = 0.22;

  // Drag scratch math
  private raycaster = new THREE.Raycaster();
  private pointerNdc = new THREE.Vector2();
  private dragPlane = new THREE.Plane();
  private dragStartHit = new THREE.Vector3();
  private dragCurHit = new THREE.Vector3();
  private dragStartPos = new THREE.Vector3();
  private dragStartQuat = new THREE.Quaternion();
  private dragStartScale = new THREE.Vector3();
  private dragAxisWorld = new THREE.Vector3();
  private dragStartDir = new THREE.Vector3();
  private dragCurDir = new THREE.Vector3();
  private dragStartBottomY = 0;
  private dragStartDist = 1;
  private tempVecA = new THREE.Vector3();
  private tempVecB = new THREE.Vector3();
  private tempQuat = new THREE.Quaternion();
  private tempMat = new THREE.Matrix4();

  constructor(
    camera: THREE.Camera,
    domElement: HTMLElement,
    callbacks: CombinedGizmoCallbacks = {},
  ) {
    this.camera = camera;
    this.domElement = domElement;
    this.callbacks = callbacks;
    this.root.name = 'combined_gizmo';
    this.root.visible = false;
    this.root.renderOrder = 999;
    this.buildGizmo();
  }

  public get isDragging(): boolean {
    return this.activeId !== null;
  }

  public get attachedObject(): THREE.Object3D | null {
    return this.target;
  }

  public attach(obj: THREE.Object3D | null) {
    if (this.target === obj) return;
    if (this.activeId) {
      this.endDrag(false);
    }
    this.target = obj;
    this.root.visible = obj !== null;
    if (obj) {
      this.update();
    }
  }

  /** 카메라 거리와 타겟 위치에 맞춰 기즈모 위치·크기 동기화 */
  public update() {
    if (!this.target) {
      this.root.visible = false;
      return;
    }
    this.root.visible = true;
    this.target.updateMatrixWorld();
    const worldPos = this.tempVecA;
    this.target.getWorldPosition(worldPos);
    this.root.position.copy(worldPos);

    // 기즈모는 타겟 회전 따라 local 축을 보여주도록 회전 동기화 (X/Y/Z 스케일·이동이 직관적!)
    this.target.getWorldQuaternion(this.tempQuat);
    this.root.quaternion.copy(this.tempQuat);

    // 화면상 일정한 크기로 보이게 스케일 조정 (모바일에서도 누르기 편한 크기 유지)
    this.camera.updateMatrixWorld();
    const camPos = this.tempVecB;
    this.camera.getWorldPosition(camPos);
    const dist = Math.max(0.45, camPos.distanceTo(worldPos));
    const fovFactor =
      this.camera instanceof THREE.PerspectiveCamera
        ? Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5)) * 2
        : 1;
    const s = Math.max(0.28, Math.min(2.2, dist * fovFactor * this.gizmoSize));
    this.root.scale.setScalar(s);
    this.root.updateMatrixWorld();
  }

  private trackGeom<T extends THREE.BufferGeometry>(g: T): T {
    this.disposableGeoms.push(g);
    return g;
  }

  private makeVisMat(color: number): THREE.MeshBasicMaterial {
    const m = new THREE.MeshBasicMaterial({
      color,
      depthTest: false,
      depthWrite: false,
      transparent: true,
      opacity: 0.96,
    });
    this.disposableMats.push(m);
    return m;
  }

  private makePickerMat(): THREE.MeshBasicMaterial {
    const m = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      visible: false,
      depthTest: false,
      depthWrite: false,
    });
    this.disposableMats.push(m);
    return m;
  }

  private registerHandle(
    id: GizmoHandleId,
    mode: GizmoChangeMode,
    baseColor: number,
    axisVec: THREE.Vector3,
    visuals: THREE.Mesh[],
    picker: THREE.Mesh,
  ) {
    picker.userData.gizmoHandleId = id;
    picker.renderOrder = 999;
    this.pickers.push(picker);
    this.root.add(picker);
    for (const v of visuals) {
      v.renderOrder = 1000;
      this.root.add(v);
    }
    this.handles.set(id, { id, mode, visuals, baseColor, axisVec });
  }

  private buildGizmo() {
    const pickerMat = this.makePickerMat();

    // 공유 지오메트리
    const shaftGeom = this.trackGeom(new THREE.CylinderGeometry(0.018, 0.018, 0.80, 10));
    const coneGeom = this.trackGeom(new THREE.ConeGeometry(0.068, 0.19, 14));
    const thinLinkGeom = this.trackGeom(new THREE.CylinderGeometry(0.011, 0.011, 0.30, 8));
    const ringGeom = this.trackGeom(new THREE.TorusGeometry(0.56, 0.016, 10, 48));
    const ringArrowGeom = this.trackGeom(new THREE.ConeGeometry(0.042, 0.10, 10));
    const cubeGeom = this.trackGeom(new THREE.BoxGeometry(0.115, 0.115, 0.115));
    const centerCubeGeom = this.trackGeom(new THREE.BoxGeometry(0.125, 0.125, 0.125));

    // 넓은 터치/클릭 히트박스 지오메트리
    const axisPickerGeom = this.trackGeom(new THREE.CylinderGeometry(0.085, 0.085, 0.82, 8));
    const ringPickerGeom = this.trackGeom(new THREE.TorusGeometry(0.56, 0.068, 8, 28));
    const cubePickerGeom = this.trackGeom(new THREE.SphereGeometry(0.145, 10, 8));
    const centerPickerGeom = this.trackGeom(new THREE.SphereGeometry(0.16, 10, 8));

    const axes: {
      name: 'X' | 'Y' | 'Z';
      color: number;
      vec: THREE.Vector3;
      rot: THREE.Euler;
      ringRot: THREE.Euler;
      ringTip1: [number, number, number, THREE.Euler];
      ringTip2: [number, number, number, THREE.Euler];
    }[] = [
      {
        name: 'X',
        color: COLOR_X,
        vec: new THREE.Vector3(1, 0, 0),
        rot: new THREE.Euler(0, 0, -Math.PI / 2),
        ringRot: new THREE.Euler(0, Math.PI / 2, 0),
        ringTip1: [0, 0.56, 0.04, new THREE.Euler(Math.PI / 2, 0, 0)],
        ringTip2: [0, 0.56, -0.04, new THREE.Euler(-Math.PI / 2, 0, 0)],
      },
      {
        name: 'Y',
        color: COLOR_Y,
        vec: new THREE.Vector3(0, 1, 0),
        rot: new THREE.Euler(0, 0, 0),
        ringRot: new THREE.Euler(Math.PI / 2, 0, 0),
        ringTip1: [0.04, 0, 0.56, new THREE.Euler(0, 0, -Math.PI / 2)],
        ringTip2: [-0.04, 0, 0.56, new THREE.Euler(0, 0, Math.PI / 2)],
      },
      {
        name: 'Z',
        color: COLOR_Z,
        vec: new THREE.Vector3(0, 0, 1),
        rot: new THREE.Euler(Math.PI / 2, 0, 0),
        ringRot: new THREE.Euler(0, 0, 0),
        ringTip1: [0.56, 0.04, 0, new THREE.Euler(0, 0, 0)],
        ringTip2: [0.56, -0.04, 0, new THREE.Euler(Math.PI, 0, 0)],
      },
    ];

    for (const a of axes) {
      // 1) 이동 화살표 (0 -> 0.96)
      const moveMat = this.makeVisMat(a.color);
      const shaft = new THREE.Mesh(shaftGeom, moveMat);
      shaft.position.copy(a.vec).multiplyScalar(0.46);
      shaft.rotation.copy(a.rot);
      const cone = new THREE.Mesh(coneGeom, moveMat);
      cone.position.copy(a.vec).multiplyScalar(0.92);
      cone.rotation.copy(a.rot);
      const movePicker = new THREE.Mesh(axisPickerGeom, pickerMat);
      movePicker.position.copy(a.vec).multiplyScalar(0.62);
      movePicker.rotation.copy(a.rot);
      this.registerHandle(`move${a.name}` as GizmoHandleId, 'move', a.color, a.vec, [shaft, cone], movePicker);

      // 2) 회전 원형 링 (반지름 0.56 + 양방향 화살촉)
      const rotMat = this.makeVisMat(a.color);
      const ring = new THREE.Mesh(ringGeom, rotMat);
      ring.rotation.copy(a.ringRot);
      const tip1 = new THREE.Mesh(ringArrowGeom, rotMat);
      tip1.position.set(a.ringTip1[0], a.ringTip1[1], a.ringTip1[2]);
      tip1.rotation.copy(a.ringTip1[3]);
      const tip2 = new THREE.Mesh(ringArrowGeom, rotMat);
      tip2.position.set(a.ringTip2[0], a.ringTip2[1], a.ringTip2[2]);
      tip2.rotation.copy(a.ringTip2[3]);
      const rotPicker = new THREE.Mesh(ringPickerGeom, pickerMat);
      rotPicker.rotation.copy(a.ringRot);
      this.registerHandle(`rot${a.name}` as GizmoHandleId, 'rotate', a.color, a.vec, [ring, tip1, tip2], rotPicker);

      // 3) 크기 큐브 (화살표 끝 바깥쪽 1.24 지점에 배치해 절대 겹치지 않게!)
      const scaleMat = this.makeVisMat(a.color);
      const link = new THREE.Mesh(thinLinkGeom, scaleMat);
      link.position.copy(a.vec).multiplyScalar(1.09);
      link.rotation.copy(a.rot);
      const cube = new THREE.Mesh(cubeGeom, scaleMat);
      cube.position.copy(a.vec).multiplyScalar(1.26);
      const scalePicker = new THREE.Mesh(cubePickerGeom, pickerMat);
      scalePicker.position.copy(a.vec).multiplyScalar(1.26);
      this.registerHandle(`scale${a.name}` as GizmoHandleId, 'scale', a.color, a.vec, [link, cube], scalePicker);
    }

    // 4) 중앙 흰 큐브 (전체 균일 크기 조절)
    const centerMat = this.makeVisMat(COLOR_ALL);
    const centerCube = new THREE.Mesh(centerCubeGeom, centerMat);
    const centerPicker = new THREE.Mesh(centerPickerGeom, pickerMat);
    this.registerHandle(
      'scaleXYZ',
      'scale',
      COLOR_ALL,
      new THREE.Vector3(1, 1, 1),
      [centerCube],
      centerPicker,
    );
  }

  private setPointerNdc(clientX: number, clientY: number) {
    const rect = this.domElement.getBoundingClientRect();
    this.pointerNdc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
  }

  private pickHandle(clientX: number, clientY: number): GizmoHandleId | null {
    if (!this.target || !this.root.visible) return null;
    this.setPointerNdc(clientX, clientY);
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const hits = this.raycaster.intersectObjects(this.pickers, false);
    if (hits.length === 0) return null;
    return (hits[0].object.userData.gizmoHandleId as GizmoHandleId) ?? null;
  }

  private refreshColors() {
    this.handles.forEach((meta) => {
      const isActive = meta.id === this.activeId;
      const isHover = meta.id === this.hoveredId;
      const col = isActive || isHover ? COLOR_ACTIVE : meta.baseColor;
      for (const m of meta.visuals) {
        (m.material as THREE.MeshBasicMaterial).color.setHex(col);
      }
    });
  }

  /** 마우스 호버 시 하이라이트 갱신 (변화 있으면 true 반환) */
  public handlePointerHover(clientX: number, clientY: number): boolean {
    if (this.activeId) return false;
    const hit = this.pickHandle(clientX, clientY);
    if (hit !== this.hoveredId) {
      this.hoveredId = hit;
      this.refreshColors();
      return true;
    }
    return false;
  }

  /** 포인터 다운 시 기즈모 핸들을 잡았으면 true 반환 (카메라/선택 로직 차단) */
  public tryStartDrag(clientX: number, clientY: number, pointerId: number): boolean {
    if (!this.target) return false;
    const hitId = this.pickHandle(clientX, clientY);
    if (!hitId) return false;

    const meta = this.handles.get(hitId);
    if (!meta) return false;

    this.activeId = hitId;
    this.activePointerId = pointerId;
    this.refreshColors();

    this.target.updateMatrixWorld();
    this.dragStartPos.copy(this.target.position);
    this.dragStartQuat.copy(this.target.quaternion);
    this.dragStartScale.copy(this.target.scale);
    this.dragStartBottomY = this.target.position.y - this.target.scale.y * 0.5;

    this.dragAxisWorld.copy(meta.axisVec).applyQuaternion(this.dragStartQuat).normalize();

    this.setPointerNdc(clientX, clientY);
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);

    const worldPos = this.tempVecA;
    this.target.getWorldPosition(worldPos);
    const camDir = this.tempVecB;
    this.camera.getWorldDirection(camDir);

    if (meta.mode === 'rotate') {
      // 회전축에 수직인 평면
      this.dragPlane.setFromNormalAndCoplanarPoint(this.dragAxisWorld, worldPos);
    } else if (hitId === 'scaleXYZ') {
      // 카메라를 마주보는 평면
      this.dragPlane.setFromNormalAndCoplanarPoint(camDir.clone().negate(), worldPos);
    } else {
      // 이동/축 스케일: 회전축을 포함하면서 카메라에 가장 정면인 평면
      const side = this.tempVecB.crossVectors(this.dragAxisWorld, camDir);
      if (side.lengthSq() < 1e-4) {
        this.dragPlane.setFromNormalAndCoplanarPoint(camDir.clone().negate(), worldPos);
      } else {
        const normal = side.cross(this.dragAxisWorld).normalize();
        this.dragPlane.setFromNormalAndCoplanarPoint(normal, worldPos);
      }
    }

    if (!this.raycaster.ray.intersectPlane(this.dragPlane, this.dragStartHit)) {
      this.dragStartHit.copy(worldPos);
    }

    this.dragStartDir.copy(this.dragStartHit).sub(worldPos);
    this.dragStartDist = Math.max(0.05, this.dragStartDir.length());
    if (this.dragStartDir.lengthSq() > 1e-6) {
      this.dragStartDir.normalize();
    }

    this.callbacks.onDragStart?.(hitId, meta.mode);
    return true;
  }

  /** 드래그 이동 처리. 처리 중이면 true 반환 */
  public handlePointerMove(clientX: number, clientY: number, pointerId?: number): boolean {
    if (!this.activeId || !this.target) return false;
    if (pointerId !== undefined && this.activePointerId !== null && pointerId !== this.activePointerId) {
      return true;
    }

    const meta = this.handles.get(this.activeId);
    if (!meta) return false;

    this.setPointerNdc(clientX, clientY);
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    if (!this.raycaster.ray.intersectPlane(this.dragPlane, this.dragCurHit)) {
      return true;
    }

    if (meta.mode === 'move') {
      const delta = this.tempVecA.copy(this.dragCurHit).sub(this.dragStartHit);
      const proj = delta.dot(this.dragAxisWorld);
      this.target.position.copy(this.dragStartPos).addScaledVector(this.dragAxisWorld, proj);
      // 1cm 스냅
      this.target.position.x = Math.round(this.target.position.x * 100) / 100;
      this.target.position.y = Math.round(this.target.position.y * 100) / 100;
      this.target.position.z = Math.round(this.target.position.z * 100) / 100;

      if (this.target.position.y < this.minPosY) {
        this.target.position.y = this.minPosY;
      }
      if (this.clampBoundsXZ) {
        this.target.position.x = Math.max(
          this.clampBoundsXZ.minX,
          Math.min(this.clampBoundsXZ.maxX, this.target.position.x),
        );
        this.target.position.z = Math.max(
          this.clampBoundsXZ.minZ,
          Math.min(this.clampBoundsXZ.maxZ, this.target.position.z),
        );
      }
    } else if (meta.mode === 'rotate') {
      const worldPos = this.dragStartPos;
      this.dragCurDir.copy(this.dragCurHit).sub(worldPos);
      if (this.dragCurDir.lengthSq() > 1e-6) {
        this.dragCurDir.normalize();
        const cross = this.tempVecA.crossVectors(this.dragStartDir, this.dragCurDir);
        const sinA = cross.dot(this.dragAxisWorld);
        const cosA = THREE.MathUtils.clamp(this.dragStartDir.dot(this.dragCurDir), -1, 1);
        const angle = Math.atan2(sinA, cosA);
        // 5도 단위 부드러운 스냅
        const snapped = Math.round(angle / THREE.MathUtils.degToRad(5)) * THREE.MathUtils.degToRad(5);
        this.tempQuat.setFromAxisAngle(this.dragAxisWorld, snapped);
        this.target.quaternion.copy(this.tempQuat).multiply(this.dragStartQuat);
      }
    } else if (meta.mode === 'scale') {
      if (this.activeId === 'scaleXYZ') {
        const curDist = this.tempVecA.copy(this.dragCurHit).sub(this.dragStartPos).length();
        const ratio = Math.max(0.15, Math.min(4.0, curDist / this.dragStartDist));
        const sx = THREE.MathUtils.clamp(this.dragStartScale.x * ratio, this.minScale, this.maxScale);
        const sy = THREE.MathUtils.clamp(this.dragStartScale.y * ratio, this.minScale, this.maxScale);
        const sz = THREE.MathUtils.clamp(this.dragStartScale.z * ratio, this.minScale, this.maxScale);
        this.target.scale.set(
          Math.round(sx * 100) / 100,
          Math.round(sy * 100) / 100,
          Math.round(sz * 100) / 100,
        );
        if (this.anchorBottomOnScaleY) {
          this.target.position.y = Math.max(0, this.dragStartBottomY) + this.target.scale.y * 0.5;
        }
      } else {
        const delta = this.tempVecA.copy(this.dragCurHit).sub(this.dragStartHit);
        const proj = delta.dot(this.dragAxisWorld);
        const axis =
          this.activeId === 'scaleX' ? 'x' : this.activeId === 'scaleY' ? 'y' : 'z';
        const nextVal = THREE.MathUtils.clamp(
          this.dragStartScale[axis] + proj * 1.4,
          this.minScale,
          this.maxScale,
        );
        this.target.scale[axis] = Math.round(nextVal * 100) / 100;
        if (axis === 'y' && this.anchorBottomOnScaleY) {
          this.target.position.y = Math.max(0, this.dragStartBottomY) + this.target.scale.y * 0.5;
        }
      }
    }

    // 회전 시에도 matrixWorld가 즉시 반영되도록 업데이트
    this.tempMat.compose(this.target.position, this.target.quaternion, this.target.scale);
    this.update();
    this.callbacks.onDrag?.(this.target, this.activeId, meta.mode);
    return true;
  }

  public endDrag(fireCallback = true, pointerId?: number): boolean {
    if (!this.activeId) return false;
    if (pointerId !== undefined && this.activePointerId !== null && pointerId !== this.activePointerId) {
      return false;
    }
    const id = this.activeId;
    const meta = this.handles.get(id);
    this.activeId = null;
    this.activePointerId = null;
    this.refreshColors();
    if (fireCallback && this.target && meta) {
      this.callbacks.onDragEnd?.(this.target, id, meta.mode);
    }
    return true;
  }

  public dispose() {
    this.disposableGeoms.forEach((g) => g.dispose());
    this.disposableMats.forEach((m) => m.dispose());
    this.pickers.length = 0;
    this.handles.clear();
  }
}
