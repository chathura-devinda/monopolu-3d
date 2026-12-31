import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

function createCardFaceTexture(card) {
  const w = 256;
  const h = 368;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // Crisp ivory playing card stock
  ctx.fillStyle = '#fffdf8';
  ctx.beginPath();
  ctx.roundRect(4, 4, w - 8, h - 8, 22);
  ctx.fill();

  ctx.strokeStyle = '#d4cbb8';
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.fillStyle = card.color || '#18181b';

  // Top-left index
  ctx.font = '900 50px Inter, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(card.rank, 22, 18);
  ctx.font = '46px Inter, sans-serif';
  ctx.fillText(card.symbol, 22, 68);

  // Center emblem
  ctx.font = card.rank.length > 1 ? '900 102px Inter, sans-serif' : '116px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(card.symbol, w / 2, h / 2 + 4);

  // Subtle corner rank bottom-right (inverted)
  ctx.save();
  ctx.translate(w - 22, h - 18);
  ctx.rotate(Math.PI);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = '900 44px Inter, sans-serif';
  ctx.fillText(card.rank, 0, 0);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createCardBackTexture() {
  const w = 256;
  const h = 368;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#f8f5ee';
  ctx.beginPath();
  ctx.roundRect(4, 4, w - 8, h - 8, 22);
  ctx.fill();

  ctx.fillStyle = '#991b1b';
  ctx.beginPath();
  ctx.roundRect(18, 18, w - 36, h - 36, 14);
  ctx.fill();

  ctx.strokeStyle = '#e5c158';
  ctx.lineWidth = 4;
  ctx.strokeRect(28, 28, w - 56, h - 56);

  ctx.fillStyle = 'rgba(248, 245, 238, 0.2)';
  for (let y = 48; y < h - 48; y += 28) {
    for (let x = 48; x < w - 48; x += 28) {
      ctx.beginPath();
      ctx.moveTo(x, y - 8);
      ctx.lineTo(x + 8, y);
      ctx.lineTo(x, y + 8);
      ctx.lineTo(x - 8, y);
      ctx.closePath();
      ctx.fill();
    }
  }

  ctx.fillStyle = '#f5d076';
  ctx.font = '900 54px Georgia, serif';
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
  grad.addColorStop(0, '#1f6e4c');
  grad.addColorStop(0.68, '#144d35');
  grad.addColorStop(1, '#0c3021');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = 'rgba(229, 193, 88, 0.26)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, 390, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(248, 245, 238, 0.14)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, 190, 0, Math.PI * 2);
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
  ctx.fillStyle = '#f8f5ee';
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

export class CardTableScene {
  constructor(container) {
    this.container = container;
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
    this.renderer.toneMappingExposure = 1.12;
    container.appendChild(this.renderer.domElement);

    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    const roomEnv = new RoomEnvironment();
    this.envRT = this.pmrem.fromScene(roomEnv, 0.04);
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = 0.5;
    roomEnv.dispose();

    this.backTex = createCardBackTexture();
    this.faceTexCache = new Map();
    this.cardGeo = new THREE.BoxGeometry(1.12, 0.025, 1.62);
    this.edgeMat = new THREE.MeshStandardMaterial({ color: 0xf4eee0, roughness: 0.6 });
    this.backMat = new THREE.MeshStandardMaterial({ map: this.backTex, roughness: 0.42 });

    this.trickGroup = new THREE.Group();
    this.opponentGroup = new THREE.Group();
    this.trumpChip = null;
    this.renderedTrump = null;
    this.scene.add(this.trickGroup);
    this.scene.add(this.opponentGroup);

    this.setupLights();
    this.buildTable();

    this.boundResize = this.onResize.bind(this);
    window.addEventListener('resize', this.boundResize);

    this.disposed = false;
    this.animate();
  }

  setupLights() {
    this.scene.add(new THREE.AmbientLight(0xfef3c7, 0.55));
    const key = new THREE.DirectionalLight(0xfff7ed, 1.4);
    key.position.set(5, 14, 7);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    this.scene.add(key);

    const spot = new THREE.SpotLight(0xffedd5, 2.0, 26, Math.PI / 3, 0.6);
    spot.position.set(0, 11, 0);
    this.scene.add(spot);
  }

  buildTable() {
    // Round walnut rim
    const rim = new THREE.Mesh(
      new THREE.CylinderGeometry(5.6, 5.9, 0.6, 64),
      new THREE.MeshStandardMaterial({ color: 0x3a2112, roughness: 0.42, metalness: 0.14 })
    );
    rim.position.y = -0.32;
    rim.receiveShadow = true;
    this.scene.add(rim);

    // Emerald baize felt surface
    const felt = new THREE.Mesh(
      new THREE.CylinderGeometry(4.95, 4.95, 0.08, 64),
      new THREE.MeshStandardMaterial({ map: createFeltTexture(), roughness: 0.85, metalness: 0.04 })
    );
    felt.position.y = 0;
    felt.receiveShadow = true;
    this.scene.add(felt);

    // Subtle inlaid brass ring
    const brass = new THREE.Mesh(
      new THREE.TorusGeometry(4.95, 0.06, 12, 64),
      new THREE.MeshStandardMaterial({ color: 0xd4af37, metalness: 0.88, roughness: 0.22 })
    );
    brass.rotation.x = Math.PI / 2;
    brass.position.y = 0.04;
    this.scene.add(brass);

    // 3D Trump suit marker disc
    this.trumpChip = new THREE.Mesh(
      new THREE.CylinderGeometry(0.46, 0.48, 0.06, 32),
      [
        new THREE.MeshStandardMaterial({ color: 0xd4af37, metalness: 0.85, roughness: 0.22 }),
        new THREE.MeshStandardMaterial({ color: 0xf8f5ee }),
        new THREE.MeshStandardMaterial({ color: 0xf8f5ee })
      ]
    );
    this.trumpChip.position.set(-2.55, 0.07, -1.6);
    this.trumpChip.visible = false;
    this.trumpChip.castShadow = true;
    this.scene.add(this.trumpChip);
  }

  getFaceMat(card) {
    if (!this.faceTexCache.has(card.id)) {
      this.faceTexCache.set(card.id, createCardFaceTexture(card));
    }
    return new THREE.MeshStandardMaterial({
      map: this.faceTexCache.get(card.id),
      roughness: 0.32,
      metalness: 0.04
    });
  }

  syncState(state) {
    if (!state) return;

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

    // 2. Render center trick cards
    while (this.trickGroup.children.length) {
      this.trickGroup.remove(this.trickGroup.children[0]);
    }
    const trickSlots = [
      { x: 0, z: 1.05, rot: -0.05 }, // Seat 0 (You - bottom)
      { x: 1.25, z: 0, rot: -Math.PI / 2 + 0.08 }, // Seat 1 (Right)
      { x: 0, z: -1.05, rot: Math.PI + 0.06 }, // Seat 2 (Partner - top)
      { x: -1.25, z: 0, rot: Math.PI / 2 - 0.07 } // Seat 3 (Left)
    ];
    (state.trick || []).forEach((item, idx) => {
      const slot = trickSlots[item.seat % 4];
      const faceMat = this.getFaceMat(item.card);
      const mesh = new THREE.Mesh(this.cardGeo, [
        this.edgeMat, this.edgeMat, faceMat, this.backMat, this.edgeMat, this.edgeMat
      ]);
      mesh.position.set(slot.x, 0.06 + idx * 0.018, slot.z);
      mesh.rotation.y = slot.rot;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.trickGroup.add(mesh);
    });

    // 3. Render fanned face-down opponent card stacks around the table (seats 1, 2, 3)
    while (this.opponentGroup.children.length) {
      this.opponentGroup.remove(this.opponentGroup.children[0]);
    }
    const seatBases = {
      1: { x: 3.65, z: 0, baseRot: -Math.PI / 2 },
      2: { x: 0, z: -3.55, baseRot: Math.PI },
      3: { x: -3.65, z: 0, baseRot: Math.PI / 2 }
    };
    [1, 2, 3].forEach((seat) => {
      const count = state.hands?.[seat]?.length || 0;
      const cfg = seatBases[seat];
      for (let i = 0; i < count; i++) {
        const offset = (i - (count - 1) / 2) * 0.28;
        const mesh = new THREE.Mesh(this.cardGeo, [
          this.edgeMat, this.edgeMat, this.backMat, this.backMat, this.edgeMat, this.edgeMat
        ]);
        mesh.scale.setScalar(0.76);
        if (seat === 2) {
          mesh.position.set(cfg.x + offset, 0.06 + i * 0.006, cfg.z);
        } else {
          mesh.position.set(cfg.x, 0.06 + i * 0.006, cfg.z + offset);
        }
        mesh.rotation.y = cfg.baseRot + (i - (count - 1) / 2) * 0.06;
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
