import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  BLOCK_COLOR_PRESETS,
  clamp,
  createDefaultBlock,
  FurnitureBlock,
  FurnitureTemplate,
  normalizeBlocks,
  round1,
  uid,
} from '../house/furnitureTypes';
import { CombinedGizmo } from '../house/CombinedGizmo';

interface FurnitureEditorProps {
  initialTemplate?: FurnitureTemplate | null;
  defaultName: string;
  onComplete: (template: FurnitureTemplate) => void;
  onCancel: () => void;
}

interface BlockMeshEntry {
  group: THREE.Group;
  mesh: THREE.Mesh;
  mat: THREE.MeshLambertMaterial;
  outline: THREE.LineSegments;
}

export default function FurnitureEditor({
  initialTemplate,
  defaultName,
  onComplete,
  onCancel,
}: FurnitureEditorProps) {
  const [name] = useState(initialTemplate?.name ?? defaultName);
  const [blocks, setBlocks] = useState<FurnitureBlock[]>(() => {
    if (initialTemplate && initialTemplate.blocks.length > 0) {
      return initialTemplate.blocks.map((b) => ({ ...b }));
    }
    return [createDefaultBlock(0)];
  });
  // 처음에는 선택 해제 상태로 시작 (블록을 클릭해야 3종 핸들 표시)
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // 오른쪽 `<` 서랍 메뉴 열림 상태
  const [drawerOpen, setDrawerOpen] = useState(false);
  // 왼쪽 위 실시간 블록 크기 표시 및 직접 입력 팝오버
  const [liveSize, setLiveSize] = useState<{ w: number; h: number; d: number } | null>(null);
  const [sizeInputOpen, setSizeInputOpen] = useState(false);
  const [draftW, setDraftW] = useState('');
  const [draftH, setDraftH] = useState('');
  const [draftD, setDraftD] = useState('');

  const mountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const gizmoRef = useRef<CombinedGizmo | null>(null);
  const entriesRef = useRef<Map<string, BlockMeshEntry>>(new Map());
  const boxGeomRef = useRef<THREE.BoxGeometry | null>(null);
  const edgesGeomRef = useRef<THREE.EdgesGeometry | null>(null);
  const outlineMatRef = useRef<THREE.LineBasicMaterial | null>(null);
  const renderDirtyRef = useRef(true);
  const selectedIdRef = useRef<string | null>(selectedId);
  selectedIdRef.current = selectedId;

  // Undo / Redo 히스토리
  const blocksRef = useRef<FurnitureBlock[]>(blocks);
  blocksRef.current = blocks;
  const pastRef = useRef<FurnitureBlock[][]>([]);
  const futureRef = useRef<FurnitureBlock[][]>([]);
  const [historyState, setHistoryState] = useState({ canUndo: false, canRedo: false });

  const syncHistoryState = () => {
    setHistoryState({
      canUndo: pastRef.current.length > 0,
      canRedo: futureRef.current.length > 0,
    });
  };

  const commitBlocks = (updater: (prev: FurnitureBlock[]) => FurnitureBlock[]) => {
    const prev = blocksRef.current;
    const next = updater(prev);
    if (next === prev) return;
    pastRef.current.push(prev.map((b) => ({ ...b })));
    if (pastRef.current.length > 60) pastRef.current.shift();
    futureRef.current = [];
    blocksRef.current = next;
    setBlocks(next);
    syncHistoryState();
  };

  const handleUndo = () => {
    if (pastRef.current.length === 0) return;
    const prevSnap = pastRef.current.pop()!;
    futureRef.current.push(blocksRef.current.map((b) => ({ ...b })));
    blocksRef.current = prevSnap;
    setBlocks(prevSnap);
    if (selectedIdRef.current && !prevSnap.some((b) => b.id === selectedIdRef.current)) {
      setSelectedId(null);
    }
    syncHistoryState();
  };

  const handleRedo = () => {
    if (futureRef.current.length === 0) return;
    const nextSnap = futureRef.current.pop()!;
    pastRef.current.push(blocksRef.current.map((b) => ({ ...b })));
    blocksRef.current = nextSnap;
    setBlocks(nextSnap);
    if (selectedIdRef.current && !nextSnap.some((b) => b.id === selectedIdRef.current)) {
      setSelectedId(null);
    }
    syncHistoryState();
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const commitTransformRef = useRef<(id: string, obj: THREE.Object3D) => void>(() => {});
  commitTransformRef.current = (id, obj) => {
    const euler = new THREE.Euler().setFromQuaternion(obj.quaternion, 'YXZ');
    const w = clamp(round1(obj.scale.x * 100), 2, 500);
    const h = clamp(round1(obj.scale.y * 100), 2, 240);
    const d = clamp(round1(obj.scale.z * 100), 2, 500);
    const x = clamp(round1(obj.position.x * 100), -250, 250);
    const y = clamp(round1(obj.position.y * 100), h / 2, 240);
    const z = clamp(round1(obj.position.z * 100), -250, 250);
    const rotX = Math.round(THREE.MathUtils.radToDeg(euler.x));
    const rotY = Math.round(THREE.MathUtils.radToDeg(euler.y));
    const rotZ = Math.round(THREE.MathUtils.radToDeg(euler.z));

    commitBlocks((prev) =>
      prev.map((b) =>
        b.id === id ? { ...b, x, y, z, w, h, d, rotX, rotY, rotZ } : b,
      ),
    );
  };

  const selectedBlock = useMemo(
    () => blocks.find((b) => b.id === selectedId) ?? null,
    [blocks, selectedId],
  );

  // 선택 블록이 바뀌거나 커밋되면 실시간 크기 배지 동기화
  useEffect(() => {
    if (selectedBlock) {
      setLiveSize({ w: selectedBlock.w, h: selectedBlock.h, d: selectedBlock.d });
      setDraftW(String(selectedBlock.w));
      setDraftH(String(selectedBlock.h));
      setDraftD(String(selectedBlock.d));
    } else {
      setLiveSize(null);
      setSizeInputOpen(false);
    }
  }, [selectedBlock]);

  // Three.js 에디터 씬 초기화 (5m × 5m 작업 평면 + 우클릭 회전/Shift+우클릭 이동 + 3종 통합 기즈모)
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xeef1f5);
    sceneRef.current = scene;

    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    const camera = new THREE.PerspectiveCamera(48, w / h, 0.05, 40);
    camera.position.set(1.9, 1.55, 2.25);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setSize(w, h);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.25));
    renderer.shadowMap.enabled = false;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.98;
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0.42, 0);
    controls.enableDamping = true;
    controls.dampingFactor = 0.1;
    controls.minDistance = 0.45;
    controls.maxDistance = 7.5;
    controls.maxPolarAngle = Math.PI * 0.495;
    // PC 조작: 우클릭 드래그 = 회전, Shift + 우클릭 드래그 = 화면 이동, 좌클릭 = 기즈모/선택 전용
    controls.mouseButtons = {
      LEFT: null as unknown as THREE.MOUSE,
      MIDDLE: THREE.MOUSE.DOLLY,
      RIGHT: THREE.MOUSE.ROTATE,
    };
    controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
    };
    controls.update();
    controls.addEventListener('change', () => {
      gizmoRef.current?.update();
      renderDirtyRef.current = true;
    });
    controlsRef.current = controls;

    // 3종 통합 기즈모 (이동 화살표 + 회전 링 + 크기 큐브 동시 표시)
    const gizmo = new CombinedGizmo(camera, renderer.domElement, {
      onDragStart: () => {
        controls.enabled = false;
        renderDirtyRef.current = true;
      },
      onDrag: (target) => {
        // 드래그 중 바닥 관통 방지 (최저 높이 h/2 유지)
        const minCenterY = target.scale.y * 0.5;
        if (target.position.y < minCenterY) {
          target.position.y = minCenterY;
          gizmo.update();
        }
        // 드래그 중 왼쪽 위 크기 표시 실시간 갱신
        const nw = clamp(round1(target.scale.x * 100), 2, 500);
        const nh = clamp(round1(target.scale.y * 100), 2, 240);
        const nd = clamp(round1(target.scale.z * 100), 2, 500);
        setLiveSize((prev) =>
          prev && prev.w === nw && prev.h === nh && prev.d === nd
            ? prev
            : { w: nw, h: nh, d: nd },
        );
        renderDirtyRef.current = true;
      },
      onDragEnd: (target) => {
        controls.enabled = true;
        const curId = selectedIdRef.current;
        if (curId) {
          commitTransformRef.current(curId, target);
        }
        renderDirtyRef.current = true;
      },
    });
    gizmo.clampBoundsXZ = { minX: -2.5, maxX: 2.5, minZ: -2.5, maxZ: 2.5 };
    gizmo.minScale = 0.02;
    gizmo.maxScale = 5.0;
    gizmo.anchorBottomOnScaleY = true;
    gizmo.gizmoSize = 0.24;
    scene.add(gizmo.root);
    gizmoRef.current = gizmo;

    // 조명 (반사 없는 깔끔한 전역 조명)
    scene.add(new THREE.HemisphereLight(0xffffff, 0xcabfaa, 1.65));
    scene.add(new THREE.AmbientLight(0xfffaf2, 0.65));
    const dir1 = new THREE.DirectionalLight(0xfff7ea, 0.85);
    dir1.position.set(4, 6, 5);
    scene.add(dir1);
    const dir2 = new THREE.DirectionalLight(0xe4edf7, 0.45);
    dir2.position.set(-4, 3, -4);
    scene.add(dir2);

    // 작업 평면 5m × 5m (10cm 미세 격자 / 50cm 큰 격자)
    const floorMat = new THREE.MeshLambertMaterial({ color: 0xded9d0 });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(5, 5), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.002;
    scene.add(floor);

    const gridFine = new THREE.GridHelper(5, 50, 0xc7c2b9, 0xd4cfc7);
    gridFine.position.y = 0;
    scene.add(gridFine);

    const gridMain = new THREE.GridHelper(5, 10, 0x8d8880, 0xb5afa6);
    gridMain.position.y = 0.001;
    scene.add(gridMain);

    // 공유 블럭 단위 지오메트리
    const unitBox = new THREE.BoxGeometry(1, 1, 1);
    const unitEdges = new THREE.EdgesGeometry(unitBox);
    const outlineMat = new THREE.LineBasicMaterial({ color: 0x2563eb });
    boxGeomRef.current = unitBox;
    edgesGeomRef.current = unitEdges;
    outlineMatRef.current = outlineMat;

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const dragHitPoint = new THREE.Vector3();
    let downX = 0;
    let downY = 0;
    let downTime = 0;
    let isLeftPress = false;
    let dragBlockId: string | null = null;
    let dragPointerId: number | null = null;
    let dragOffsetX = 0;
    let dragOffsetZ = 0;
    let dragMoved = false;

    const hitTestBlock = (clientX: number, clientY: number): string | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.set(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1,
      );
      raycaster.setFromCamera(pointer, camera);
      const targets = Array.from(entriesRef.current.values()).map((en) => en.mesh);
      const hits = raycaster.intersectObjects(targets, false);
      if (hits.length > 0) {
        return (hits[0].object.userData.blockId as string) ?? null;
      }
      return null;
    };

    const onContextMenu = (e: MouseEvent) => e.preventDefault();

    const onPointerDown = (e: PointerEvent) => {
      // 우클릭(button=2)은 OrbitControls(회전/Shift+이동)에 그대로 맡김
      if (e.pointerType === 'mouse' && e.button !== 0) return;

      // 1) 기즈모 핸들 우선 히트 검사 (PC 좌클릭 / 모바일 터치)
      if (gizmo.tryStartDrag(e.clientX, e.clientY, e.pointerId)) {
        renderer.domElement.setPointerCapture?.(e.pointerId);
        e.stopPropagation();
        return;
      }

      // 2) 핸들이 아닌 블록 본체 클릭 시 → 수평(XZ) 드래그 이동 준비 + 해당 블록 선택
      const hitBlockId = hitTestBlock(e.clientX, e.clientY);
      if (hitBlockId) {
        const entry = entriesRef.current.get(hitBlockId);
        if (entry) {
          setSelectedId(hitBlockId);
          dragPlane.constant = -entry.group.position.y;
          if (raycaster.ray.intersectPlane(dragPlane, dragHitPoint)) {
            dragBlockId = hitBlockId;
            dragPointerId = e.pointerId;
            dragOffsetX = entry.group.position.x - dragHitPoint.x;
            dragOffsetZ = entry.group.position.z - dragHitPoint.z;
            dragMoved = false;
            controls.enabled = false;
            renderer.domElement.setPointerCapture?.(e.pointerId);
            e.stopPropagation();
            return;
          }
        }
      }

      isLeftPress = true;
      downX = e.clientX;
      downY = e.clientY;
      downTime = performance.now();
    };

    const onPointerMove = (e: PointerEvent) => {
      if (gizmo.isDragging) {
        gizmo.handlePointerMove(e.clientX, e.clientY, e.pointerId);
        e.stopPropagation();
        return;
      }

      // 블록 수평(XZ) 드래그 이동 (위·아래 Y는 그대로 유지)
      if (dragBlockId && e.pointerId === dragPointerId) {
        const entry = entriesRef.current.get(dragBlockId);
        if (entry) {
          const rect = renderer.domElement.getBoundingClientRect();
          pointer.set(
            ((e.clientX - rect.left) / rect.width) * 2 - 1,
            -((e.clientY - rect.top) / rect.height) * 2 + 1,
          );
          raycaster.setFromCamera(pointer, camera);
          if (raycaster.ray.intersectPlane(dragPlane, dragHitPoint)) {
            const nx = clamp(Math.round((dragHitPoint.x + dragOffsetX) * 100) / 100, -2.5, 2.5);
            const nz = clamp(Math.round((dragHitPoint.z + dragOffsetZ) * 100) / 100, -2.5, 2.5);
            if (nx !== entry.group.position.x || nz !== entry.group.position.z) {
              entry.group.position.x = nx;
              entry.group.position.z = nz;
              dragMoved = true;
              if (gizmo.attachedObject === entry.group) {
                gizmo.update();
              }
              renderDirtyRef.current = true;
            }
          }
        }
        e.stopPropagation();
        return;
      }

      if (e.pointerType === 'mouse' && gizmo.handlePointerHover(e.clientX, e.clientY)) {
        renderDirtyRef.current = true;
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (gizmo.endDrag(true, e.pointerId)) {
        renderer.domElement.releasePointerCapture?.(e.pointerId);
        isLeftPress = false;
        return;
      }

      if (dragBlockId && e.pointerId === dragPointerId) {
        const finishedId = dragBlockId;
        const wasMoved = dragMoved;
        const entry = entriesRef.current.get(finishedId);
        dragBlockId = null;
        dragPointerId = null;
        dragMoved = false;
        controls.enabled = true;
        renderer.domElement.releasePointerCapture?.(e.pointerId);
        if (wasMoved && entry) {
          commitTransformRef.current(finishedId, entry.group);
        }
        return;
      }

      if (!isLeftPress) return;
      isLeftPress = false;
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 8) return;
      if (performance.now() - downTime > 320) return;

      // 빈 공간(블록 아닌 곳) 클릭 시 선택 해제 → 3종 핸들 숨김
      const hitBlockId = hitTestBlock(e.clientX, e.clientY);
      setSelectedId(hitBlockId);
    };

    // capture 단계에서 등록해 기즈모 핸들 드래그가 OrbitControls보다 먼저 가로채도록 처리
    const dom = renderer.domElement;
    dom.addEventListener('contextmenu', onContextMenu);
    dom.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('pointermove', onPointerMove, true);
    window.addEventListener('pointerup', onPointerUp, true);
    window.addEventListener('pointercancel', onPointerUp, true);

    const onResize = () => {
      const nw = container.clientWidth || window.innerWidth;
      const nh = container.clientHeight || window.innerHeight;
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
      gizmo.update();
      renderDirtyRef.current = true;
    };
    window.addEventListener('resize', onResize);

    let rafId = 0;
    let disposed = false;
    const animate = () => {
      if (disposed) return;
      rafId = requestAnimationFrame(animate);
      controls.update();
      if (renderDirtyRef.current) {
        renderDirtyRef.current = false;
        renderer.render(scene, camera);
      }
    };
    animate();

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      dom.removeEventListener('contextmenu', onContextMenu);
      dom.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('pointermove', onPointerMove, true);
      window.removeEventListener('pointerup', onPointerUp, true);
      window.removeEventListener('pointercancel', onPointerUp, true);
      gizmo.dispose();
      gizmoRef.current = null;
      controls.dispose();
      entriesRef.current.forEach((en) => {
        en.mat.dispose();
        scene.remove(en.group);
      });
      entriesRef.current.clear();
      unitBox.dispose();
      unitEdges.dispose();
      outlineMat.dispose();
      floor.geometry.dispose();
      floorMat.dispose();
      renderer.dispose();
      if (dom.parentElement === container) {
        container.removeChild(dom);
      }
    };
  }, []);

  // blocks / selectedId 변경을 Three.js 메시 및 기즈모에 동기화
  useEffect(() => {
    const scene = sceneRef.current;
    const unitBox = boxGeomRef.current;
    const unitEdges = edgesGeomRef.current;
    const outlineMat = outlineMatRef.current;
    const gizmo = gizmoRef.current;
    if (!scene || !unitBox || !unitEdges || !outlineMat) return;

    const entries = entriesRef.current;
    const aliveIds = new Set(blocks.map((b) => b.id));

    entries.forEach((en, id) => {
      if (!aliveIds.has(id)) {
        if (gizmo?.attachedObject === en.group) {
          gizmo.attach(null);
        }
        scene.remove(en.group);
        en.mat.dispose();
        entries.delete(id);
      }
    });

    let selectedGroup: THREE.Group | null = null;
    for (const b of blocks) {
      let en = entries.get(b.id);
      if (!en) {
        const group = new THREE.Group();
        const mat = new THREE.MeshLambertMaterial({ color: b.color });
        const mesh = new THREE.Mesh(unitBox, mat);
        mesh.userData.blockId = b.id;
        const outline = new THREE.LineSegments(unitEdges, outlineMat);
        outline.scale.set(1.01, 1.01, 1.01);
        group.add(mesh, outline);
        scene.add(group);
        en = { group, mesh, mat, outline };
        entries.set(b.id, en);
      }
      en.group.position.set(b.x / 100, b.y / 100, b.z / 100);
      en.group.scale.set(b.w / 100, b.h / 100, b.d / 100);
      en.group.rotation.set(
        THREE.MathUtils.degToRad(b.rotX ?? 0),
        THREE.MathUtils.degToRad(b.rotY ?? 0),
        THREE.MathUtils.degToRad(b.rotZ ?? 0),
        'YXZ',
      );
      en.mat.color.set(b.color);
      const isSel = b.id === selectedId;
      en.outline.visible = isSel;
      if (isSel) selectedGroup = en.group;
    }

    gizmo?.attach(selectedGroup);
    gizmo?.update();
    renderDirtyRef.current = true;
  }, [blocks, selectedId]);

  const handleColorChange = (hex: string) => {
    if (!selectedId) return;
    commitBlocks((prev) => prev.map((b) => (b.id === selectedId ? { ...b, color: hex } : b)));
  };

  const handleAddBlock = () => {
    const newBlk = createDefaultBlock(blocks.length);
    if (selectedBlock) {
      newBlk.color = BLOCK_COLOR_PRESETS[blocks.length % BLOCK_COLOR_PRESETS.length].hex;
      newBlk.x = selectedBlock.x;
      newBlk.z = selectedBlock.z;
      newBlk.y = Math.min(220, selectedBlock.y + selectedBlock.h / 2 + newBlk.h / 2);
    }
    commitBlocks((prev) => [...prev, newBlk]);
    setSelectedId(newBlk.id);
  };

  const handleDuplicate = () => {
    if (!selectedBlock) return;
    const copy: FurnitureBlock = {
      ...selectedBlock,
      id: uid('blk'),
      x: clamp(round1(selectedBlock.x + 20), -250, 250),
    };
    commitBlocks((prev) => [...prev, copy]);
    setSelectedId(copy.id);
  };

  const handleDelete = () => {
    if (!selectedId || blocks.length <= 1) return;
    const remaining = blocks.filter((b) => b.id !== selectedId);
    commitBlocks(() => remaining);
    setSelectedId(remaining[remaining.length - 1]?.id ?? null);
  };

  const handleComplete = () => {
    if (blocks.length === 0) return;
    const normalized = normalizeBlocks(blocks);
    const trimmedName = name.trim() || defaultName;
    onComplete({
      id: initialTemplate?.id ?? uid('tpl'),
      name: trimmedName,
      blocks: normalized,
      createdAt: initialTemplate?.createdAt ?? Date.now(),
    });
  };

  const applyDirectSize = (axis: 'w' | 'h' | 'd', raw: string) => {
    if (axis === 'w') setDraftW(raw);
    else if (axis === 'h') setDraftH(raw);
    else setDraftD(raw);

    if (!selectedId) return;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < 2) return;
    const maxVal = axis === 'h' ? 240 : 500;
    const nextVal = clamp(round1(parsed), 2, maxVal);
    commitBlocks((prev) =>
      prev.map((b) => {
        if (b.id !== selectedId) return b;
        if (axis === 'h') {
          const oldBottom = Math.max(0, b.y - b.h / 2);
          return { ...b, h: nextVal, y: clamp(round1(oldBottom + nextVal / 2), nextVal / 2, 240) };
        }
        return { ...b, [axis]: nextVal };
      }),
    );
  };

  return (
    <div className="editor-root">
      <div ref={mountRef} className="editor-canvas" />

      {/* 왼쪽 위: 선택 블록 실시간 크기 배지 (클릭 시 X/Y/Z 직접 숫자 입력) */}
      {selectedBlock && liveSize && (
        <div
          className="editor-size-widget"
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            className={`editor-size-badge${sizeInputOpen ? ' open' : ''}`}
            onClick={() => setSizeInputOpen((v) => !v)}
            aria-label="블럭 크기 직접 입력"
          >
            <span className="axis-tag x">X</span>{liveSize.w}
            <span className="size-sep">·</span>
            <span className="axis-tag y">Y</span>{liveSize.d}
            <span className="size-sep">·</span>
            <span className="axis-tag z">Z</span>{liveSize.h}
            <span className="size-unit">cm</span>
          </button>

          {sizeInputOpen && (
            <div className="editor-size-popover">
              <label className="size-input-field">
                <span className="axis-tag x">X (가로)</span>
                <input
                  type="number"
                  inputMode="decimal"
                  min={2}
                  max={500}
                  step={1}
                  value={draftW}
                  onChange={(e) => applyDirectSize('w', e.target.value)}
                />
                <span className="size-unit">cm</span>
              </label>
              <label className="size-input-field">
                <span className="axis-tag y">Y (깊이)</span>
                <input
                  type="number"
                  inputMode="decimal"
                  min={2}
                  max={500}
                  step={1}
                  value={draftD}
                  onChange={(e) => applyDirectSize('d', e.target.value)}
                />
                <span className="size-unit">cm</span>
              </label>
              <label className="size-input-field">
                <span className="axis-tag z">Z (높이)</span>
                <input
                  type="number"
                  inputMode="decimal"
                  min={2}
                  max={240}
                  step={1}
                  value={draftH}
                  onChange={(e) => applyDirectSize('h', e.target.value)}
                />
                <span className="size-unit">cm</span>
              </label>
            </div>
          )}
        </div>
      )}

      {/* 오른쪽 끝 `<` 슬라이드 서랍 (열면 블럭추가, 복제, 삭제, 색상, 완료 버튼 표시) */}
      <div
        className={`editor-drawer-wrap${drawerOpen ? ' open' : ''}`}
        onPointerDown={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className="editor-drawer-tab"
          onClick={() => setDrawerOpen((v) => !v)}
          aria-label={drawerOpen ? '도구 패널 닫기' : '도구 패널 열기'}
        >
          <span className="drawer-arrow">{drawerOpen ? '>' : '<'}</span>
        </button>

        <aside className="editor-drawer-panel">
          <div className="editor-history-row">
            <button
              type="button"
              className="ed-btn"
              disabled={!historyState.canUndo}
              onClick={handleUndo}
              title="되돌리기 (Ctrl+Z)"
            >
              ↩ 되돌리기
            </button>
            <button
              type="button"
              className="ed-btn"
              disabled={!historyState.canRedo}
              onClick={handleRedo}
              title="다시하기 (Ctrl+Y)"
            >
              ↪ 다시하기
            </button>
          </div>

          <div className="editor-block-row">
            <button type="button" className="ed-btn accent" onClick={handleAddBlock}>
              + 블럭 추가
            </button>
            <button
              type="button"
              className="ed-btn"
              disabled={!selectedBlock}
              onClick={handleDuplicate}
            >
              복제
            </button>
            <button
              type="button"
              className="ed-btn danger"
              disabled={!selectedBlock || blocks.length <= 1}
              onClick={handleDelete}
            >
              삭제
            </button>
          </div>

          {selectedBlock && (
            <div className="color-row">
              {BLOCK_COLOR_PRESETS.map((c) => (
                <button
                  key={c.hex}
                  type="button"
                  title={c.label}
                  className={`color-swatch${selectedBlock.color === c.hex ? ' active' : ''}`}
                  style={{ background: c.hex }}
                  onClick={() => handleColorChange(c.hex)}
                />
              ))}
            </div>
          )}

          <div className="editor-drawer-footer">
            <button type="button" className="ed-btn ghost" onClick={onCancel}>
              취소
            </button>
            <button type="button" className="ed-btn primary" onClick={handleComplete}>
              완료
            </button>
          </div>
        </aside>
      </div>
    </div>
  );
}
