import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { BOARD_SPACES, COLOR_GROUPS } from '../game/boardData';
import { DeedTable } from './deedCards';
import { DIE_REST_Y, DIE_SIZE, planThrow } from './diceThrow';

const CORNER = 1.68;
const TILE_W = 1.0;
const TILE_L = CORNER;
const INNER = 9 * TILE_W; // 9.0
const HALF = INNER / 2 + CORNER / 2; // 5.34
const BOARD_TOTAL = INNER + CORNER * 2; // 12.36

// Dice are gathered and shaken in the player's hand before they are thrown
const HAND_HOME = new THREE.Vector3(0, 2.6, 3.1);
const SHAKE_TIMEOUT_MS = 9000;
export const MIN_SHAKE_MS = 480;
const MAX_HOP_S = 0.21;
const MAX_WALK_S = 2.5;
const OVERVIEW_POS = new THREE.Vector3(0, 15.2, 14.4);

/** Tall, narrow screens get a wider lens so the sides of the board stay in view. */
function lensFor(aspect) {
  const vertical = 2 * THREE.MathUtils.radToDeg(Math.atan(0.3 / aspect));
  return THREE.MathUtils.clamp(vertical, 40, 62);
}

/** Spaces a token passes through to show `state.lastMove` (or a plain relocation). */
function buildTokenPath(from, player, lastMove) {
  const to = player.position;
  if (from === to) return [];
  const mine = lastMove?.playerId === player.id ? lastMove : null;
  if (!mine) return [to];

  const walk = (a, b, dir) => {
    const path = [];
    for (let at = a; at !== b; ) {
      at = (at + dir + 40) % 40;
      path.push(at);
    }
    return path;
  };
  if (mine.teleport) {
    // Reach the square that sent them to Jail first, then get carried there
    return mine.from !== from && mine.from !== to ? [...walk(from, mine.from, 1), to] : [to];
  }
  return walk(from, to, mine.steps < 0 ? -1 : 1);
}

const hopSeconds = (hops) => Math.min(MAX_HOP_S, MAX_WALK_S / Math.max(1, hops));

export function getSpaceLayout(id) {
  if (id === 0) return { x: HALF, z: HALF, rotY: 0, isCorner: true, width: CORNER, depth: CORNER };
  if (id > 0 && id < 10) {
    const offset = 4 - (id - 1);
    return { x: offset * TILE_W, z: HALF, rotY: 0, isCorner: false, width: TILE_W, depth: TILE_L };
  }
  if (id === 10) return { x: -HALF, z: HALF, rotY: Math.PI / 2, isCorner: true, width: CORNER, depth: CORNER };
  if (id > 10 && id < 20) {
    const offset = 4 - (id - 11);
    return { x: -HALF, z: offset * TILE_W, rotY: -Math.PI / 2, isCorner: false, width: TILE_W, depth: TILE_L };
  }
  if (id === 20) return { x: -HALF, z: -HALF, rotY: Math.PI, isCorner: true, width: CORNER, depth: CORNER };
  if (id > 20 && id < 30) {
    const offset = -4 + (id - 21);
    return { x: offset * TILE_W, z: -HALF, rotY: Math.PI, isCorner: false, width: TILE_W, depth: TILE_L };
  }
  if (id === 30) return { x: HALF, z: -HALF, rotY: -Math.PI / 2, isCorner: true, width: CORNER, depth: CORNER };
  const offset = -4 + (id - 31);
  return { x: HALF, z: offset * TILE_W, rotY: Math.PI / 2, isCorner: false, width: TILE_W, depth: TILE_L };
}

