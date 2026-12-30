import * as THREE from 'three';

function createCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
  colorSpace: THREE.ColorSpace = THREE.SRGBColorSpace,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = colorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

export interface HouseTextures {
  oakFloor: THREE.CanvasTexture;
  ivoryWallpaper: THREE.CanvasTexture;
  accentWall: THREE.CanvasTexture;
  terracottaWall: THREE.CanvasTexture;
  entranceTile: THREE.CanvasTexture;
  bathroomTile: THREE.CanvasTexture;
  bathroomWallTile: THREE.CanvasTexture;
  balconyTile: THREE.CanvasTexture;
  marbleWall: THREE.CanvasTexture;
  marbleCounter: THREE.CanvasTexture;
  ceilingWhite: THREE.CanvasTexture;
  woodTrim: THREE.CanvasTexture;
  doorWood: THREE.CanvasTexture;
  cabinetCream: THREE.CanvasTexture;
  cabinetWarmGray: THREE.CanvasTexture;
  stainless: THREE.CanvasTexture;
  dispose: () => void;
}

export function createHouseTextures(): HouseTextures {
  const all: THREE.Texture[] = [];
  const track = <T extends THREE.Texture>(t: T): T => {
    all.push(t);
    return t;
  };

  // 1. 오크 강마루 (벽지와 명확히 구분되도록 따뜻한 중톤으로 진하게 보정)
  const [oakC, oak] = createCanvas(512, 512);
  oak.fillStyle = '#b99b76';
  oak.fillRect(0, 0, 512, 512);
  const plankRows = 8;
  const plankH = 512 / plankRows;
  for (let r = 0; r < plankRows; r++) {
    const offset = (r % 2) * 180 + (r % 3) * 40;
    for (let p = -1; p < 3; p++) {
      const px = p * 256 + offset;
      const py = r * plankH;
      const shade = 182 + ((r * 7 + p * 13) % 18) - 9;
      oak.fillStyle = `rgb(${shade}, ${shade - 30}, ${shade - 64})`;
      oak.fillRect(px, py, 255, plankH - 1);
      // 나뭇결
      oak.strokeStyle = 'rgba(105, 76, 48, 0.22)';
      oak.lineWidth = 1.1;
      for (let g = 0; g < 6; g++) {
        const gy = py + 5 + ((g * 11 + r * 3) % (plankH - 10));
        oak.beginPath();
        oak.moveTo(px, gy);
        oak.bezierCurveTo(px + 85, gy + (g % 2 ? 2 : -2), px + 170, gy - 1, px + 255, gy);
        oak.stroke();
      }
      // 이음선
      oak.strokeStyle = 'rgba(92, 68, 44, 0.36)';
      oak.lineWidth = 1.4;
      oak.strokeRect(px + 0.5, py + 0.5, 255, plankH - 1);
    }
  }
  const oakFloor = track(finalizeTexture(oakC, 4, 4));

  // 2. 따뜻한 웜 베이지(리넨) 실크 벽지 (하얗게 뜨지 않고 은은한 색감)
  const [wallC, wall] = createCanvas(256, 256);
  wall.fillStyle = '#dfd5c6';
  wall.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 2) {
    wall.fillStyle = y % 4 === 0 ? 'rgba(255,248,238,0.16)' : 'rgba(170,152,130,0.09)';
    wall.fillRect(0, y, 256, 1);
  }
  for (let x = 0; x < 256; x += 3) {
    wall.fillStyle = 'rgba(160,144,124,0.06)';
    wall.fillRect(x, 0, 1, 256);
  }
  const ivoryWallpaper = track(finalizeTexture(wallC, 2, 1));

  // 3. 포인트 은은한 세이지 그레이 벽지 (드레스룸 / 팬트리 내부)
  const [accC, acc] = createCanvas(256, 256);
  acc.fillStyle = '#c1cac3';
  acc.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 2) {
    acc.fillStyle = y % 4 === 0 ? 'rgba(248,255,250,0.08)' : 'rgba(90,104,96,0.07)';
    acc.fillRect(0, y, 256, 1);
  }
  const accentWall = track(finalizeTexture(accC, 2, 1));

  // 4. 5번 방 포인트 살구-테라코타 벽 (사진 5 참조)
  const [terraC, terra] = createCanvas(256, 256);
  terra.fillStyle = '#c28164';
  terra.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 4) {
    terra.fillStyle = 'rgba(255,232,212,0.05)';
    terra.fillRect(0, y, 256, 1);
  }
  const terracottaWall = track(finalizeTexture(terraC, 2, 1));

  // 5. 현관 그레이 대형 타일 (벽과 확실히 구분되도록 톤 다운)
  const [entC, ent] = createCanvas(512, 512);
  ent.fillStyle = '#aba69e';
  ent.fillRect(0, 0, 512, 512);
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 2; c++) {
      const tx = c * 256;
      const ty = r * 256;
      const grad = ent.createLinearGradient(tx, ty, tx + 256, ty + 256);
      grad.addColorStop(0, '#b8b3aa');
      grad.addColorStop(1, '#a29d94');
      ent.fillStyle = grad;
      ent.fillRect(tx + 2, ty + 2, 252, 252);
      ent.strokeStyle = '#858078';
      ent.lineWidth = 3;
      ent.strokeRect(tx + 1.5, ty + 1.5, 253, 253);
    }
  }
  const entranceTile = track(finalizeTexture(entC, 1.5, 1.5));

  // 6. 욕실 바닥 라이트 그레이-화이트 타일 (벽 타일보다 살짝 진하게 깔끔한 화이트 톤)
  const [bathFC, bathF] = createCanvas(512, 512);
  bathF.fillStyle = '#cfcdc6';
  bathF.fillRect(0, 0, 512, 512);
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      const v = 208 + ((r * 13 + c * 7) % 10) - 5;
      bathF.fillStyle = `rgb(${v}, ${v - 2}, ${v - 6})`;
      bathF.fillRect(c * 128 + 2, r * 128 + 2, 124, 124);
      bathF.strokeStyle = '#aba8a0';
      bathF.lineWidth = 2;
      bathF.strokeRect(c * 128 + 1, r * 128 + 1, 126, 126);
    }
  }
  const bathroomTile = track(finalizeTexture(bathFC, 2, 2));

  // 7. 욕실 벽 화이트 스톤 타일 (깔끔하고 밝은 화이트 톤)
  const [bathWC, bathW] = createCanvas(512, 512);
  bathW.fillStyle = '#eceae4';
  bathW.fillRect(0, 0, 512, 512);
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 2; c++) {
      const v = 234 + ((r * 9 + c * 5) % 8) - 4;
      bathW.fillStyle = `rgb(${v}, ${v - 2}, ${v - 6})`;
      bathW.fillRect(c * 256 + 2, r * 128 + 2, 252, 124);
      // 미세 석재 얼룩
      for (let i = 0; i < 24; i++) {
        const sx = c * 256 + ((i * 53 + r * 29) % 240);
        const sy = r * 128 + ((i * 37 + c * 41) % 116);
        bathW.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.12)' : 'rgba(170,165,155,0.08)';
        bathW.fillRect(sx, sy, 14, 6);
      }
      bathW.strokeStyle = '#c9c6be';
      bathW.lineWidth = 2;
      bathW.strokeRect(c * 256 + 1, r * 128 + 1, 254, 126);
    }
  }
  const bathroomWallTile = track(finalizeTexture(bathWC, 2, 2));

  // 8. 발코니 / 다용도실 그레이 타일 (벽과 명확히 대비)
  const [balC, bal] = createCanvas(512, 512);
  bal.fillStyle = '#807f7a';
  bal.fillRect(0, 0, 512, 512);
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      const v = 128 + ((r * 7 + c * 11) % 10) - 5;
      bal.fillStyle = `rgb(${v}, ${v}, ${v - 5})`;
      bal.fillRect(c * 128 + 2, r * 128 + 2, 124, 124);
      bal.strokeStyle = '#63625e';
      bal.lineWidth = 2;
      bal.strokeRect(c * 128 + 1, r * 128 + 1, 126, 126);
    }
  }
  const balconyTile = track(finalizeTexture(balC, 2, 2));

  // 9. 주방 깔끔한 화이트 마블 타일 / 엔지니어드 스톤
  const [marC, mar] = createCanvas(512, 512);
  mar.fillStyle = '#f4f3ef';
  mar.fillRect(0, 0, 512, 512);
  // 연한 그레이/골드 베인(결)
  const veins = [
    [0, 60, 170, 110, 340, 220, 512, 190],
    [0, 280, 150, 240, 320, 350, 512, 310],
    [80, 0, 140, 160, 270, 310, 420, 512],
    [220, 0, 290, 130, 400, 260, 512, 410],
  ];
  veins.forEach(([x0, y0, x1, y1, x2, y2, x3, y3], idx) => {
    mar.strokeStyle = idx % 2 === 0 ? 'rgba(165, 158, 148, 0.28)' : 'rgba(186, 174, 156, 0.20)';
    mar.lineWidth = idx % 2 === 0 ? 4.5 : 2.5;
    mar.beginPath();
    mar.moveTo(x0, y0);
    mar.bezierCurveTo(x1, y1, x2, y2, x3, y3);
    mar.stroke();
    mar.strokeStyle = 'rgba(145, 140, 132, 0.14)';
    mar.lineWidth = 1.2;
    mar.beginPath();
    mar.moveTo(x0 + 8, y0 + 12);
    mar.bezierCurveTo(x1 - 10, y1 + 18, x2 + 12, y2 - 14, x3, y3 + 10);
    mar.stroke();
  });
  const marbleWall = track(finalizeTexture(marC, 2, 1));
  const marbleCounter = track(finalizeTexture(marC, 2, 1));

  // 10. 천장 부드러운 웜 아이보리 (벽보다 살짝 밝게)
  const [ceilC, ceil] = createCanvas(128, 128);
  ceil.fillStyle = '#e4dfd6';
  ceil.fillRect(0, 0, 128, 128);
  const ceilingWhite = track(finalizeTexture(ceilC, 2, 2));

  // 11. 몰딩/문틀 웜그레이-우드 톤 (벽과 바닥 사이 경계 선명)
  const [trimC, trim] = createCanvas(128, 128);
  trim.fillStyle = '#c4b8a6';
  trim.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 128; i += 8) {
    trim.fillStyle = 'rgba(120, 102, 82, 0.15)';
    trim.fillRect(0, i, 128, 2);
  }
  const woodTrim = track(finalizeTexture(trimC, 1, 2));

  // 11-2. 방문 전용 우드 톤 (아이보리 벽과 확실히 구분되도록 진하게 보정)
  const [doorC, door] = createCanvas(128, 256);
  door.fillStyle = '#ab957a';
  door.fillRect(0, 0, 128, 256);
  for (let x = 0; x < 128; x += 6) {
    door.fillStyle = x % 12 === 0 ? 'rgba(90, 68, 44, 0.14)' : 'rgba(220, 200, 172, 0.08)';
    door.fillRect(x, 0, 2, 256);
  }
  door.strokeStyle = 'rgba(72, 54, 34, 0.28)';
  door.lineWidth = 4;
  door.strokeRect(2, 2, 124, 252);
  const doorWood = track(finalizeTexture(doorC, 1, 1));

  // 12. 주방 아일랜드·싱크대·붙박이장 깔끔한 화이트 크림 도어
  const [cabCC, cabC] = createCanvas(128, 128);
  cabC.fillStyle = '#f0eee9';
  cabC.fillRect(0, 0, 128, 128);
  const cabinetCream = track(finalizeTexture(cabCC, 1, 1));

  // 13. 은은한 올리브-웜그레이 수납장
  const [cabGC, cabG] = createCanvas(128, 128);
  cabG.fillStyle = '#b7b9ae';
  cabG.fillRect(0, 0, 128, 128);
  const cabinetWarmGray = track(finalizeTexture(cabGC, 1, 1));

  // 14. 스테인리스
  const [ssC, ss] = createCanvas(128, 128);
  const ssGrad = ss.createLinearGradient(0, 0, 128, 128);
  ssGrad.addColorStop(0, '#c8ccd0');
  ssGrad.addColorStop(0.5, '#e2e5e8');
  ssGrad.addColorStop(1, '#aeb3b8');
  ss.fillStyle = ssGrad;
  ss.fillRect(0, 0, 128, 128);
  const stainless = track(finalizeTexture(ssC, 1, 1));

  return {
    oakFloor,
    ivoryWallpaper,
    accentWall,
    terracottaWall,
    entranceTile,
    bathroomTile,
    bathroomWallTile,
    balconyTile,
    marbleWall,
    marbleCounter,
    ceilingWhite,
    woodTrim,
    doorWood,
    cabinetCream,
    cabinetWarmGray,
    stainless,
    dispose: () => {
      all.forEach((t) => t.dispose());
    },
  };
}
