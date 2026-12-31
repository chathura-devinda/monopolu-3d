import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

// Classic real-card pip coordinates (normalized 0..1 on card face)
const PIP_LAYOUTS = {
  7: [
    [0.3, 0.2], [0.7, 0.2],
    [0.5, 0.34],
    [0.3, 0.5], [0.7, 0.5],
    [0.3, 0.8], [0.7, 0.8]
  ],
  8: [
    [0.3, 0.2], [0.7, 0.2],
    [0.5, 0.34],
    [0.3, 0.5], [0.7, 0.5],
    [0.5, 0.66],
    [0.3, 0.8], [0.7, 0.8]
  ],
  9: [
    [0.3, 0.18], [0.7, 0.18],
    [0.3, 0.39], [0.7, 0.39],
    [0.5, 0.5],
    [0.3, 0.61], [0.7, 0.61],
    [0.3, 0.82], [0.7, 0.82]
  ],
  10: [
    [0.3, 0.18], [0.7, 0.18],
    [0.5, 0.3],
    [0.3, 0.4], [0.7, 0.4],
    [0.3, 0.6], [0.7, 0.6],
    [0.5, 0.7],
    [0.3, 0.82], [0.7, 0.82]
  ]
};

function createCardFaceTexture(card) {
  const w = 320;
  const h = 460;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // Subtle linen-textured ivory playing card stock
  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, '#ffffff');
  bg.addColorStop(1, '#f5f0e6');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(4, 4, w - 8, h - 8, 24);
  ctx.fill();

  ctx.strokeStyle = '#cbc1ac';
  ctx.lineWidth = 4;
  ctx.stroke();

  const ink = card.color || '#18181b';
  ctx.fillStyle = ink;

  // Top-left index
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.font = card.rank === '10' ? '800 44px Georgia, serif' : '800 50px Georgia, serif';
  ctx.fillText(card.rank, 38, 20);
  ctx.font = '40px Inter, sans-serif';
  ctx.fillText(card.symbol, 38, 70);

  // Bottom-right inverted index
  ctx.save();
  ctx.translate(w - 38, h - 20);
  ctx.rotate(Math.PI);
  ctx.font = card.rank === '10' ? '800 44px Georgia, serif' : '800 50px Georgia, serif';
  ctx.fillText(card.rank, 0, 0);
  ctx.font = '40px Inter, sans-serif';
  ctx.fillText(card.symbol, 0, 50);
  ctx.restore();

  // Inner pip / court artwork
  if (PIP_LAYOUTS[card.rank]) {
    ctx.font = '56px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const [px, py] of PIP_LAYOUTS[card.rank]) {
      ctx.save();
      ctx.translate(px * w, py * h);
      if (py > 0.56) ctx.rotate(Math.PI);
      ctx.fillText(card.symbol, 0, 0);
      ctx.restore();
    }
  } else if (card.rank === 'A') {
    // Classic ornate Ace center emblem
    ctx.strokeStyle = ink === '#c82828' ? 'rgba(200,40,40,0.22)' : 'rgba(24,24,27,0.18)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, 86, 0, Math.PI * 2);
    ctx.stroke();

    ctx.font = '156px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(card.symbol, w / 2, h / 2 + 6);
  } else {
    // Classic framed Court Card (J, Q, K) with gold border and dual emblems
    const accent = ink === '#c82828' ? '#b82522' : '#1e293b';
    const gold = '#c89b3c';

    ctx.fillStyle = ink === '#c82828' ? '#fdf4f4' : '#f1f5f9';
    ctx.strokeStyle = gold;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.roundRect(66, 74, w - 132, h - 148, 12);
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = accent;
    ctx.lineWidth = 2;
    ctx.strokeRect(76, 84, w - 152, h - 168);

    // Crown/badge line across center
    ctx.strokeStyle = gold;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(76, h / 2);
    ctx.lineTo(w - 76, h / 2);
    ctx.stroke();

    // Top half court letter + suit
    const icon = card.rank === 'K' ? '♚' : card.rank === 'Q' ? '♛' : '♞';
    ctx.fillStyle = accent;
    ctx.font = '800 94px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(icon, w / 2, h / 2 - 58);

    ctx.save();
    ctx.translate(w / 2, h / 2 + 58);
    ctx.rotate(Math.PI);
    ctx.fillStyle = ink;
    ctx.font = '800 94px Georgia, serif';
    ctx.fillText(icon, 0, 0);
    ctx.restore();

    // Center suit medallion
    ctx.fillStyle = '#fffdf8';
    ctx.strokeStyle = gold;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = ink;
    ctx.font = '32px Inter, sans-serif';
    ctx.fillText(card.symbol, w / 2, h / 2 + 1);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createCardBackTexture() {
  const w = 320;
  const h = 460;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#f8f5ee';
  ctx.beginPath();
  ctx.roundRect(4, 4, w - 8, h - 8, 24);
  ctx.fill();

  ctx.fillStyle = '#9b1c1c';
  ctx.beginPath();
  ctx.roundRect(22, 22, w - 44, h - 44, 16);
  ctx.fill();

  ctx.strokeStyle = '#e5c158';
  ctx.lineWidth = 5;
  ctx.strokeRect(32, 32, w - 64, h - 64);

  // Fine lattice pattern like real Bicycle / parlor cards
  ctx.strokeStyle = 'rgba(248, 245, 238, 0.28)';
  ctx.lineWidth = 2;
  for (let i = -h; i < w + h; i += 24) {
    ctx.beginPath();
    ctx.moveTo(Math.max(36, i), 36);
    ctx.lineTo(Math.min(w - 36, i + h), h - 36);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(229, 193, 88, 0.22)';
  for (let y = 56; y < h - 48; y += 34) {
    for (let x = 56; x < w - 48; x += 34) {
      ctx.beginPath();
      ctx.moveTo(x, y - 9);
      ctx.lineTo(x + 9, y);
      ctx.lineTo(x, y + 9);
      ctx.lineTo(x - 9, y);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Center crest medallion
  ctx.fillStyle = '#7f1d1d';
  ctx.strokeStyle = '#f5d076';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.ellipse(w / 2, h / 2, 56, 74, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#f5d076';
  ctx.font = '900 44px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('M3', w / 2, h / 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createFeltTexture() {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  const grad = ctx.createRadialGradient(size / 2, size / 2, 80, size / 2, size / 2, size * 0.56);
  grad.addColorStop(0, '#1f6f4c');
  grad.addColorStop(0.66, '#144d35');
  grad.addColorStop(1, '#0b2d1f');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Fine woven baize noise
  for (let i = 0; i < 4200; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.018)' : 'rgba(0,0,0,0.025)';
    ctx.fillRect(x, y, 2, 2);
  }

  ctx.strokeStyle = 'rgba(229, 193, 88, 0.3)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, 396, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(248, 245, 238, 0.14)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, 200, 0, Math.PI * 2);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createTrumpBadgeTexture(suitMeta) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = '#fffdf8';
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, 112, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 10;
  ctx.strokeStyle = '#d4af37';
  ctx.stroke();

  ctx.fillStyle = suitMeta.color;
  ctx.font = '900 112px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(suitMeta.symbol, size / 2, size / 2 + 4);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const SEAT_TRICK_SLOTS = [
  { x: 0, z: 1.02, rot: -0.04, startX: 0, startZ: 3.9 }, // Seat 0 (Bottom)
  { x: 1.24, z: 0, rot: -Math.PI / 2 + 0.06, startX: 3.9, startZ: 0 }, // Seat 1 (Right)
  { x: 0, z: -1.02, rot: Math.PI + 0.05, startX: 0, startZ: -3.9 }, // Seat 2 (Top)
  { x: -1.24, z: 0, rot: Math.PI / 2 - 0.06, startX: -3.9, startZ: 0 } // Seat 3 (Left)
];

const SEAT_DECK_BASES = {
  0: { x: 0, z: 3.7, baseRot: 0 },
  1: { x: 3.7, z: 0, baseRot: -Math.PI / 2 },
  2: { x: 0, z: -3.6, baseRot: Math.PI },
  3: { x: -3.7, z: 0, baseRot: Math.PI / 2 }
};

export class CardTableScene {
  constructor(container, { onCardSound } = {}) {
    this.container = container;
    this.onCardSound = onCardSound;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x13221c);

    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;

    this.camera = new THREE.PerspectiveCamera(42, w / h, 0.1, 80);
    this.camera.position.set(0, 8.8, 7.6);
    this.camera.lookAt(0, 0, 0.3);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.14;
    container.appendChild(this.renderer.domElement);

    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    const roomEnv = new RoomEnvironment();
    this.envRT = this.pmrem.fromScene(roomEnv, 0.04);
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = 0.55;
    roomEnv.dispose();

    this.backTex = createCardBackTexture();
    this.faceTexCache = new Map();
    this.cardGeo = new THREE.BoxGeometry(1.12, 0.025, 1.62);
    this.edgeMat = new THREE.MeshStandardMaterial({ color: 0xf4eee0, roughness: 0.58 });
    this.backMat = new THREE.MeshStandardMaterial({ map: this.backTex, roughness: 0.38 });

    this.trickGroup = new THREE.Group();
    this.trickMeshMap = new Map(); // cardId -> mesh
    this.opponentGroup = new THREE.Group();
    this.fxGroup = new THREE.Group();
    this.activeFlights = []; // flying card animations (toss, deal, sweep)
    this.shuffleAnim = null;
    this.sweepAnim = null;
    this.trumpChip = null;
    this.winnerGlowRing = null;
    this.renderedTrump = null;
    this.viewerSeat = 0;

    this.scene.add(this.trickGroup);
    this.scene.add(this.opponentGroup);
    this.scene.add(this.fxGroup);

    this.setupLights();
    this.buildTable();

    this.boundResize = this.onResize.bind(this);
    window.addEventListener('resize', this.boundResize);

    this.clock = new THREE.Clock();
    this.disposed = false;
    this.animate();
  }

  setupLights() {
    this.scene.add(new THREE.AmbientLight(0xfef3c7, 0.52));
    const key = new THREE.DirectionalLight(0xfff7ed, 1.45);
    key.position.set(5, 14, 7);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    this.scene.add(key);

    const spot = new THREE.SpotLight(0xffedd5, 2.2, 26, Math.PI / 3, 0.58);
    spot.position.set(0, 11.5, 0);
    this.scene.add(spot);
  }

  buildTable() {
    const rim = new THREE.Mesh(
      new THREE.CylinderGeometry(5.6, 5.9, 0.62, 64),
      new THREE.MeshStandardMaterial({ color: 0x3a2112, roughness: 0.4, metalness: 0.14 })
    );
    rim.position.y = -0.33;
    rim.receiveShadow = true;
    this.scene.add(rim);

    const felt = new THREE.Mesh(
      new THREE.CylinderGeometry(4.95, 4.95, 0.08, 64),
      new THREE.MeshStandardMaterial({ map: createFeltTexture(), roughness: 0.85, metalness: 0.04 })
    );
    felt.position.y = 0;
    felt.receiveShadow = true;
    this.scene.add(felt);

    const brass = new THREE.Mesh(
      new THREE.TorusGeometry(4.95, 0.06, 12, 64),
      new THREE.MeshStandardMaterial({ color: 0xd4af37, metalness: 0.88, roughness: 0.22 })
    );
    brass.rotation.x = Math.PI / 2;
    brass.position.y = 0.04;
    this.scene.add(brass);

    // Subtle brass token bowl + stacks near side edges
    this.trumpChip = new THREE.Mesh(
      new THREE.CylinderGeometry(0.46, 0.48, 0.065, 32),
      [
        new THREE.MeshStandardMaterial({ color: 0xd4af37, metalness: 0.86, roughness: 0.2 }),
        new THREE.MeshStandardMaterial({ color: 0xf8f5ee }),
        new THREE.MeshStandardMaterial({ color: 0xf8f5ee })
      ]
    );
    this.trumpChip.position.set(-2.55, 0.075, -1.65);
    this.trumpChip.visible = false;
    this.trumpChip.castShadow = true;
    this.scene.add(this.trumpChip);

    this.winnerGlowRing = new THREE.Mesh(
      new THREE.RingGeometry(0.75, 0.92, 32),
      new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.85, side: THREE.DoubleSide })
    );
    this.winnerGlowRing.rotation.x = -Math.PI / 2;
    this.winnerGlowRing.visible = false;
    this.scene.add(this.winnerGlowRing);
  }

  getFaceMat(card) {
    if (!this.faceTexCache.has(card.id)) {
      this.faceTexCache.set(card.id, createCardFaceTexture(card));
    }
    return new THREE.MeshStandardMaterial({
      map: this.faceTexCache.get(card.id),
      roughness: 0.3,
      metalness: 0.04
    });
  }

  getRelativeSeat(seatIndex) {
    return (seatIndex - this.viewerSeat + 4) % 4;
  }

  /**
   * Real riffle shuffle animation in the center of the table, followed by onComplete().
   */
  triggerShuffle(onComplete = null) {
    // Clear existing fx cards
    while (this.fxGroup.children.length) {
      this.fxGroup.remove(this.fxGroup.children[0]);
    }

    const leftHalf = [];
    const rightHalf = [];
    for (let i = 0; i < 8; i++) {
      const lm = new THREE.Mesh(this.cardGeo, [this.edgeMat, this.edgeMat, this.backMat, this.backMat, this.edgeMat, this.edgeMat]);
      lm.position.set(-0.7, 0.08 + i * 0.024, 0);
      lm.castShadow = true;
      this.fxGroup.add(lm);
      leftHalf.push(lm);

      const rm = new THREE.Mesh(this.cardGeo, [this.edgeMat, this.edgeMat, this.backMat, this.backMat, this.edgeMat, this.edgeMat]);
      rm.position.set(0.7, 0.08 + i * 0.024, 0);
      rm.castShadow = true;
      this.fxGroup.add(rm);
      rightHalf.push(rm);
    }

    this.shuffleAnim = {
      elapsed: 0,
      duration: 1.05,
      leftHalf,
      rightHalf,
      tickCount: 0,
      onComplete
    };
  }

  /**
   * Real dealing animation sliding face-down cards from center deck to all 4 seats.
   */
  triggerDeal(cardsPerSeat = 4, onComplete = null) {
    const total = cardsPerSeat * 4;
    let done = 0;
    for (let i = 0; i < total; i++) {
      const seatRel = i % 4;
      const dest = SEAT_DECK_BASES[seatRel];
      const mesh = new THREE.Mesh(this.cardGeo, [
        this.edgeMat, this.edgeMat, this.backMat, this.backMat, this.edgeMat, this.edgeMat
      ]);
      mesh.scale.setScalar(0.78);
      mesh.position.set(0, 0.3, 0);
      mesh.castShadow = true;
      this.fxGroup.add(mesh);

      this.activeFlights.push({
        mesh,
        start: new THREE.Vector3(0, 0.32, 0),
        end: new THREE.Vector3(dest.x, 0.08, dest.z),
        startRotY: 0,
        endRotY: dest.baseRot + (Math.random() - 0.5) * 0.25,
        delay: i * 0.055,
        age: 0,
        duration: 0.32,
        soundFired: false,
        removeAfter: true,
        onDone: () => {
          done += 1;
          if (done === total && onComplete) onComplete();
        }
      });
    }
  }

  /**
   * Sweeps all 4 trick cards together off toward the winning player's side.
   */
  triggerTrickSweep(winnerSeat, onComplete = null) {
    const rel = this.getRelativeSeat(winnerSeat);
    const dest = SEAT_DECK_BASES[rel];
    const items = [];
    this.trickMeshMap.forEach((mesh) => {
      items.push({
        mesh,
        start: mesh.position.clone(),
        startRotY: mesh.rotation.y
      });
    });

    if (items.length === 0) {
      if (onComplete) onComplete();
      return;
    }

    if (this.winnerGlowRing) {
      const winSlot = SEAT_TRICK_SLOTS[rel];
      this.winnerGlowRing.position.set(winSlot.x, 0.055, winSlot.z);
      this.winnerGlowRing.visible = true;
    }

    this.sweepAnim = {
      items,
      end: new THREE.Vector3(dest.x * 1.15, 0.08, dest.z * 1.15),
      elapsed: 0,
      duration: 0.48,
      onComplete
    };
  }

  syncState(state, viewerSeat = 0) {
    if (!state) return;
    this.viewerSeat = viewerSeat;

    // 1. Update 3D Trump disc
    if (state.trumpSuit && state.trumpSuit !== this.renderedTrump) {
      this.renderedTrump = state.trumpSuit;
      const meta = {
        S: { symbol: '♠', color: '#18181b' },
        H: { symbol: '♥', color: '#c82828' },
        D: { symbol: '♦', color: '#c82828' },
        C: { symbol: '♣', color: '#18181b' }
      }[state.trumpSuit];
      if (meta && this.trumpChip) {
        const top = this.trumpChip.material[1];
        if (top.map) top.map.dispose();
        top.map = createTrumpBadgeTexture(meta);
        top.needsUpdate = true;
        this.trumpChip.visible = true;
      }
    } else if (!state.trumpSuit && this.trumpChip) {
      this.trumpChip.visible = false;
      this.renderedTrump = null;
    }

    // 2. Sync center trick cards WITH smooth slide/toss flight for newly added cards
    const activeIds = new Set((state.trick || []).map((t) => t.card.id));

    // Remove cards that are no longer in trick (unless currently sweeping)
    if (!this.sweepAnim) {
      this.trickMeshMap.forEach((mesh, id) => {
        if (!activeIds.has(id)) {
          this.trickGroup.remove(mesh);
          this.trickMeshMap.delete(id);
        }
      });
    }

    (state.trick || []).forEach((item, idx) => {
      if (this.trickMeshMap.has(item.card.id)) return;
      const rel = this.getRelativeSeat(item.seat);
      const slot = SEAT_TRICK_SLOTS[rel];
      const faceMat = this.getFaceMat(item.card);
      const mesh = new THREE.Mesh(this.cardGeo, [
        this.edgeMat, this.edgeMat, faceMat, this.backMat, this.edgeMat, this.edgeMat
      ]);
      mesh.position.set(slot.startX, 0.28, slot.startZ);
      mesh.rotation.y = slot.rot + 0.35;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.trickGroup.add(mesh);
      this.trickMeshMap.set(item.card.id, mesh);

      this.activeFlights.push({
        mesh,
        start: new THREE.Vector3(slot.startX, 0.36, slot.startZ),
        end: new THREE.Vector3(slot.x, 0.065 + idx * 0.02, slot.z),
        startRotY: slot.rot + 0.45,
        endRotY: slot.rot,
        delay: 0,
        age: 0,
        duration: 0.3,
        soundFired: false,
        removeAfter: false
      });
    });

    // 3. Render fanned face-down opponent card stacks around the table (relative seats 1, 2, 3)
    while (this.opponentGroup.children.length) {
      this.opponentGroup.remove(this.opponentGroup.children[0]);
    }
    [1, 2, 3].forEach((relSeat) => {
      const actualSeat = (this.viewerSeat + relSeat) % 4;
      const count = state.hands?.[actualSeat]?.length || 0;
      const cfg = SEAT_DECK_BASES[relSeat];
      for (let i = 0; i < count; i++) {
        const offset = (i - (count - 1) / 2) * 0.27;
        const mesh = new THREE.Mesh(this.cardGeo, [
          this.edgeMat, this.edgeMat, this.backMat, this.backMat, this.edgeMat, this.edgeMat
        ]);
        mesh.scale.setScalar(0.76);
        if (relSeat === 2) {
          mesh.position.set(cfg.x + offset, 0.06 + i * 0.006, cfg.z);
        } else {
          mesh.position.set(cfg.x, 0.06 + i * 0.006, cfg.z + offset);
        }
        mesh.rotation.y = cfg.baseRot + (i - (count - 1) / 2) * 0.055;
        mesh.castShadow = true;
        this.opponentGroup.add(mesh);
      }
    });
  }

  onResize() {
    if (!this.container || this.disposed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  animate() {
    if (this.disposed) return;
    requestAnimationFrame(() => this.animate());

    const dt = Math.min(this.clock.getDelta(), 0.05);

    // 1. Riffle Shuffle animation
    if (this.shuffleAnim) {
      const sh = this.shuffleAnim;
      sh.elapsed += dt;
      const p = Math.min(1, sh.elapsed / sh.duration);

      if (p < 0.72) {
        const weave = p / 0.72;
        if (this.onCardSound && Math.floor(weave * 6) > sh.tickCount) {
          sh.tickCount = Math.floor(weave * 6);
          this.onCardSound();
        }
        sh.leftHalf.forEach((m, i) => {
          const cardP = Math.max(0, Math.min(1, (weave - i * 0.05) / 0.45));
          const ease = 1 - Math.pow(1 - cardP, 3);
          m.position.x = THREE.MathUtils.lerp(-0.85, 0, ease);
          m.position.y = 0.08 + i * 0.048 + Math.sin(cardP * Math.PI) * 0.52;
          m.rotation.z = (1 - ease) * 0.25;
        });
        sh.rightHalf.forEach((m, i) => {
          const cardP = Math.max(0, Math.min(1, (weave - i * 0.05 - 0.03) / 0.45));
          const ease = 1 - Math.pow(1 - cardP, 3);
          m.position.x = THREE.MathUtils.lerp(0.85, 0, ease);
          m.position.y = 0.1 + i * 0.048 + Math.sin(cardP * Math.PI) * 0.52;
          m.rotation.z = -(1 - ease) * 0.25;
        });
      } else {
        // Square up neatly into a single deck
        const sq = (p - 0.72) / 0.28;
        [...sh.leftHalf, ...sh.rightHalf].forEach((m, idx) => {
          m.position.x = THREE.MathUtils.lerp(m.position.x, 0, sq * 0.4);
          m.position.y = THREE.MathUtils.lerp(m.position.y, 0.06 + idx * 0.015, sq * 0.4);
          m.rotation.z = THREE.MathUtils.lerp(m.rotation.z, 0, sq * 0.5);
        });
      }

      if (p >= 1) {
        while (this.fxGroup.children.length) {
          this.fxGroup.remove(this.fxGroup.children[0]);
        }
        const cb = sh.onComplete;
        this.shuffleAnim = null;
        if (cb) cb();
      }
    }

    // 2. Flying cards (card toss onto center felt + deal slide)
    for (let i = this.activeFlights.length - 1; i >= 0; i--) {
      const f = this.activeFlights[i];
      f.age += dt;
      if (f.age < f.delay) continue;
      if (!f.soundFired && this.onCardSound) {
        f.soundFired = true;
        this.onCardSound();
      }
      const p = Math.min(1, (f.age - f.delay) / f.duration);
      const ease = 1 - Math.pow(1 - p, 3);
      f.mesh.position.lerpVectors(f.start, f.end, ease);
      f.mesh.position.y += Math.sin(p * Math.PI) * 0.42;
      f.mesh.rotation.y = THREE.MathUtils.lerp(f.startRotY, f.endRotY, ease);

      if (p >= 1) {
        f.mesh.position.copy(f.end);
        f.mesh.rotation.y = f.endRotY;
        if (f.removeAfter) {
          this.fxGroup.remove(f.mesh);
        }
        const cb = f.onDone;
        this.activeFlights.splice(i, 1);
        if (cb) cb();
      }
    }

    // 3. Trick sweep animation toward winner
    if (this.sweepAnim) {
      const sw = this.sweepAnim;
      sw.elapsed += dt;
      const p = Math.min(1, sw.elapsed / sw.duration);
      const ease = p * p * (3 - 2 * p);
      sw.items.forEach(({ mesh, start, startRotY }) => {
        mesh.position.lerpVectors(start, sw.end, ease);
        mesh.position.y = 0.1 + Math.sin(p * Math.PI) * 0.25;
        mesh.rotation.y = startRotY + ease * 0.6;
        mesh.scale.setScalar(1 - ease * 0.35);
      });
      if (p >= 1) {
        sw.items.forEach(({ mesh }) => this.trickGroup.remove(mesh));
        this.trickMeshMap.clear();
        if (this.winnerGlowRing) this.winnerGlowRing.visible = false;
        const cb = sw.onComplete;
        this.sweepAnim = null;
        if (cb) cb();
      }
    }

    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.disposed = true;
    window.removeEventListener('resize', this.boundResize);
    this.faceTexCache.forEach((tex) => tex.dispose());
    this.faceTexCache.clear();
    this.backTex.dispose();
    if (this.envRT) this.envRT.dispose();
    if (this.pmrem) this.pmrem.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