function createWoodTableTexture() {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Warm walnut base gradient
  const grad = ctx.createRadialGradient(size / 2, size / 2, 120, size / 2, size / 2, size * 0.72);
  grad.addColorStop(0, '#4a2e1b');
  grad.addColorStop(0.55, '#341f12');
  grad.addColorStop(1, '#1d110a');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Subtle wood grain streaks
  for (let i = 0; i < 240; i++) {
    const y = (i / 240) * size;
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(255, 214, 170, 0.032)' : 'rgba(12, 6, 3, 0.09)';
    ctx.lineWidth = 1.5 + (i % 4);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(
      size * 0.33,
      y + Math.sin(i * 0.35) * 14,
      size * 0.66,
      y - Math.cos(i * 0.35) * 14,
      size,
      y + Math.sin(i * 0.5) * 8
    );
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createCardDeckTexture(title, symbol, bgHex, accentHex) {
  const w = 512;
  const h = 336;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = '#faf6ee';
  ctx.lineWidth = 12;
  ctx.strokeRect(18, 18, w - 36, h - 36);

  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 4;
  ctx.strokeRect(32, 32, w - 64, h - 64);

  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 34px Inter, sans-serif';
  ctx.fillText(title, w / 2, 86);

  ctx.fillStyle = accentHex;
  ctx.font = '900 128px Inter, sans-serif';
  ctx.fillText(symbol, w / 2, 206);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createTileTexture(space) {
  const isCorner = space.id % 10 === 0;
  const w = 512;
  const h = isCorner ? 512 : 768;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // Crisp printed board paper background
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#FDFBF6');
  bg.addColorStop(1, '#EFEAD9');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Subtle dark-olive printed inner rule
  ctx.strokeStyle = '#C9BFA9';
  ctx.lineWidth = 10;
  ctx.strokeRect(6, 6, w - 12, h - 12);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (isCorner) {
    if (space.type === 'go') {
      ctx.fillStyle = '#C82828';
      ctx.font = '900 132px Inter, sans-serif';
      ctx.fillText('GO', w / 2, 185);
      ctx.fillStyle = '#18181B';
      ctx.font = '800 36px Inter, sans-serif';
      ctx.fillText('COLLECT $200', w / 2, 298);
      ctx.fillStyle = '#C82828';
      ctx.fillRect(105, 380, 225, 28);
      ctx.beginPath();
      ctx.moveTo(320, 348);
      ctx.lineTo(412, 394);
      ctx.lineTo(320, 440);
      ctx.closePath();
      ctx.fill();
    } else if (space.type === 'jail') {
      ctx.fillStyle = '#EA580C';
      ctx.fillRect(140, 40, 330, 330);
      ctx.strokeStyle = '#18181B';
      ctx.lineWidth = 14;
      for (let i = 0; i < 5; i++) {
        ctx.beginPath();
        ctx.moveTo(180 + i * 62, 50);
        ctx.lineTo(180 + i * 62, 360);
        ctx.stroke();
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '900 66px Inter, sans-serif';
      ctx.fillText('JAIL', 305, 205);
      ctx.fillStyle = '#18181B';
      ctx.font = '800 40px Inter, sans-serif';
      ctx.fillText('JUST VISITING', w / 2, 445);
    } else if (space.type === 'parking') {
      ctx.fillStyle = '#1D6B4A';
      ctx.font = '900 62px Inter, sans-serif';
      ctx.fillText('FREE', w / 2, 140);
      ctx.fillText('PARKING', w / 2, 218);
      ctx.font = '120px sans-serif';
      ctx.fillText('🚗', w / 2, 365);
    } else if (space.type === 'gotojail') {
      ctx.fillStyle = '#1D4ED8';
      ctx.font = '900 62px Inter, sans-serif';
      ctx.fillText('GO TO', w / 2, 132);
      ctx.fillText('JAIL', w / 2, 210);
      ctx.font = '120px sans-serif';
      ctx.fillText('🚓', w / 2, 360);
    }
  } else {
    if (space.type === 'property') {
      const groupColor = COLOR_GROUPS[space.group]?.hex || '#64748B';
      ctx.fillStyle = groupColor;
      ctx.fillRect(12, 12, w - 24, 174);
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.fillRect(12, 12, w - 24, 18);
      ctx.strokeStyle = '#18181B';
      ctx.lineWidth = 6;
      ctx.strokeRect(12, 12, w - 24, 174);
    }

    ctx.fillStyle = '#18181B';
    ctx.font = '800 43px Inter, sans-serif';
    const words = space.name.split(' ');
    const lines = [];
    let current = '';
    for (const word of words) {
      const test = current ? `${current} ${word}` : word;
      if (ctx.measureText(test).width > w - 64 && current) {
        lines.push(current);
        current = word;
      } else {
        current = test;
      }
    }
    if (current) lines.push(current);

    const startY = space.type === 'property' ? 286 : 190;
    lines.forEach((line, idx) => {
      ctx.fillText(line.toUpperCase(), w / 2, startY + idx * 54);
    });

    if (space.type === 'railroad') {
      ctx.font = '130px sans-serif';
      ctx.fillText('🚂', w / 2, 430);
    } else if (space.type === 'utility') {
      ctx.font = '130px sans-serif';
      ctx.fillText(space.name.includes('Electric') ? '⚡' : '💧', w / 2, 430);
    } else if (space.type === 'chance') {
      ctx.fillStyle = '#EA580C';
      ctx.font = '900 220px Inter, sans-serif';
      ctx.fillText('?', w / 2, 458);
    } else if (space.type === 'chest') {
      ctx.font = '148px sans-serif';
      ctx.fillText('📦', w / 2, 452);
    } else if (space.type === 'tax') {
      ctx.font = '128px sans-serif';
      ctx.fillText(space.amount >= 200 ? '🏛️' : '💍', w / 2, 430);
    }

    if (space.price) {
      ctx.fillStyle = '#18181B';
      ctx.font = '800 54px Inter, sans-serif';
      ctx.fillText(`$${space.price}`, w / 2, h - 84);
    } else if (space.amount) {
      ctx.fillStyle = '#C82828';
      ctx.font = '800 52px Inter, sans-serif';
      ctx.fillText(`PAY $${space.amount}`, w / 2, h - 84);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createCenterTexture() {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Rich tabletop baize green with soft vignette
  const grad = ctx.createRadialGradient(size / 2, size / 2, 80, size / 2, size / 2, size * 0.72);
  grad.addColorStop(0, '#1B5E42');
  grad.addColorStop(0.65, '#134631');
  grad.addColorStop(1, '#0C2F20');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Crisp ivory inner border lines
  ctx.strokeStyle = 'rgba(248, 245, 238, 0.28)';
  ctx.lineWidth = 6;
  ctx.strokeRect(36, 36, size - 72, size - 72);
  ctx.lineWidth = 2;
  ctx.strokeRect(52, 52, size - 104, size - 104);

  // Subtle compass circle in center
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, 230, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(248, 245, 238, 0.12)';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Printed card slot outlines for Community Chest (-2.2, -2.2) & Chance (+2.2, +2.2)
  const drawCardSlot = (cx, cy, label) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-Math.PI / 4);
    ctx.strokeStyle = 'rgba(248, 245, 238, 0.32)';
    ctx.setLineDash([12, 8]);
    ctx.lineWidth = 4;
    ctx.strokeRect(-115, -78, 230, 156);
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(248, 245, 238, 0.35)';
    ctx.font = '700 18px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(label, 0, 104);
    ctx.restore();
  };
  drawCardSlot(size * 0.26, size * 0.26, 'COMMUNITY CHEST');
  drawCardSlot(size * 0.74, size * 0.74, 'CHANCE');

  // Diagonal classic board stamp
  ctx.save();
  ctx.translate(size / 2, size / 2);
  ctx.rotate(-Math.PI / 4);

  ctx.fillStyle = '#C82828';
  ctx.beginPath();
  ctx.roundRect(-330, -76, 660, 152, 18);
  ctx.fill();
  ctx.strokeStyle = '#F8F5EE';
  ctx.lineWidth = 9;
  ctx.stroke();

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '900 86px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('MONOPOLU', 0, -6);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
  ctx.font = '800 22px Inter, sans-serif';
  ctx.fillText('3D TABLETOP EDITION', 0, 50);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createDieFaceTexture(value) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Warm ivory acrylic face with subtle radial shading
  const bg = ctx.createRadialGradient(size * 0.38, size * 0.35, 16, size / 2, size / 2, size * 0.75);
  bg.addColorStop(0, '#FFFFFF');
  bg.addColorStop(1, '#EAE3D2');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  const pipPositions = {
    1: [[0.5, 0.5]],
    2: [[0.28, 0.28], [0.72, 0.72]],
    3: [[0.28, 0.28], [0.5, 0.5], [0.72, 0.72]],
    4: [[0.28, 0.28], [0.72, 0.28], [0.28, 0.72], [0.72, 0.72]],
    5: [[0.28, 0.28], [0.72, 0.28], [0.5, 0.5], [0.28, 0.72], [0.72, 0.72]],
    6: [[0.28, 0.24], [0.72, 0.24], [0.28, 0.5], [0.72, 0.5], [0.28, 0.76], [0.72, 0.76]]
  };

  for (const [px, py] of pipPositions[value]) {
    const cx = px * size;
    const cy = py * size;
    const r = value === 1 ? 31 : 22;

    // Recessed rim highlight
    ctx.beginPath();
    ctx.arc(cx, cy + 2, r + 2, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.fill();

    // Glossy pip fill
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = value === 1 ? '#C82828' : '#18181B';
    ctx.fill();

    // Tiny specular dot inside pip
    ctx.beginPath();
    ctx.arc(cx - r * 0.28, cy - r * 0.28, r * 0.22, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function buildTokenMesh(tokenId, colorHex) {
  const group = new THREE.Group();
  const mainMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(colorHex),
    metalness: 0.62,
    roughness: 0.18,
    clearcoat: 0.65,
    clearcoatRoughness: 0.12
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xeab308,
    metalness: 0.92,
    roughness: 0.15
  });
  const silverMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    metalness: 0.88,
    roughness: 0.18
  });

  // Two-tier weighted pedestal base
  const baseLower = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.27, 0.052, 28), brassMat);
  baseLower.position.y = 0.026;
  baseLower.castShadow = true;
  group.add(baseLower);

  const baseUpper = new THREE.Mesh(new THREE.CylinderGeometry(0.195, 0.23, 0.048, 28), mainMat);
  baseUpper.position.y = 0.072;
  baseUpper.castShadow = true;
  group.add(baseUpper);

  if (tokenId === 'crown') {
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.195, 0.165, 0.17, 24), mainMat);
    band.position.y = 0.18;
    band.castShadow = true;
    group.add(band);

    const trim = new THREE.Mesh(new THREE.TorusGeometry(0.172, 0.018, 10, 24), brassMat);
    trim.rotation.x = Math.PI / 2;
    trim.position.y = 0.115;
    group.add(trim);

    const cushion = new THREE.Mesh(
      new THREE.SphereGeometry(0.15, 18, 12),
      new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.7 })
    );
    cushion.scale.set(1, 0.85, 1);
    cushion.position.y = 0.24;
    group.add(cushion);

    const orbTop = new THREE.Mesh(new THREE.SphereGeometry(0.042, 12, 12), brassMat);
    orbTop.position.y = 0.39;
    group.add(orbTop);

    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.22, 10), mainMat);
      spike.position.set(Math.cos(a) * 0.16, 0.35, Math.sin(a) * 0.16);
      spike.rotation.z = -Math.cos(a) * 0.18;
      spike.rotation.x = Math.sin(a) * 0.18;
      spike.castShadow = true;
      group.add(spike);

      const pearl = new THREE.Mesh(new THREE.SphereGeometry(0.032, 12, 12), silverMat);
      pearl.position.set(Math.cos(a) * 0.18, 0.46, Math.sin(a) * 0.18);
      group.add(pearl);

      const stud = new THREE.Mesh(new THREE.OctahedronGeometry(0.026, 0), brassMat);
      stud.position.set(Math.cos(a) * 0.185, 0.175, Math.sin(a) * 0.185);
      group.add(stud);
    }
  } else if (tokenId === 'car') {
    const chassis = new THREE.Mesh(new RoundedBoxGeometry(0.3, 0.11, 0.56, 3, 0.035), mainMat);
    chassis.position.y = 0.18;
    chassis.castShadow = true;
    group.add(chassis);

    const cabin = new THREE.Mesh(new RoundedBoxGeometry(0.22, 0.11, 0.24, 3, 0.03), new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      metalness: 0.7,
      roughness: 0.15
    }));
    cabin.position.set(0, 0.275, -0.02);
    cabin.castShadow = true;
    group.add(cabin);

    // Rear spoiler wing
    const spoiler = new THREE.Mesh(new THREE.BoxGeometry(0.31, 0.022, 0.08), brassMat);
    spoiler.position.set(0, 0.275, -0.24);
    group.add(spoiler);
    [-0.1, 0.1].forEach((sx) => {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.06, 0.035), brassMat);
      strut.position.set(sx, 0.24, -0.24);
      group.add(strut);
    });

    // Headlights
    const lightMat = new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xfacc15, emissiveIntensity: 1.2 });
    [-0.095, 0.095].forEach((hx) => {
      const hl = new THREE.Mesh(new THREE.SphereGeometry(0.026, 10, 10), lightMat);
      hl.position.set(hx, 0.19, 0.27);
      group.add(hl);
    });

    // Wheels with silver rims
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.75 });
    [[-0.16, 0.16], [0.16, 0.16], [-0.16, -0.16], [0.16, -0.16]].forEach(([wx, wz]) => {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.052, 16), tireMat);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(wx, 0.135, wz);
      wheel.castShadow = true;
      group.add(wheel);

      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.058, 12), silverMat);
      hub.rotation.z = Math.PI / 2;
      hub.position.set(wx, 0.135, wz);
      group.add(hub);
    });
  } else if (tokenId === 'tophat') {
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.035, 28), mainMat);
    brim.position.y = 0.115;
    brim.castShadow = true;
    group.add(brim);

    const ribbon = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.068, 28), brassMat);
    ribbon.position.y = 0.165;
    group.add(ribbon);

    const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.055, 0.02), silverMat);
    buckle.position.set(0, 0.165, 0.17);
    group.add(buckle);

    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.195, 0.16, 0.34, 28), mainMat);
    crown.position.y = 0.35;
    crown.castShadow = true;
    group.add(crown);

    const topRim = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.015, 8, 24), brassMat);
    topRim.rotation.x = Math.PI / 2;
    topRim.position.y = 0.515;
    group.add(topRim);
  } else if (tokenId === 'diamond') {
    // Fluted goblet stem + 4 claw prongs
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.055, 0.14, 14), brassMat);
    stem.position.y = 0.15;
    group.add(stem);

    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const prong = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.02, 0.2, 8), brassMat);
      prong.position.set(Math.cos(a) * 0.125, 0.28, Math.sin(a) * 0.125);
      prong.rotation.z = -Math.cos(a) * 0.35;
      prong.rotation.x = Math.sin(a) * 0.35;
      group.add(prong);
    }

    const gem = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.205, 0),
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(colorHex),
        metalness: 0.15,
        roughness: 0.05,
        clearcoat: 1.0,
        clearcoatRoughness: 0.05
      })
    );
    gem.position.y = 0.38;
    gem.scale.set(1, 1.32, 1);
    gem.castShadow = true;
    group.add(gem);
  } else if (tokenId === 'rocket') {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 0.32, 18), silverMat);
    body.position.y = 0.29;
    body.castShadow = true;
    group.add(body);

    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.102, 0.18, 18), mainMat);
    nose.position.y = 0.54;
    nose.castShadow = true;
    group.add(nose);

    const windowRing = new THREE.Mesh(new THREE.TorusGeometry(0.044, 0.012, 8, 16), brassMat);
    windowRing.position.set(0, 0.34, 0.118);
    group.add(windowRing);
    const windowGlass = new THREE.Mesh(
      new THREE.SphereGeometry(0.04, 12, 12),
      new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0284c7, emissiveIntensity: 0.9 })
    );
    windowGlass.position.set(0, 0.34, 0.108);
    group.add(windowGlass);

    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.16, 0.13), mainMat);
      fin.position.set(Math.sin(a) * 0.14, 0.18, Math.cos(a) * 0.14);
      fin.rotation.y = a;
      fin.castShadow = true;
      group.add(fin);
    }

    const flame = new THREE.Mesh(
      new THREE.ConeGeometry(0.075, 0.1, 12),
      new THREE.MeshStandardMaterial({ color: 0xf97316, emissive: 0xf59e0b, emissiveIntensity: 1.4 })
    );
    flame.rotation.x = Math.PI;
    flame.position.y = 0.11;
    group.add(flame);
  } else if (tokenId === 'ship') {
    const hull = new THREE.Mesh(new RoundedBoxGeometry(0.24, 0.11, 0.5, 3, 0.035), mainMat);
    hull.position.y = 0.145;
    hull.castShadow = true;
    group.add(hull);

    const cabin = new THREE.Mesh(new RoundedBoxGeometry(0.18, 0.08, 0.22, 2, 0.02), silverMat);
    cabin.position.set(0, 0.22, -0.05);
    group.add(cabin);

    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.02, 0.42, 10), brassMat);
    mast.position.set(0, 0.39, 0.02);
    group.add(mast);

    const sailMat = new THREE.MeshStandardMaterial({ color: 0xfaf6ee, roughness: 0.45, side: THREE.DoubleSide });
    const mainSail = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.32, 3), sailMat);
    mainSail.scale.set(0.22, 1, 1.1);
    mainSail.position.set(0, 0.39, -0.06);
    mainSail.rotation.y = Math.PI / 2;
    group.add(mainSail);

    const jib = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.24, 3), sailMat);
    jib.scale.set(0.18, 1, 0.9);
    jib.position.set(0, 0.33, 0.12);
    jib.rotation.y = -Math.PI / 2;
    group.add(jib);
  } else if (tokenId === 'trophy') {
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.065, 0.14, 16), brassMat);
    stem.position.y = 0.15;
    group.add(stem);

    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.085, 0.24, 22), mainMat);
    cup.position.y = 0.33;
    cup.castShadow = true;
    group.add(cup);

    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.172, 0.02, 10, 22), brassMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.45;
    group.add(rim);

    [-1, 1].forEach((side) => {
      const handle = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.018, 8, 16, Math.PI * 1.15), brassMat);
      handle.position.set(side * 0.155, 0.35, 0);
      handle.rotation.z = side > 0 ? -Math.PI / 2 : Math.PI / 2;
      group.add(handle);
    });
  } else {
    // Chess Knight
    const chest = new THREE.Mesh(new RoundedBoxGeometry(0.18, 0.24, 0.2, 3, 0.04), mainMat);
    chest.position.set(0, 0.21, -0.02);
    chest.castShadow = true;
    group.add(chest);

    const neck = new THREE.Mesh(new RoundedBoxGeometry(0.15, 0.22, 0.15, 3, 0.04), mainMat);
    neck.position.set(0, 0.35, 0.02);
    neck.rotation.x = 0.28;
    neck.castShadow = true;
    group.add(neck);

    const snout = new THREE.Mesh(new RoundedBoxGeometry(0.13, 0.12, 0.24, 3, 0.035), mainMat);
    snout.position.set(0, 0.42, 0.12);
    snout.rotation.x = 0.18;
    snout.castShadow = true;
    group.add(snout);

    const mane = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.28, 0.1), brassMat);
    mane.position.set(0, 0.34, -0.08);
    mane.rotation.x = 0.22;
    group.add(mane);

    [-0.048, 0.048].forEach((ex) => {
      const ear = new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.09, 6), brassMat);
      ear.position.set(ex, 0.51, 0.02);
      ear.rotation.x = 0.2;
      group.add(ear);
    });
  }

  return group;
}

function buildHouseMesh() {
  const g = new THREE.Group();
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.32, metalness: 0.1 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x14532d, roughness: 0.38, metalness: 0.12 });

  const body = new THREE.Mesh(new RoundedBoxGeometry(0.21, 0.17, 0.21, 2, 0.015), wallMat);
  body.position.y = 0.085;
  body.castShadow = true;
  g.add(body);

  // Warm lit windows
  const win = new THREE.Mesh(
    new THREE.BoxGeometry(0.22, 0.048, 0.11),
    new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xf59e0b, emissiveIntensity: 0.95 })
  );
  win.position.y = 0.095;
  g.add(win);

  const roof = new THREE.Mesh(new THREE.ConeGeometry(0.185, 0.14, 4), roofMat);
  roof.rotation.y = Math.PI / 4;
  roof.position.y = 0.23;
  roof.castShadow = true;
  g.add(roof);

  // Tiny brick chimney
  const chimney = new THREE.Mesh(
    new THREE.BoxGeometry(0.04, 0.09, 0.04),
    new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.6 })
  );
  chimney.position.set(0.055, 0.25, -0.04);
  g.add(chimney);

  return g;
}

function buildHotelMesh() {
  const g = new THREE.Group();
  const redMat = new THREE.MeshStandardMaterial({ color: 0xc82828, roughness: 0.25, metalness: 0.2 });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.2, metalness: 0.85 });

  // Lower podium
  const podium = new THREE.Mesh(new RoundedBoxGeometry(0.46, 0.14, 0.31, 2, 0.02), redMat);
  podium.position.y = 0.07;
  podium.castShadow = true;
  g.add(podium);

  // Upper Art Deco tower setback
  const tower = new THREE.Mesh(new RoundedBoxGeometry(0.36, 0.28, 0.25, 2, 0.02), redMat);
  tower.position.y = 0.26;
  tower.castShadow = true;
  g.add(tower);

  // Lit floor window bands
  [0.08, 0.19, 0.28, 0.36].forEach((wy, idx) => {
    const w = idx === 0 ? 0.47 : 0.37;
    const d = idx === 0 ? 0.23 : 0.19;
    const winBand = new THREE.Mesh(
      new THREE.BoxGeometry(w, 0.032, d),
      new THREE.MeshStandardMaterial({ color: 0xfef3c7, emissive: 0xfbbf24, emissiveIntensity: 1.15 })
    );
    winBand.position.y = wy;
    g.add(winBand);
  });

  const crown = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.05, 0.28), brassMat);
  crown.position.y = 0.42;
  crown.castShadow = true;
  g.add(crown);

  const spire = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.16, 8), brassMat);
  spire.position.y = 0.52;
  g.add(spire);
  return g;
}

function createSpeechBubbleTexture(text, accentColor = '#1d6b4a', senderName = '') {
  const canvas = document.createElement('canvas');
  canvas.width = 576;
  canvas.height = 192;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 576, 192);

  // Wrap message cleanly up to 2 lines (~64 chars)
  ctx.font = '700 28px Inter, sans-serif';
  const raw = String(text || '').trim();
  const words = raw.split(/\s+/);
  const lines = [];
  let curr = '';
  const maxW = 486;

  for (const word of words) {
    const candidate = curr ? `${curr} ${word}` : word;
    if (ctx.measureText(candidate).width > maxW && curr) {
      lines.push(curr);
      curr = word;
      if (lines.length === 2) break;
    } else {
      curr = candidate;
    }
  }
  if (curr && lines.length < 2) {
    lines.push(curr);
  } else if (curr && lines.length === 2) {
    lines[1] = `${lines[1].slice(0, 26)}…`;
  }

  const hasHeader = Boolean(senderName);
  const boxH = lines.length > 1 || hasHeader ? 136 : 98;
  const boxY = 152 - boxH;

  ctx.fillStyle = 'rgba(255, 253, 248, 0.98)';
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 6;

  ctx.beginPath();
  ctx.roundRect(24, boxY, 528, boxH, 28);
  ctx.fill();
  ctx.stroke();

  // Speech pointer
  ctx.beginPath();
  ctx.moveTo(268, 152);
  ctx.lineTo(288, 180);
  ctx.lineTo(308, 152);
  ctx.closePath();
  ctx.fill();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (hasHeader) {
    ctx.fillStyle = accentColor;
    ctx.font = '800 20px Inter, sans-serif';
    ctx.fillText(String(senderName).toUpperCase().slice(0, 18), 288, boxY + 26);
  }

  ctx.fillStyle = '#18181b';
  ctx.font = '700 28px Inter, sans-serif';
  const textStartY = hasHeader
    ? lines.length > 1
      ? boxY + 64
      : boxY + 80
    : lines.length > 1
    ? boxY + 46
    : boxY + boxH / 2;

  lines.forEach((line, idx) => {
    ctx.fillText(line, 288, textStartY + idx * 36);
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createOwnerPlaqueTexture(ownerName, colorHex, mortgaged) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 84;
  const ctx = canvas.getContext('2d');

  ctx.clearRect(0, 0, 256, 84);

  ctx.beginPath();
  ctx.roundRect(6, 8, 244, 68, 16);
  ctx.fillStyle = mortgaged ? 'rgba(51, 65, 85, 0.94)' : 'rgba(248, 245, 238, 0.96)';
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = mortgaged ? '#94a3b8' : colorHex;
  ctx.stroke();

  ctx.fillStyle = mortgaged ? '#94a3b8' : colorHex;
  ctx.fillRect(14, 14, 228, 10);

  const label = (ownerName || 'OWNER').toUpperCase().slice(0, 12);
  ctx.fillStyle = mortgaged ? '#e2e8f0' : '#18181b';
  ctx.font = '800 28px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 128, mortgaged ? 42 : 49);

  if (mortgaged) {
    ctx.fillStyle = '#fbbf24';
    ctx.font = '800 16px Inter, sans-serif';
    ctx.fillText('MORTGAGED', 128, 63);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createFloatingTextTexture(text, colorHex) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 112;
  const ctx = canvas.getContext('2d');

  ctx.clearRect(0, 0, 512, 112);

  ctx.fillStyle = 'rgba(24, 24, 27, 0.9)';
  ctx.strokeStyle = colorHex || '#10b981';
  ctx.lineWidth = 5;
  const h = 74;
  const y = 19;
  ctx.font = '800 34px Inter, sans-serif';
  const w = Math.min(456, Math.max(96, ctx.measureText(text.slice(0, 26)).width + 64));
  ctx.beginPath();
  ctx.roundRect(256 - w / 2, y, w, h, 36);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(text.slice(0, 26), 256, y + h / 2 + 1);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class BoardScene {
  constructor(container, { onTileSelect, onDiceGrab, onDiceRelease, onDiceImpact, onDiceRattle, onTokenStep } = {}) {
    this.container = container;
    this.onTileSelect = onTileSelect;
    this.onDiceGrab = onDiceGrab;
    this.onDiceRelease = onDiceRelease;
    this.onDiceImpact = onDiceImpact;
    this.onDiceRattle = onDiceRattle;
    this.onTokenStep = onTokenStep;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x13221c);
    this.scene.fog = new THREE.FogExp2(0x13221c, 0.015);

    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;

    this.camera = new THREE.PerspectiveCamera(lensFor(w / h), w / h, 0.1, 120);
    this.camera.position.set(0, 15.2, 14.4);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    container.appendChild(this.renderer.domElement);

    // Studio HDR reflections for realistic metallic tokens, brass trim, and beveled dice
    this.pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    const roomEnv = new RoomEnvironment();
    this.envRT = this.pmremGenerator.fromScene(roomEnv, 0.04);
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = 0.55;
    roomEnv.dispose();

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.maxPolarAngle = Math.PI / 2.22;
    this.controls.minDistance = 6.5;
    this.controls.maxDistance = 34;
    this.controls.target.set(0, 0, 0);
    // Once someone frames their own view, stop moving it for them
    this.controls.addEventListener('start', () => {
      if (!this.pressing) this.takeCamera(); // wheel zoom; a press only counts once it becomes a drag
    });

    this.tileMeshes = [];
    this.hoveredSpaceId = null;
    this.selectedSpaceId = null;
    this.selectionOutline = null;
    this.activeRing = null;

    this.ownershipMarkers = {};
    this.ownerSigns = {};
    this.buildingGroups = {};
    this.buildingPopAnims = [];
    this.tokenMeshes = {};
    this.tokenAnim = {};
    this.particles = [];
    this.ambientMotes = null;
    this.floatingTexts = [];
    this.cashBills = [];
    this.diceMeshes = [];
    this.diceShake = null;
    this.diceFlight = null;
    this.diceGrabbable = false;
    this.diceDrag = null;
    this.walk = null;
    this.lastGoTimestamp = null;
    this.lastRentTimestamp = null;
    this.renderedEdition = 'classic';
    this.themeId = 'casino';
    this.cinematicEnabled = true;
    this.cinematicReturnTimer = null;

    this.jailCage = null;
    this.jailTargetY = 2.5;
    this.jackpotProp = null;
    this.energyOrb = null;
    this.policeBeacon = null;

    this.cameraMode = 'overview';
    this.cameraGoalPos = null;
    this.cameraGoalTarget = null;
    this.userMovedCamera = false;
    this.reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    this.rightPanelOpen = false;
    this.activePlayerId = null;
    this.viewerId = null; // whose deeds lie nearest the camera
    this.hudInsets = { top: 0, bottom: 0 };
    this.freshBoard = true;
    this.deeds = new DeedTable(this.scene);

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.pointerDownPos = { x: 0, y: 0 };
    this.pressing = false;

    this.setupLights();
    this.buildEnvironment();
    this.buildBoard();
    this.buildLandmarks();
    this.buildDice();

    this.boundResize = this.onResize.bind(this);
    this.boundPointerDown = this.onPointerDown.bind(this);
    this.boundPointerUp = this.onPointerUp.bind(this);
    this.boundPointerCancel = this.onPointerCancel.bind(this);
    this.boundPointerMove = this.onPointerMove.bind(this);

    window.addEventListener('resize', this.boundResize);
    this.renderer.domElement.addEventListener('pointerdown', this.boundPointerDown, { capture: true });
    this.renderer.domElement.addEventListener('pointerup', this.boundPointerUp);
    this.renderer.domElement.addEventListener('pointercancel', this.boundPointerCancel);
    this.renderer.domElement.addEventListener('pointermove', this.boundPointerMove);

    this.clock = new THREE.Clock();
    this.disposed = false;
    this.animate();
  }

  setupLights() {
    this.ambientLight = new THREE.AmbientLight(0xfef3c7, 0.42);
    this.scene.add(this.ambientLight);

    this.hemiLight = new THREE.HemisphereLight(0xfffbeb, 0x102019, 0.65);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xfff7ed, 1.55);
    this.keyLight.position.set(10, 22, 12);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(2048, 2048);
    this.keyLight.shadow.camera.near = 2;
    this.keyLight.shadow.camera.far = 55;
    this.keyLight.shadow.camera.left = -11;
    this.keyLight.shadow.camera.right = 11;
    this.keyLight.shadow.camera.top = 11;
    this.keyLight.shadow.camera.bottom = -11;
    this.keyLight.shadow.bias = -0.0004;
    this.scene.add(this.keyLight);

    // Warm overhead pendant lamp spotlight over the board
    this.tableSpot = new THREE.SpotLight(0xffedd5, 2.2, 42, Math.PI / 3.2, 0.55, 1.1);
    this.tableSpot.position.set(0, 18, 0);
    this.scene.add(this.tableSpot);

    this.rimLight = new THREE.PointLight(0x34d399, 0.9, 34);
    this.rimLight.position.set(-12, 8, -10);
    this.scene.add(this.rimLight);

    this.goldGlow = new THREE.PointLight(0xf59e0b, 0.85, 28);
    this.goldGlow.position.set(8, 7, -8);
    this.scene.add(this.goldGlow);
  }

  buildEnvironment() {
    // Rich walnut wood game table so there's warm texture behind the side panels instead of pitch black
    this.tableMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(24, 25.5, 1.1, 72),
      new THREE.MeshStandardMaterial({
        map: createWoodTableTexture(),
        roughness: 0.52,
        metalness: 0.08
      })
    );
    this.tableMesh.position.y = -0.88;
    this.tableMesh.receiveShadow = true;
    this.scene.add(this.tableMesh);

    // Outer cushioned table rim
    this.tableRim = new THREE.Mesh(
      new THREE.TorusGeometry(23.8, 0.55, 16, 72),
      new THREE.MeshStandardMaterial({ color: 0x23140c, roughness: 0.42, metalness: 0.15 })
    );
    this.tableRim.rotation.x = Math.PI / 2;
    this.tableRim.position.y = -0.36;
    this.scene.add(this.tableRim);

    // Inlaid brass ring around the board
    this.ringMesh = new THREE.Mesh(
      new THREE.RingGeometry(10.1, 10.28, 72),
      new THREE.MeshStandardMaterial({
        color: 0xd4af37,
        metalness: 0.85,
        roughness: 0.25,
        side: THREE.DoubleSide
      })
    );
    this.ringMesh.rotation.x = -Math.PI / 2;
    this.ringMesh.position.y = -0.325;
    this.scene.add(this.ringMesh);

    // Decorative poker/banker chip stacks at 4 table corners
    const chipColors = [0xc82828, 0x1d6b4a, 0x1d5fa7, 0xd97706];
    [
      [-8.3, 8.3],
      [8.3, 8.3],
      [-8.3, -8.3],
      [8.3, -8.3]
    ].forEach(([cx, cz], idx) => {
      const tray = new THREE.Group();
      const mat = new THREE.MeshStandardMaterial({
        color: chipColors[idx],
        roughness: 0.35,
        metalness: 0.2
      });
      for (let c = 0; c < 5; c++) {
        const chip = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.055, 24), mat);
        chip.position.set((c % 2) * 0.03, -0.3 + c * 0.058, 0);
        chip.castShadow = true;
        tray.add(chip);
      }
      tray.position.set(cx, 0, cz);
      this.scene.add(tray);
    });

    // Subtle floating ambient dust motes in the warm spotlight
    const moteCount = 56;
    const moteGeo = new THREE.BufferGeometry();
    const positions = new Float32Array(moteCount * 3);
    for (let i = 0; i < moteCount; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 22;
      positions[i * 3 + 1] = 0.6 + Math.random() * 8.5;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 22;
    }
    moteGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const moteMat = new THREE.PointsMaterial({
      color: 0xfef3c7,
      size: 0.075,
      transparent: true,
      opacity: 0.38
    });
    this.ambientMotes = new THREE.Points(moteGeo, moteMat);
    this.scene.add(this.ambientMotes);
  }

  setTheme(themeId) {
    this.themeId = themeId;
    if (themeId === 'neon') {
      this.scene.background = new THREE.Color(0x060417);
      this.scene.fog.color.set(0x060417);
      this.ambientLight.color.set(0x818cf8);
      this.ambientLight.intensity = 0.45;
      this.keyLight.color.set(0xc084fc);
      this.keyLight.intensity = 1.15;
      this.rimLight.color.set(0x22d3ee);
      this.rimLight.intensity = 2.4;
      this.goldGlow.color.set(0xf43f5e);
      this.goldGlow.intensity = 1.6;
      this.tableMesh.material.color.set(0x312e81);
      this.ringMesh.material.color.set(0x22d3ee);
    } else if (themeId === 'daylight') {
      this.scene.background = new THREE.Color(0xdcebe3);
      this.scene.fog.color.set(0xdcebe3);
      this.ambientLight.color.set(0xffffff);
      this.ambientLight.intensity = 0.95;
      this.keyLight.color.set(0xfffbeb);
      this.keyLight.intensity = 1.8;
      this.rimLight.color.set(0x34d399);
      this.rimLight.intensity = 0.6;
      this.goldGlow.color.set(0xfef3c7);
      this.goldGlow.intensity = 0.5;
      this.tableMesh.material.color.set(0xd6c7b2);
      this.ringMesh.material.color.set(0xb45309);
    } else {
      this.scene.background = new THREE.Color(0x13221c);
      this.scene.fog.color.set(0x13221c);
      this.ambientLight.color.set(0xfef3c7);
      this.ambientLight.intensity = 0.42;
      this.keyLight.color.set(0xfff7ed);
      this.keyLight.intensity = 1.55;
      this.rimLight.color.set(0x34d399);
      this.rimLight.intensity = 0.9;
      this.goldGlow.color.set(0xf59e0b);
      this.goldGlow.intensity = 0.85;
      this.tableMesh.material.color.set(0xffffff);
      this.ringMesh.material.color.set(0xd4af37);
    }
  }

  buildBoard() {
    // Two-tier solid wood board frame with brass trim
    const outerFrame = new THREE.Mesh(
      new RoundedBoxGeometry(BOARD_TOTAL + 1.05, 0.56, BOARD_TOTAL + 1.05, 4, 0.08),
      new THREE.MeshStandardMaterial({ color: 0x2a170e, roughness: 0.36, metalness: 0.18 })
    );
    outerFrame.position.y = -0.28;
    outerFrame.receiveShadow = true;
    outerFrame.castShadow = true;
    this.scene.add(outerFrame);

    const brassTrim = new THREE.Mesh(
      new RoundedBoxGeometry(BOARD_TOTAL + 0.32, 0.1, BOARD_TOTAL + 0.32, 3, 0.03),
      new THREE.MeshStandardMaterial({ color: 0xd4af37, roughness: 0.22, metalness: 0.88 })
    );
    brassTrim.position.y = -0.01;
    this.scene.add(brassTrim);

    // Recessed center baize felt
    const centerMesh = new THREE.Mesh(
      new THREE.BoxGeometry(INNER, 0.09, INNER),
      new THREE.MeshStandardMaterial({
        map: createCenterTexture(),
        roughness: 0.84,
        metalness: 0.04
      })
    );
    centerMesh.position.y = 0.025;
    centerMesh.receiveShadow = true;
    this.scene.add(centerMesh);

    // 3D Stacked Card Decks with printed top art & brass card trays
    const makeCardStack = (title, symbol, bgHex, accentHex, x, z) => {
      const holder = new THREE.Group();
      const tray = new THREE.Mesh(
        new RoundedBoxGeometry(1.86, 0.06, 1.24, 2, 0.02),
        new THREE.MeshStandardMaterial({ color: 0xd4af37, metalness: 0.82, roughness: 0.24 })
      );
      tray.position.y = 0.03;
      tray.castShadow = true;
      holder.add(tray);

      const paperSide = new THREE.MeshStandardMaterial({ color: 0xf5f0e1, roughness: 0.7 });
      const topCard = new THREE.MeshStandardMaterial({
        map: createCardDeckTexture(title, symbol, bgHex, accentHex),
        roughness: 0.38,
        metalness: 0.05
      });

      const stack = new THREE.Mesh(
        new BoxOrRoundedCard(),
        [paperSide, paperSide, topCard, paperSide, paperSide, paperSide]
      );
      stack.position.y = 0.16;
      stack.castShadow = true;
      stack.receiveShadow = true;
      holder.add(stack);

      holder.position.set(x, 0.07, z);
      holder.rotation.y = Math.PI / 4;
      this.scene.add(holder);
    };

    function BoxOrRoundedCard() {
      return new THREE.BoxGeometry(1.72, 0.22, 1.12);
    }

    makeCardStack('CHANCE', '?', '#ea580c', '#fef08a', 2.22, 2.22);
    makeCardStack('CHEST', '★', '#0284c7', '#bae6fd', -2.22, -2.22);

    // 40 Board Tiles with hover elevation support
    const sideMat = new THREE.MeshStandardMaterial({ color: 0xe5dcc8, roughness: 0.55 });
    BOARD_SPACES.forEach((space) => {
      const layout = getSpaceLayout(space.id);
      const topMat = new THREE.MeshStandardMaterial({
        map: createTileTexture(space),
        roughness: 0.42,
        metalness: 0.04
      });

      const geo = new THREE.BoxGeometry(layout.width - 0.025, 0.15, layout.depth - 0.025);
      const mesh = new THREE.Mesh(geo, [sideMat, sideMat, topMat, sideMat, sideMat, sideMat]);
      mesh.position.set(layout.x, 0.075, layout.z);
      mesh.rotation.y = layout.rotY;
      mesh.receiveShadow = true;
      mesh.castShadow = true;
      mesh.userData = { spaceId: space.id, baseY: 0.075 };
      this.scene.add(mesh);
      this.tileMeshes.push(mesh);

      if (space.type === 'property' || space.type === 'railroad' || space.type === 'utility') {
        const marker = new THREE.Mesh(
          new RoundedBoxGeometry(layout.width * 0.8, 0.1, 0.13, 2, 0.02),
          new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x000000, metalness: 0.45, roughness: 0.25 })
        );
        marker.visible = false;
        const localZ = layout.depth / 2 + 0.085;
        const cos = Math.cos(layout.rotY);
        const sin = Math.sin(layout.rotY);
        marker.position.set(layout.x + sin * localZ, 0.14, layout.z + cos * localZ);
        marker.rotation.y = layout.rotY;
        marker.castShadow = true;
        this.scene.add(marker);
        this.ownershipMarkers[space.id] = marker;

        const signMat = new THREE.SpriteMaterial({ transparent: true, depthTest: false });
        const sign = new THREE.Sprite(signMat);
        sign.visible = false;
        sign.scale.set(1.08, 0.35, 1);
        const signZ = layout.depth / 2 + 0.16;
        sign.position.set(layout.x + sin * signZ, 0.48, layout.z + cos * signZ);
        sign.renderOrder = 10;
        this.scene.add(sign);
        this.ownerSigns[space.id] = { sprite: sign, key: '' };

        const bGroup = new THREE.Group();
        bGroup.position.set(layout.x, 0.15, layout.z);
        bGroup.rotation.y = layout.rotY;
        this.scene.add(bGroup);
        this.buildingGroups[space.id] = { group: bGroup, count: 0 };
      }
    });

    // 3D Tile Selection Highlight Frame
    this.selectionOutline = new THREE.Mesh(
      new THREE.BoxGeometry(1.04, 0.05, 1.72),
      new THREE.MeshStandardMaterial({
        color: 0x10b981,
        emissive: 0x10b981,
        emissiveIntensity: 0.85,
        transparent: true,
        opacity: 0.82
      })
    );
    this.selectionOutline.visible = false;
    this.scene.add(this.selectionOutline);

    // Active Player 3D Spotlight Ring on the board
    this.activeRing = new THREE.Mesh(
      new THREE.RingGeometry(0.31, 0.41, 32),
      new THREE.MeshBasicMaterial({
        color: 0xfacc15,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide
      })
    );
    this.activeRing.rotation.x = -Math.PI / 2;
    this.activeRing.visible = false;
    this.scene.add(this.activeRing);
  }

  setSelectedSpace(spaceId) {
    this.selectedSpaceId = spaceId;
    this.deeds.hold(spaceId ?? null, this.reducedMotion);
    if (spaceId === null || spaceId === undefined) {
      if (this.selectionOutline) this.selectionOutline.visible = false;
      return;
    }
    const layout = getSpaceLayout(spaceId);
    if (this.selectionOutline) {
      this.selectionOutline.geometry.dispose();
      this.selectionOutline.geometry = new THREE.BoxGeometry(layout.width + 0.05, 0.06, layout.depth + 0.05);
      this.selectionOutline.position.set(layout.x, 0.17, layout.z);
      this.selectionOutline.rotation.y = layout.rotY;
      this.selectionOutline.visible = true;
    }
  }

  buildLandmarks() {
    // 1. Miniature 3D Steam Locomotives on Railroads (5, 15, 25, 35)
    const darkIron = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.78, roughness: 0.26 });
    const brassMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, metalness: 0.88, roughness: 0.18 });

    [5, 15, 25, 35].forEach((rrId) => {
      const layout = getSpaceLayout(rrId);
      const loco = new THREE.Group();
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.08, 0.2), darkIron);
      base.position.y = 0.05;
      loco.add(base);
      const boiler = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.28, 14), darkIron);
      boiler.rotation.z = Math.PI / 2;
      boiler.position.set(0.05, 0.13, 0);
      loco.add(boiler);
      const cabin = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.18, 0.18), brassMat);
      cabin.position.set(-0.13, 0.16, 0);
      loco.add(cabin);
      const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.025, 0.12, 10), brassMat);
      stack.position.set(0.13, 0.22, 0);
      loco.add(stack);

      const innerOffset = -TILE_L / 2 + 0.22;
      const cos = Math.cos(layout.rotY);
      const sin = Math.sin(layout.rotY);
      loco.position.set(layout.x + sin * innerOffset, 0.15, layout.z + cos * innerOffset);
      loco.rotation.y = layout.rotY;
      this.scene.add(loco);
    });

    // 2. Electric Utility 3D Tesla Energy Tower (space 12)
    {
      const layout = getSpaceLayout(12);
      const tower = new THREE.Group();
      const pylon = new THREE.Mesh(
        new THREE.ConeGeometry(0.14, 0.42, 4),
        new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.72, roughness: 0.25 })
      );
      pylon.position.y = 0.21;
      tower.add(pylon);
      const orb = new THREE.Mesh(
        new THREE.SphereGeometry(0.078, 16, 16),
        new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x38bdf8, emissiveIntensity: 1.5 })
      );
      orb.position.y = 0.45;
      tower.add(orb);
      this.energyOrb = orb;

      const innerOffset = -TILE_L / 2 + 0.22;
      tower.position.set(
        layout.x + Math.sin(layout.rotY) * innerOffset,
        0.15,
        layout.z + Math.cos(layout.rotY) * innerOffset
      );
      this.scene.add(tower);
    }

    // 3. Water Utility 3D Water Tower (space 28)
    {
      const layout = getSpaceLayout(28);
      const wt = new THREE.Group();
      const legs = new THREE.Mesh(
        new THREE.CylinderGeometry(0.07, 0.12, 0.26, 6),
        new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.6, roughness: 0.35 })
      );
      legs.position.y = 0.13;
      wt.add(legs);
      const tank = new THREE.Mesh(
        new THREE.CylinderGeometry(0.15, 0.14, 0.18, 16),
        new THREE.MeshStandardMaterial({ color: 0x0284c7, metalness: 0.45, roughness: 0.25 })
      );
      tank.position.y = 0.32;
      wt.add(tank);
      const cap = new THREE.Mesh(
        new THREE.ConeGeometry(0.16, 0.1, 16),
        new THREE.MeshStandardMaterial({ color: 0x38bdf8, metalness: 0.5, roughness: 0.25 })
      );
      cap.position.y = 0.46;
      wt.add(cap);

      const innerOffset = -TILE_L / 2 + 0.22;
      wt.position.set(
        layout.x + Math.sin(layout.rotY) * innerOffset,
        0.15,
        layout.z + Math.cos(layout.rotY) * innerOffset
      );
      this.scene.add(wt);
    }

    // 4. 3D Iron Jail Cage (space 10)
    {
      const jailLayout = getSpaceLayout(10);
      const cage = new THREE.Group();
      const barMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.85, roughness: 0.22 });
      const roof = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.06, 0.92), barMat);
      roof.position.y = 0.68;
      cage.add(roof);

      const coords = [-0.42, -0.14, 0.14, 0.42];
      coords.forEach((c) => {
        [
          [c, -0.42],
          [c, 0.42],
          [-0.42, c],
          [0.42, c]
        ].forEach(([bx, bz]) => {
          const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.68, 8), barMat);
          bar.position.set(bx, 0.34, bz);
          cage.add(bar);
        });
      });

      cage.position.set(jailLayout.x, 3.2, jailLayout.z);
      cage.visible = false;
      this.jailCage = cage;
      this.scene.add(cage);
    }

    // 5. Free Parking 3D Spinning Golden Jackpot Trophy (space 20)
    {
      const fpLayout = getSpaceLayout(20);
      const jp = new THREE.Group();
      const gold = new THREE.MeshStandardMaterial({
        color: 0xfacc15,
        emissive: 0xb45309,
        emissiveIntensity: 0.3,
        metalness: 0.9,
        roughness: 0.15
      });
      for (let i = 0; i < 3; i++) {
        const coin = new THREE.Mesh(new THREE.CylinderGeometry(0.2 - i * 0.03, 0.2 - i * 0.03, 0.05, 22), gold);
        coin.position.y = 0.03 + i * 0.055;
        jp.add(coin);
      }
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), gold);
      gem.position.y = 0.34;
      jp.add(gem);
      jp.position.set(fpLayout.x + 0.32, 0.15, fpLayout.z + 0.32);
      this.jackpotProp = jp;
      this.scene.add(jp);
    }

    // 6. Go To Jail Corner Police Siren Beacon (space 30)
    {
      const gtj = getSpaceLayout(30);
      const siren = new THREE.Group();
      const ped = new THREE.Mesh(
        new THREE.CylinderGeometry(0.12, 0.15, 0.12, 16),
        new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.7, roughness: 0.3 })
      );
      ped.position.y = 0.06;
      siren.add(ped);

      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(0.1, 16, 12),
        new THREE.MeshStandardMaterial({
          color: 0xef4444,
          emissive: 0xef4444,
          emissiveIntensity: 1.1,
          roughness: 0.15
        })
      );
      dome.position.y = 0.16;
      siren.add(dome);
      this.policeBeacon = dome;

      siren.position.set(gtj.x + 0.45, 0.15, gtj.z - 0.45);
      this.scene.add(siren);
    }
  }

  refreshTileTextures() {
    this.tileMeshes.forEach((mesh) => {
      const spaceId = mesh.userData.spaceId;
      const space = BOARD_SPACES[spaceId];
      if (!space) return;
      const topMat = mesh.material[2];
      if (topMat.map) topMat.map.dispose();
      topMat.map = createTileTexture(space);
      topMat.needsUpdate = true;
    });
    this.deeds.reprint();
  }

  spawnSpeechBubble(playerId, text, senderName = '', accentColor = '#1d6b4a') {
    // Messages from the shared screen have no token, so they rise from the middle of the board
    const from = this.tokenMeshes[playerId]?.position ?? new THREE.Vector3();
    const tex = createSpeechBubbleTexture(text, accentColor, senderName);
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    const sprite = new THREE.Sprite(mat);
    sprite.position.set(from.x, from.y + 1.45, from.z);
    sprite.scale.set(3.3, 1.1, 1);
    sprite.renderOrder = 30;
    this.scene.add(sprite);
    this.floatingTexts.push({
      sprite,
      age: 0,
      life: 4.0,
      startY: from.y + 1.45,
      followPlayerId: playerId
    });
  }

  triggerCashFlight(fromSpaceId, toSpaceId, amount = 50) {
    const fromL = getSpaceLayout(fromSpaceId);
    const toL = getSpaceLayout(toSpaceId);
    const start = new THREE.Vector3(fromL.x, 0.45, fromL.z);
    const end = new THREE.Vector3(toL.x, 0.55, toL.z);
    const billCount = Math.min(12, Math.max(5, Math.ceil(amount / 40)));
    const billGeo = new THREE.BoxGeometry(0.32, 0.015, 0.16);
    const billMat = new THREE.MeshStandardMaterial({
      color: 0x22c55e,
      emissive: 0x15803d,
      emissiveIntensity: 0.4,
      roughness: 0.4
    });

    for (let i = 0; i < billCount; i++) {
      const mesh = new THREE.Mesh(billGeo, billMat);
      mesh.position.copy(start);
      this.scene.add(mesh);
      this.cashBills.push({
        mesh,
        start: start.clone(),
        end: end.clone(),
        delay: i * 0.07,
        age: 0,
        duration: 0.95
      });
    }

    this.spawnFloatingText(end.x, 1.5, end.z, `+$${amount} Rent!`, '#22c55e');
    if (amount >= 150) {
      this.triggerCinematicFocus(end.x, end.z);
    }
  }

  triggerCinematicFocus(x, z) {
    if (!this.canDirectCamera()) return;
    if (this.cinematicReturnTimer) clearTimeout(this.cinematicReturnTimer);
    this.cameraGoalPos = new THREE.Vector3(x * 0.65, 8.2, z * 0.65 + 6.2);
    this.cameraGoalTarget = new THREE.Vector3(x, 0.3, z);
    this.cinematicReturnTimer = setTimeout(() => {
      if (!this.disposed && this.canDirectCamera()) this.setCameraMode('overview');
    }, 1800);
  }

  buildDice() {
    const faceOrder = [3, 4, 1, 6, 2, 5];
    const materials = faceOrder.map(
      (val) =>
        new THREE.MeshPhysicalMaterial({
          map: createDieFaceTexture(val),
          roughness: 0.16,
          metalness: 0.04,
          clearcoat: 0.85,
          clearcoatRoughness: 0.12
        })
    );

    const roundedGeo = new RoundedBoxGeometry(DIE_SIZE, DIE_SIZE, DIE_SIZE, 4, 0.11);
    for (let i = 0; i < 2; i++) {
      const die = new THREE.Mesh(roundedGeo, materials);
      die.position.set(i === 0 ? -0.62 : 0.62, DIE_REST_Y, 0);
      die.castShadow = true;
      die.receiveShadow = true;
      this.scene.add(die);
      this.diceMeshes.push(die);
    }
  }

  /** Pick the dice up and rattle them until throwDice() or dropDice(). */
  startShake() {
    if (this.diceFlight) return;
    if (this.diceShake) {
      this.diceShake.expires = performance.now() + SHAKE_TIMEOUT_MS;
      return;
    }
    this.diceShake = {
      started: performance.now(),
      expires: performance.now() + SHAKE_TIMEOUT_MS,
      hand: HAND_HOME.clone(),
      target: HAND_HOME.clone(),
      energy: 0.55,
      nextRattle: 0.2,
      home: this.diceMeshes.map((d) => ({ position: d.position.clone(), quaternion: d.quaternion.clone() })),
      spin: this.diceMeshes.map(() => new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize())
    };
    this.focusDice();
  }

  /** Put the dice back down without rolling. */
  dropDice() {
    if (!this.diceShake) return;
    const { home } = this.diceShake;
    this.diceShake = null;
    this.diceMeshes.forEach((die, i) => {
      die.position.copy(home[i].position);
      die.quaternion.copy(home[i].quaternion);
    });
    this.releaseCamera(0);
  }

  /** Where the dice are being held, so the throw starts from the hand. */
  getHand() {
    const hand = this.diceShake?.hand || HAND_HOME;
    return { x: hand.x, z: hand.z };
  }

  /** Shake (at least briefly), throw, and resolve once both dice lie still. */
  async throwDice(spec, values) {
    this.startShake();
    const wait = MIN_SHAKE_MS - (performance.now() - (this.diceShake?.started ?? 0));
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    if (this.disposed || !this.diceShake) return; // put down while waiting (left the game)

    const plan = planThrow(spec, values);
    const { diceMeshes } = this;
    this.diceShake = null;
    await new Promise((resolve) => {
      this.diceFlight = {
        plan,
        started: performance.now(),
        nextImpact: 0,
        from: diceMeshes.map((d) => ({ position: d.position.clone(), quaternion: d.quaternion.clone() })),
        // Background tabs stop drawing frames; the game still has to move on
        fallback: setTimeout(() => this.finishThrow(), plan.duration * 1000 + 250),
        resolve
      };
    });
  }

  finishThrow() {
    const flight = this.diceFlight;
    if (!flight) return;
    clearTimeout(flight.fallback);
    this.diceMeshes.forEach((die, i) => flight.plan.sample(i, flight.plan.duration, die));
    this.diceFlight = null;
    flight.resolve();
  }

  announceRoll(text) {
    const mid = this.diceMeshes[0].position.clone().add(this.diceMeshes[1].position).multiplyScalar(0.5);
    this.spawnFloatingText(mid.x, 1.1, mid.z, text, '#1d6b4a');
  }

  updateDice(dt) {
    const now = performance.now();
    if (this.diceShake) {
      const shake = this.diceShake;
      if (now > shake.expires) {
        this.dropDice();
        return;
      }
      const before = shake.hand.clone();
      shake.hand.lerp(shake.target, 1 - Math.exp(-dt * 14));
      const handSpeed = before.distanceTo(shake.hand) / Math.max(dt, 0.001);
      const held = (now - shake.started) / 1000;
      const goal = this.diceDrag ? Math.min(1, 0.25 + handSpeed / 9) : Math.min(1, 0.5 + held * 0.4);
      shake.energy += (goal - shake.energy) * Math.min(1, dt * 6);

      const gather = 1 - Math.exp(-dt * 16);
      this.diceMeshes.forEach((die, i) => {
        const phase = held * (17 + i * 3.1);
        const side = i === 0 ? -1 : 1;
        const jolt = shake.energy * 0.16;
        die.position.lerp(
          new THREE.Vector3(
            shake.hand.x + side * 0.5 + Math.sin(phase * 1.13) * jolt * 0.5,
            shake.hand.y + Math.sin(phase + i * 2.2) * jolt * 1.5,
            shake.hand.z + Math.cos(phase * 0.87 + i) * jolt
          ),
          gather
        );
        die.rotateOnWorldAxis(shake.spin[i], dt * (4 + shake.energy * 13));
      });

      shake.nextRattle -= dt;
      if (shake.nextRattle <= 0) {
        this.onDiceRattle?.(shake.energy);
        shake.nextRattle = (0.05 + Math.random() * 0.07) / (0.35 + shake.energy);
        shake.spin.forEach((axis) => axis.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize());
      }
      return;
    }

    const flight = this.diceFlight;
    if (!flight) return;
    const t = (now - flight.started) / 1000;
    const { plan } = flight;
    while (flight.nextImpact < plan.impacts.length && plan.impacts[flight.nextImpact].t <= t) {
      const hit = plan.impacts[flight.nextImpact++];
      if (t - hit.t < 0.15) this.onDiceImpact?.(hit);
    }
    if (t >= plan.duration) {
      this.finishThrow();
      return;
    }
    // Leave the hand from wherever the shake had the dice
    const blend = Math.min(1, t / 0.1);
    this.diceMeshes.forEach((die, i) => {
      plan.sample(i, t, die);
      if (blend < 1) {
        die.position.lerpVectors(flight.from[i].position, die.position.clone(), blend);
        die.quaternion.slerpQuaternions(flight.from[i].quaternion, die.quaternion.clone(), blend);
      }
    });
  }

  spawnFloatingText(x, y, z, text, colorHex = '#10b981') {
    const tex = createFloatingTextTexture(text, colorHex);
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    const sprite = new THREE.Sprite(mat);
    sprite.position.set(x, y, z);
    sprite.scale.set(2.8, 0.62, 1);
    sprite.renderOrder = 25;
    this.scene.add(sprite);
    this.floatingTexts.push({ sprite, age: 0, life: 2.0, startY: y });
  }

  spawnParticles(x, y, z, colorHex = 0xfacc15, count = 18) {
    const geo = new THREE.SphereGeometry(0.055, 6, 6);
    const mat = new THREE.MeshBasicMaterial({ color: colorHex });
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, y, z);
      const angle = Math.random() * Math.PI * 2;
      const speed = 1.2 + Math.random() * 2.4;
      this.scene.add(mesh);
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(Math.cos(angle) * speed, 2.5 + Math.random() * 2.5, Math.sin(angle) * speed),
        life: 0.75 + Math.random() * 0.35,
        age: 0
      });
    }
  }

  getTokenWorldPos(spaceId, slotIndex = 0) {
    const layout = getSpaceLayout(spaceId);
    // Support up to 8 players cleanly without overlapping
    const offsets = [
      [-0.28, 0.32],
      [0.28, 0.32],
      [-0.28, 0.04],
      [0.28, 0.04],
      [-0.28, -0.24],
      [0.28, -0.24],
      [-0.12, 0.46],
      [0.12, 0.46]
    ];
    const [ox, oz] = offsets[slotIndex % offsets.length];
    const cos = Math.cos(layout.rotY);
    const sin = Math.sin(layout.rotY);
    return new THREE.Vector3(
      layout.x + ox * cos + oz * sin,
      0.15,
      layout.z - ox * sin + oz * cos
    );
  }

  syncState(gameState) {
    if (!gameState) return;
    if (gameState.edition && gameState.edition !== this.renderedEdition) {
      this.renderedEdition = gameState.edition;
      this.refreshTileTextures();
    }
    const active = gameState.players[gameState.currentPlayerIndex];
    this.activePlayerId = active?.id || null;
    if (this.activeRing && active) {
      this.activeRing.material.color.set(active.color || '#facc15');
    }

    const someoneJailed = gameState.players.some((p) => !p.bankrupt && p.inJail);
    if (this.jailCage) {
      if (someoneJailed) {
        this.jailCage.visible = true;
        this.jailTargetY = 0.13;
      } else {
        this.jailTargetY = 3.2;
      }
    }
    if (this.jackpotProp) {
      this.jackpotProp.visible = Boolean(gameState.freeParkingJackpot && gameState.freeParkingPool > 0);
      const s = Math.min(1.65, 0.8 + (gameState.freeParkingPool || 0) / 500);
      this.jackpotProp.scale.setScalar(s);
    }

    // 1. Sync Tokens
    const presentIds = new Set();
    gameState.players.forEach((player, idx) => {
      presentIds.add(player.id);
      let mesh = this.tokenMeshes[player.id];
      if (!mesh) {
        mesh = buildTokenMesh(player.tokenId, player.color);
        const pos = this.getTokenWorldPos(player.position, idx);
        mesh.position.copy(pos);
        mesh.userData = { currentSpace: player.position, slotIndex: idx };
        this.scene.add(mesh);
        this.tokenMeshes[player.id] = mesh;
      }
      mesh.visible = !player.bankrupt;

      // Normally already walked here by walkTokens(); this only catches direct state jumps
      if (mesh.userData.currentSpace !== player.position) {
        mesh.userData.currentSpace = player.position;
        mesh.position.copy(this.getTokenWorldPos(player.position, idx));
      }
    });

    Object.keys(this.tokenMeshes).forEach((id) => {
      if (!presentIds.has(id)) {
        this.scene.remove(this.tokenMeshes[id]);
        delete this.tokenMeshes[id];
      }
    });

    // 2. Sync Ownership Markers, 3D Owner Nameplates & Elastic 3D Buildings
    Object.entries(gameState.properties).forEach(([spaceIdStr, prop]) => {
      const spaceId = Number(spaceIdStr);
      const marker = this.ownershipMarkers[spaceId];
      const signEntry = this.ownerSigns[spaceId];
      const layout = getSpaceLayout(spaceId);

      if (marker) {
        if (prop.ownerId) {
          const owner = gameState.players.find((p) => p.id === prop.ownerId);
          marker.visible = true;
          marker.material.color.set(owner?.color || '#ffffff');
          marker.material.emissive.set(prop.mortgaged ? '#000000' : owner?.color || '#000000');
          marker.material.emissiveIntensity = prop.mortgaged ? 0 : 0.35;
          marker.material.opacity = prop.mortgaged ? 0.35 : 1;
          marker.material.transparent = prop.mortgaged;

          if (signEntry) {
            const ownerName = owner?.name || 'Owner';
            const ownerColor = owner?.color || '#10b981';
            const key = `${ownerName}|${ownerColor}|${prop.mortgaged ? 1 : 0}`;
            if (signEntry.key !== key) {
              const prevHadOwner = Boolean(signEntry.key);
              if (signEntry.sprite.material.map) {
                signEntry.sprite.material.map.dispose();
              }
              signEntry.sprite.material.map = createOwnerPlaqueTexture(ownerName, ownerColor, prop.mortgaged);
              signEntry.sprite.material.needsUpdate = true;
              const prevOwner = signEntry.key.split('|')[0];
              signEntry.key = key;

              if (!prevHadOwner) {
                this.spawnFloatingText(layout.x, 1.35, layout.z, `${ownerName} bought!`, ownerColor);
                this.spawnParticles(layout.x, 0.45, layout.z, ownerColor, 20);
              } else if (prevOwner && prevOwner !== ownerName) {
                this.spawnFloatingText(layout.x, 1.35, layout.z, `Now: ${ownerName}`, ownerColor);
                this.spawnParticles(layout.x, 0.45, layout.z, ownerColor, 18);
              }
            }
            signEntry.sprite.visible = true;
          }
        } else {
          marker.visible = false;
          if (signEntry) {
            signEntry.sprite.visible = false;
            signEntry.key = '';
          }
        }
      }

      const bEntry = this.buildingGroups[spaceId];
      if (bEntry && bEntry.count !== prop.houses) {
        const g = bEntry.group;
        while (g.children.length) g.remove(g.children[0]);

        if (prop.houses === 5) {
          const hotel = buildHotelMesh();
          hotel.position.set(0, 0, -TILE_L / 2 + 0.24);
          hotel.scale.setScalar(0.01);
          g.add(hotel);
          this.buildingPopAnims.push({ mesh: hotel, age: 0, duration: 0.45 });
          this.spawnParticles(g.position.x, 0.5, g.position.z, 0xef4444, 22);
          this.spawnFloatingText(g.position.x, 1.5, g.position.z, 'HOTEL BUILT!', '#ef4444');
          this.triggerCinematicFocus(g.position.x, g.position.z);
        } else if (prop.houses > 0) {
          const spacing = 0.22;
          const startX = -((prop.houses - 1) * spacing) / 2;
          for (let i = 0; i < prop.houses; i++) {
            const house = buildHouseMesh();
            house.position.set(startX + i * spacing, 0, -TILE_L / 2 + 0.22);
            if (i >= bEntry.count) {
              house.scale.setScalar(0.01);
              this.buildingPopAnims.push({ mesh: house, age: 0, duration: 0.38 });
            }
            g.add(house);
          }
          if (prop.houses > bEntry.count) {
            this.spawnFloatingText(g.position.x, 1.4, g.position.z, `House #${prop.houses}!`, '#16a34a');
          }
          this.spawnParticles(g.position.x, 0.4, g.position.z, 0x16a34a, 14);
        }
        bEntry.count = prop.houses;
      }
    });

    const reach = this.deeds.nearReach;
    this.deeds.sync(gameState, this.viewerId, {
      from: (spaceId) => {
        const { x, z } = getSpaceLayout(spaceId);
        return new THREE.Vector3(x, 0.3, z);
      },
      instant: this.freshBoard || this.reducedMotion
    });
    if (this.deeds.nearReach !== reach) this.reframe();

    this.celebrateGo(gameState);

    if (
      gameState.lastRentFlight &&
      gameState.lastRentFlight.timestamp !== this.lastRentTimestamp &&
      gameState.lastRentFlight.amount > 0
    ) {
      this.lastRentTimestamp = gameState.lastRentFlight.timestamp;
      this.triggerCashFlight(
        gameState.lastRentFlight.fromSpace,
        gameState.lastRentFlight.toSpace,
        gameState.lastRentFlight.amount
      );
    }

    if (this.freshBoard) {
      this.freshBoard = false;
      this.clearEffects();
    }
  }

  tokenPaths(gameState) {
    return gameState.players
      .map((player, slotIndex) => {
        const mesh = this.tokenMeshes[player.id];
        if (!mesh) return null;
        const path = buildTokenPath(mesh.userData.currentSpace, player, gameState.lastMove);
        return path.length ? { player, slotIndex, mesh, path } : null;
      })
      .filter(Boolean);
  }

  /** How long walkTokens() will take for this state, in ms. */
  estimateWalkMs(gameState) {
    const longest = Math.max(0, ...this.tokenPaths(gameState).map((p) => p.path.length));
    return longest * hopSeconds(longest) * 1000;
  }

  /** Walk tokens to their squares in `gameState`, resolving once the last one is set down. */
  walkTokens(gameState) {
    const moves = this.tokenPaths(gameState);
    if (!moves.length) return Promise.resolve();
    const longest = Math.max(...moves.map((m) => m.path.length));
    this.walk = { state: gameState, hop: hopSeconds(longest) };

    moves.forEach(({ player, slotIndex, mesh, path }) => {
      mesh.userData.currentSpace = player.position;
      this.tokenAnim[player.id] = {
        queue: path,
        progress: 0,
        fromPos: mesh.position.clone(),
        toPos: this.getTokenWorldPos(path[0], slotIndex),
        slotIndex,
        color: player.color
      };
    });
    return new Promise((resolve) => {
      this.walk.resolve = resolve;
      this.walk.fallback = setTimeout(() => this.finishWalk(), longest * this.walk.hop * 1000 + 400);
    });
  }

  finishWalk() {
    const { walk } = this;
    if (!walk) return;
    clearTimeout(walk.fallback);
    walk.state.players.forEach((player, idx) => {
      const mesh = this.tokenMeshes[player.id];
      if (!mesh) return;
      mesh.position.copy(this.getTokenWorldPos(player.position, idx));
      mesh.rotation.x = 0;
      delete this.tokenAnim[player.id];
    });
    this.walk = null;
    walk.resolve();
    this.releaseCamera(1500);
  }

  celebrateGo(gameState) {
    const move = gameState.lastMove;
    if (!move?.passedGo || move.timestamp === this.lastGoTimestamp) return;
    this.lastGoTimestamp = move.timestamp;
    const p = gameState.players.find((pl) => pl.id === move.playerId);
    const go = getSpaceLayout(0);
    this.spawnFloatingText(go.x, 1.45, go.z, `${p?.name || 'Player'} +$200!`, '#22c55e');
    this.spawnParticles(go.x, 0.5, go.z, 0x22c55e, 22);
  }

  /** Drop any throw or walk in progress, e.g. when leaving a game. */
  cancelMotion() {
    this.dropDice();
    this.finishThrow();
    this.finishWalk();
  }

  /** Clear tokens so the next game starts with fresh pieces in the right places. */
  resetTokens() {
    this.cancelMotion();
    Object.values(this.tokenMeshes).forEach((mesh) => this.scene.remove(mesh));
    this.tokenMeshes = {};
    this.tokenAnim = {};
    this.deeds.clear();
    this.activePlayerId = null;
    this.freshBoard = true;
  }

  /** Setting up a saved game places everything at once; that is not news worth announcing. */
  clearEffects() {
    this.floatingTexts.forEach((ft) => {
      ft.life = 0;
    });
    this.particles.forEach((pt) => {
      pt.life = 0;
    });
    clearTimeout(this.cinematicReturnTimer);
    this.setCameraMode(this.cameraMode);
  }

  takeCamera() {
    this.userMovedCamera = true;
    this.cameraGoalPos = null;
  }

  canDirectCamera() {
    return this.cinematicEnabled && this.cameraMode === 'overview' && !this.userMovedCamera && !this.reducedMotion;
  }

  aimCamera(pos, target) {
    if (!this.canDirectCamera()) return;
    clearTimeout(this.cinematicReturnTimer);
    this.cameraGoalPos = pos;
    this.cameraGoalTarget = target;
  }

  focusDice() {
    this.aimCamera(new THREE.Vector3(0, 12.2, 11.4), new THREE.Vector3(0, 0, 0.3));
  }

  releaseCamera(delay) {
    if (!this.canDirectCamera()) return;
    clearTimeout(this.cinematicReturnTimer);
    this.cinematicReturnTimer = setTimeout(() => {
      if (!this.disposed && this.canDirectCamera() && !this.diceShake && !this.diceFlight && !this.walk) {
        this.setCameraMode('overview');
      }
    }, delay);
  }

  setRightPanelOpen(isOpen) {
    if (this.rightPanelOpen === Boolean(isOpen)) return;
    this.rightPanelOpen = Boolean(isOpen);
    this.reframe();
  }

  setCameraMode(mode) {
    this.cameraMode = mode;
    this.userMovedCamera = false;
    if (mode === 'overview') {
      this.setCameraGoal(this.framePose(OVERVIEW_POS));
    } else if (mode === 'top') {
      this.setCameraGoal(this.framePose(new THREE.Vector3(0, 19.5, 0.01)));
    }
  }

  setCameraGoal({ pos, target }) {
    this.cameraGoalPos = pos;
    this.cameraGoalTarget = target;
  }

  /** `base` pulled back and slid just enough to show the board's full width and keep deeds clear of the HUD. */
  framePose(base) {
    const probe = this.camera.clone();
    const height = this.container.clientHeight || window.innerHeight;
    const screenAt = (x, z, pos, target) => {
      probe.position.copy(pos);
      probe.lookAt(target);
      probe.updateMatrixWorld();
      return new THREE.Vector3(x, 0, z).project(probe);
    };
    const screenY = (z, pos, target) => screenAt(0, z, pos, target).y;
    const edge = BOARD_TOTAL / 2;
    const farEdge = -edge;
    // The activity panel covers the right side except on phones, so stand back and aim beside the board
    const beside = this.rightPanelOpen && this.container.clientWidth > 720;
    const shift = beside ? 1.55 : 0;
    const origin = new THREE.Vector3();
    const top = Math.max(1 - (2 * (this.hudInsets.top + 8)) / height, screenY(farEdge, base, origin));
    const near = this.deeds.nearReach || edge;
    const bottom = this.deeds.nearReach
      ? -1 + (2 * (this.hudInsets.bottom + 8)) / height
      : Math.min(-1 + (2 * this.hudInsets.bottom) / height, screenY(edge, base, origin));

    let pose = { pos: base.clone(), target: origin };
    for (let zoom = beside ? 1.12 : 1; zoom <= 1.6; zoom += 0.02) {
      for (let slide = 0; slide <= 3; slide += 0.15) {
        const target = new THREE.Vector3(shift, 0, slide);
        pose = { pos: base.clone().multiplyScalar(zoom).add(target), target };
        if (screenY(near, pose.pos, target) >= bottom) {
          const fits =
            screenAt(edge, edge, pose.pos, target).x <= 1 && screenAt(-edge, edge, pose.pos, target).x >= -1;
          if (fits && screenY(farEdge, pose.pos, target) <= top) return pose;
          break;
        }
      }
    }
    return pose;
  }

  /** Re-aim a standing view after the table or the window changes, unless someone moved it. */
  reframe() {
    if (this.userMovedCamera || this.cameraMode === 'follow') return;
    if (this.diceShake || this.diceFlight || this.walk) return; // the camera returns by itself afterwards
    this.setCameraMode(this.cameraMode);
    if (this.reducedMotion && this.cameraGoalPos) {
      this.camera.position.copy(this.cameraGoalPos);
      this.controls.target.copy(this.cameraGoalTarget);
    }
  }

  setHudInsets(top, bottom) {
    if (this.hudInsets.top === top && this.hudInsets.bottom === bottom) return;
    this.hudInsets = { top, bottom };
    this.reframe();
  }

  /** The deed or square under the cursor, whichever is on top. */
  pickSpace() {
    const deeds = this.deeds.meshes.filter((m) => m.visible);
    const [hit] = this.raycaster.intersectObjects([...this.tileMeshes, ...deeds], false);
    if (!hit) return null;
    const { spaceId } = hit.object.userData;
    return { spaceId, isDeed: !this.tileMeshes.includes(hit.object) };
  }

  /** Where a space's deed (or its square, if it has none on the table) appears on the page. */
  spaceScreenPoint(spaceId) {
    const { x, z } = getSpaceLayout(spaceId);
    const at = this.deeds.cards[spaceId]?.spot.pos.clone() ?? new THREE.Vector3(x, 0.15, z);
    const rect = this.renderer.domElement.getBoundingClientRect();
    at.project(this.camera);
    return {
      x: rect.left + ((at.x + 1) / 2) * rect.width,
      y: rect.top + ((1 - at.y) / 2) * rect.height
    };
  }

  aimRay(e) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
  }

  isOverDice() {
    return this.diceGrabbable && this.raycaster.intersectObjects(this.diceMeshes, false).length > 0;
  }

  /** Point under the cursor at hand height, kept above the felt. */
  handPoint() {
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -HAND_HOME.y);
    const hit = this.raycaster.ray.intersectPlane(plane, new THREE.Vector3());
    if (!hit) return null;
    hit.x = THREE.MathUtils.clamp(hit.x, -3.4, 3.4);
    hit.z = THREE.MathUtils.clamp(hit.z, -3.4, 3.4);
    return hit;
  }

  endDiceDrag() {
    const drag = this.diceDrag;
    this.diceDrag = null;
    this.controls.enabled = true;
    return drag;
  }

  onPointerCancel(e) {
    this.pressing = false;
    if (this.diceDrag?.pointerId !== e.pointerId) return;
    this.endDiceDrag();
    this.dropDice();
    this.onDiceRelease?.(null);
  }

  onPointerMove(e) {
    this.aimRay(e);
    if (this.diceDrag) {
      if (this.diceDrag.pointerId !== e.pointerId) return;
      const at = this.handPoint();
      if (at && this.diceShake) {
        this.diceShake.target.copy(at);
        this.diceShake.expires = performance.now() + SHAKE_TIMEOUT_MS;
        this.diceDrag.trail.push({ t: performance.now(), x: at.x, z: at.z });
        if (this.diceDrag.trail.length > 12) this.diceDrag.trail.shift();
      }
      return;
    }
    this.deeds.hoveredId = null;
    if (this.pressing && e.buttons) {
      const { x, y } = this.pointerDownPos;
      if (Math.hypot(e.clientX - x, e.clientY - y) > 6) this.takeCamera();
      return;
    }
    if (this.isOverDice()) {
      this.hoveredSpaceId = null;
      this.renderer.domElement.style.cursor = 'grab';
      return;
    }

    const hit = this.pickSpace();
    this.hoveredSpaceId = hit && !hit.isDeed ? hit.spaceId : null;
    if (hit?.isDeed) this.deeds.hoveredId = hit.spaceId;
    this.renderer.domElement.style.cursor = hit ? 'pointer' : 'default';
  }

  onPointerDown(e) {
    this.pointerDownPos = { x: e.clientX, y: e.clientY };
    this.pressing = true;
    if (this.diceDrag) return;
    this.aimRay(e);
    if (e.button !== 0 || !this.isOverDice()) return;

    // Picking the dice up: keep the camera controls out of this gesture
    this.controls.enabled = false;
    this.renderer.domElement.setPointerCapture(e.pointerId);
    this.renderer.domElement.style.cursor = 'grabbing';
    this.diceDrag = { pointerId: e.pointerId, trail: [] };
    this.startShake();
    const at = this.handPoint();
    if (at) this.diceShake.target.copy(at);
    this.onDiceGrab?.();
  }

  onPointerUp(e) {
    this.pressing = false;
    if (this.diceDrag) {
      if (this.diceDrag.pointerId !== e.pointerId) return;
      const { trail } = this.endDiceDrag();
      this.renderer.domElement.style.cursor = 'default';
      // Flick speed and direction over the last moments of the gesture
      const now = performance.now();
      const recent = trail.filter((p) => now - p.t < 130);
      const release = { ...this.getHand() };
      if (recent.length > 1) {
        const a = recent[0];
        const b = recent[recent.length - 1];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const speed = Math.hypot(dx, dz) / Math.max(0.016, (b.t - a.t) / 1000);
        if (speed > 1.5) {
          release.angle = Math.atan2(dx, -dz);
          release.power = Math.min(1, speed / 22);
        }
      }
      this.onDiceRelease?.(release);
      return;
    }
    const dx = e.clientX - this.pointerDownPos.x;
    const dy = e.clientY - this.pointerDownPos.y;
    if (Math.hypot(dx, dy) > 6) return;

    this.aimRay(e);
    const hit = this.pickSpace();
    if (hit) this.onTileSelect?.(hit.spaceId);
  }

  onResize() {
    if (!this.container || this.disposed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.fov = lensFor(w / h);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.reframe();
  }

  animate() {
    if (this.disposed) return;
    requestAnimationFrame(() => this.animate());

    const frameTime = Math.min(this.clock.getDelta(), 1);
    const dt = Math.min(frameTime, 0.05);
    const t = this.clock.elapsedTime;

    // 0. Interactive 3D Tile Hover & Selection Elevation
    for (let i = 0; i < this.tileMeshes.length; i++) {
      const tile = this.tileMeshes[i];
      const sid = tile.userData.spaceId;
      const isSelected = sid === this.selectedSpaceId;
      const isHovered = sid === this.hoveredSpaceId;
      const targetY = tile.userData.baseY + (isSelected ? 0.085 : isHovered ? 0.055 : 0);
      tile.position.y = THREE.MathUtils.lerp(tile.position.y, targetY, 0.18);
    }

    if (this.selectionOutline && this.selectionOutline.visible) {
      this.selectionOutline.material.emissiveIntensity = 0.65 + Math.sin(t * 4.5) * 0.25;
    }

    // 1. Tokens are lifted and set down square by square, in real time even on slow frames
    Object.entries(this.tokenAnim).forEach(([playerId, anim]) => {
      const mesh = this.tokenMeshes[playerId];
      if (!mesh || !this.walk) return;
      anim.progress += frameTime / this.walk.hop;
      while (anim.progress >= 1) {
        const space = anim.queue.shift();
        const isLast = anim.queue.length === 0;
        mesh.position.copy(anim.toPos);
        this.onTokenStep?.({ spaceId: space, isLast });
        if (space === 0) this.celebrateGo(this.walk.state);
        if (isLast) {
          mesh.rotation.x = 0;
          this.spawnParticles(mesh.position.x, 0.2, mesh.position.z, anim.color, 8);
          delete this.tokenAnim[playerId];
          return;
        }
        anim.progress -= 1;
        anim.fromPos = anim.toPos;
        anim.toPos = this.getTokenWorldPos(anim.queue[0], anim.slotIndex);
      }
      const p = anim.progress;
      const glide = p * p * (3 - 2 * p);
      mesh.position.lerpVectors(anim.fromPos, anim.toPos, glide);
      // Slow lift, quick drop
      const arc = Math.sin(Math.pow(p, 0.8) * Math.PI);
      const reach = Math.min(1.6, anim.fromPos.distanceTo(anim.toPos) * 0.42);
      mesh.position.y = 0.15 + arc * Math.max(0.3, reach);
      mesh.rotation.x = arc * 0.1;
      const moveDx = anim.toPos.x - anim.fromPos.x;
      const moveDz = anim.toPos.z - anim.fromPos.z;
      if (Math.hypot(moveDx, moveDz) > 0.01) mesh.rotation.y = Math.atan2(moveDx, moveDz);
      if (playerId === this.walk.state.lastMove?.playerId) {
        const { x, z } = mesh.position;
        this.aimCamera(new THREE.Vector3(x * 0.42, 11.6, z * 0.42 + 10.4), new THREE.Vector3(x * 0.5, 0, z * 0.5));
      }
    });
    if (this.walk && Object.keys(this.tokenAnim).length === 0) this.finishWalk();

    // Active player spotlight ring
    const activeMesh = this.activePlayerId ? this.tokenMeshes[this.activePlayerId] : null;
    if (activeMesh && activeMesh.visible) {
      if (this.activeRing) {
        this.activeRing.visible = true;
        this.activeRing.position.set(activeMesh.position.x, 0.16, activeMesh.position.z);
        const pulse = 1 + Math.sin(t * 4) * 0.09;
        this.activeRing.scale.setScalar(pulse);
      }
    } else if (this.activeRing) {
      this.activeRing.visible = false;
    }

    // 1b. Elastic building pop-in animations
    for (let i = this.buildingPopAnims.length - 1; i >= 0; i--) {
      const ba = this.buildingPopAnims[i];
      ba.age += dt;
      const p = Math.min(1, ba.age / ba.duration);
      // Elastic overshoot curve
      const s = p === 1 ? 1 : 1 - Math.pow(2, -10 * p) * Math.cos((p * 10 - 0.75) * ((2 * Math.PI) / 3));
      ba.mesh.scale.setScalar(Math.max(0.01, s));
      if (p >= 1) {
        this.buildingPopAnims.splice(i, 1);
      }
    }

    // 2. Dice: shaken in the hand, then thrown
    this.updateDice(frameTime);

    this.deeds.update(frameTime);

    // 3. Particles & ambient dust motes
    if (this.ambientMotes) {
      this.ambientMotes.rotation.y = t * 0.03;
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.age += dt;
      if (pt.age >= pt.life) {
        this.scene.remove(pt.mesh);
        this.particles.splice(i, 1);
      } else {
        pt.vel.y -= 9.5 * dt;
        pt.mesh.position.addScaledVector(pt.vel, dt);
        const s = 1 - pt.age / pt.life;
        pt.mesh.scale.setScalar(Math.max(0.01, s));
      }
    }

    // 3b. Floating world-space event popups & speech bubbles
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.age += dt;
      if (ft.age >= ft.life) {
        this.scene.remove(ft.sprite);
        if (ft.sprite.material.map) ft.sprite.material.map.dispose();
        ft.sprite.material.dispose();
        this.floatingTexts.splice(i, 1);
      } else {
        const p = ft.age / ft.life;
        if (ft.followPlayerId && this.tokenMeshes[ft.followPlayerId]) {
          const tok = this.tokenMeshes[ft.followPlayerId];
          ft.sprite.position.x = tok.position.x;
          ft.sprite.position.z = tok.position.z;
          ft.sprite.position.y = tok.position.y + 1.25 + p * 0.35;
        } else {
          ft.sprite.position.y = ft.startY + p * 1.15;
        }
        ft.sprite.material.opacity = p < 0.72 ? 1 : 1 - (p - 0.72) / 0.28;
      }
    }

    // 3c. 3D Flying Cash Bills
    for (let i = this.cashBills.length - 1; i >= 0; i--) {
      const b = this.cashBills[i];
      b.age += dt;
      if (b.age < b.delay) continue;
      const p = (b.age - b.delay) / b.duration;
      if (p >= 1) {
        this.scene.remove(b.mesh);
        this.cashBills.splice(i, 1);
      } else {
        b.mesh.position.lerpVectors(b.start, b.end, p);
        b.mesh.position.y += Math.sin(p * Math.PI) * 2.3;
        b.mesh.rotation.x += dt * 7;
        b.mesh.rotation.y += dt * 5;
      }
    }

    // 3d. Landmark animations
    if (this.jailCage && this.jailCage.visible) {
      this.jailCage.position.y = THREE.MathUtils.lerp(this.jailCage.position.y, this.jailTargetY, 0.12);
      if (this.jailTargetY > 2.5 && this.jailCage.position.y > 2.9) {
        this.jailCage.visible = false;
      }
    }
    if (this.jackpotProp && this.jackpotProp.visible) {
      this.jackpotProp.rotation.y = t * 1.4;
    }
    if (this.energyOrb) {
      this.energyOrb.material.emissiveIntensity = 1.2 + Math.sin(t * 4) * 0.5;
    }
    if (this.policeBeacon) {
      const isRed = Math.sin(t * 7) > 0;
      this.policeBeacon.material.color.setHex(isRed ? 0xef4444 : 0x3b82f6);
      this.policeBeacon.material.emissive.setHex(isRed ? 0xef4444 : 0x3b82f6);
    }

    // 4. Camera presets / follow
    if (this.cameraMode === 'follow' && this.activePlayerId && this.tokenMeshes[this.activePlayerId]) {
      const targetPos = this.tokenMeshes[this.activePlayerId].position;
      const dir = targetPos.clone().normalize().multiplyScalar(5.5);
      const desired = new THREE.Vector3(targetPos.x + dir.x, 7.2, targetPos.z + dir.z);
      this.camera.position.lerp(desired, 0.045);
      this.controls.target.lerp(targetPos, 0.08);
    } else if (this.cameraGoalPos && this.cameraGoalTarget) {
      const ease = 1 - Math.exp(-frameTime * 4.2);
      this.camera.position.lerp(this.cameraGoalPos, ease);
      this.controls.target.lerp(this.cameraGoalTarget, ease);
      if (this.camera.position.distanceTo(this.cameraGoalPos) < 0.08) {
        this.cameraGoalPos = null;
      }
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.disposed = true;
    this.cancelMotion();
    this.deeds.dispose();
    window.removeEventListener('resize', this.boundResize);
    this.renderer.domElement.removeEventListener('pointerdown', this.boundPointerDown, { capture: true });
    this.renderer.domElement.removeEventListener('pointerup', this.boundPointerUp);
    this.renderer.domElement.removeEventListener('pointercancel', this.boundPointerCancel);
    this.renderer.domElement.removeEventListener('pointermove', this.boundPointerMove);
    this.controls.dispose();
    if (this.envRT) this.envRT.dispose();
    if (this.pmremGenerator) this.pmremGenerator.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
