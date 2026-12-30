import * as THREE from 'three';
import { BOARD_SPACES, COLOR_GROUPS, inkOnGroup, isOwnable } from '../game/boardData';

const CARD_W = 1.06;
const CARD_H = 1.44;
const CARD_T = 0.018;
const COLUMN = 1.15;
const OWNER_GAP = 0.45; // between two players on the same side
const MAX_ROW = 12.4; // widest row, first card's middle to the last's
const NAME_STRIP = 0.37; // how much of a covered card stays visible
const TABLE_Y = -0.322;
const EDGE = 6.95; // just clear of the board's wooden frame
const TEX_W = 340;
const TEX_H = 462;
const STRIP_PX = Math.round((NAME_STRIP / CARD_H) * TEX_H);

const GROUP_ORDER = [
  'brown', 'lightblue', 'pink', 'orange', 'red', 'yellow', 'green', 'darkblue', 'railroad', 'utility'
];
// Where each player sits, as a turn of the table; the first seat is nearest the camera
const SEATS = {
  1: [0],
  2: [0, Math.PI],
  3: [0, -Math.PI / 2, Math.PI],
  4: [0, -Math.PI / 2, Math.PI, Math.PI / 2]
};
const UP = new THREE.Vector3(0, 1, 0);
const FACE_DOWN = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI);

function wrapName(ctx, name, maxWidth) {
  const lines = [];
  name.split(' ').forEach((word) => {
    const joined = lines.length ? `${lines[lines.length - 1]} ${word}` : word;
    if (lines.length && ctx.measureText(joined).width <= maxWidth) lines[lines.length - 1] = joined;
    else lines.push(word);
  });
  return lines;
}

/** Name in the strip that stays visible when another deed is laid over this one. */
function drawName(ctx, name, color) {
  const maxWidth = TEX_W - 44;
  let size = 46;
  let lines;
  do {
    size -= 2;
    ctx.font = `800 ${size}px Inter, sans-serif`;
    lines = wrapName(ctx, name.toUpperCase(), maxWidth);
  } while (size > 22 && (lines.length > 2 || lines.some((l) => ctx.measureText(l).width > maxWidth)));
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const middle = 12 + (STRIP_PX - 14) / 2;
  lines.forEach((line, i) => {
    ctx.fillText(line, TEX_W / 2, middle + (i - (lines.length - 1) / 2) * size * 1.02);
  });
}

function rentRows(space) {
  if (space.type === 'railroad') return [['1 owned', '$25'], ['2 owned', '$50'], ['3 owned', '$100'], ['4 owned', '$200']];
  if (space.type === 'utility') return [['1 owned', '4 × dice'], ['2 owned', '10 × dice']];
  return [
    ['Rent', `$${space.rent[0]}`],
    ...[1, 2, 3, 4].map((n) => [`${n} house${n > 1 ? 's' : ''}`, `$${space.rent[n]}`]),
    ['Hotel', `$${space.rent[5]}`]
  ];
}

function cardTexture(draw) {
  const canvas = document.createElement('canvas');
  canvas.width = TEX_W;
  canvas.height = TEX_H;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fbf8f0';
  ctx.fillRect(0, 0, TEX_W, TEX_H);
  draw(ctx);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createFrontTexture(space) {
  return cardTexture((ctx) => {
    ctx.fillStyle = COLOR_GROUPS[space.group].hex;
    ctx.fillRect(12, 12, TEX_W - 24, STRIP_PX - 14);
    drawName(ctx, space.name, inkOnGroup(space.group));
    ctx.strokeStyle = '#1c1917';
    ctx.lineWidth = 4;
    ctx.strokeRect(12, 12, TEX_W - 24, TEX_H - 24);

    const rows = rentRows(space);
    const top = STRIP_PX + 34;
    const step = Math.min(46, (TEX_H - top - 66) / (rows.length - 1));
    ctx.fillStyle = '#1c1917';
    ctx.textBaseline = 'middle';
    rows.forEach(([label, value], i) => {
      ctx.font = '600 27px Inter, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(label, 32, top + i * step);
      ctx.font = '800 27px Inter, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(value, TEX_W - 32, top + i * step);
    });
    ctx.font = '600 21px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`Mortgage $${Math.floor(space.price / 2)}`, TEX_W / 2, TEX_H - 34);
  });
}

function createBackTexture(space) {
  return cardTexture((ctx) => {
    drawName(ctx, space.name, '#b91c1c');
    ctx.strokeStyle = '#b91c1c';
    ctx.lineWidth = 4;
    ctx.strokeRect(12, 12, TEX_W - 24, TEX_H - 24);
    ctx.fillStyle = '#b91c1c';
    ctx.textAlign = 'center';
    ctx.font = '800 40px Inter, sans-serif';
    ctx.fillText('MORTGAGED', TEX_W / 2, 236);
    ctx.font = '600 28px Inter, sans-serif';
    ctx.fillText(`for $${Math.floor(space.price / 2)}`, TEX_W / 2, 282);
    ctx.fillText('No rent', TEX_W / 2, 358);
  });
}

/** Title deeds lying on the table in front of whoever owns them. */
export class DeedTable {
  constructor(scene) {
    this.scene = scene;
    this.cards = {}; // spaceId -> { mesh, ownerId, spot, move }
    this.meshes = []; // for picking
    this.heldId = null;
    this.hoveredId = null;
    this.nearReach = 0;
    this.geometry = new THREE.BoxGeometry(CARD_W, CARD_T, CARD_H);
    this.edgeMaterial = new THREE.MeshStandardMaterial({ color: 0xe8e1d0, roughness: 0.8 });
  }

  createCard(space) {
    // Toned down so the table light doesn't bleach the colour bars
    const paper = (map) => new THREE.MeshStandardMaterial({ map, color: 0xb8b8b8, roughness: 0.85, metalness: 0 });
    const edge = this.edgeMaterial;
    const mesh = new THREE.Mesh(this.geometry, [
      edge, edge, paper(createFrontTexture(space)), paper(createBackTexture(space)), edge, edge
    ]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData = { spaceId: space.id };
    this.scene.add(mesh);
    this.meshes.push(mesh);
    return mesh;
  }

  removeCard(spaceId) {
    const { mesh } = this.cards[spaceId];
    this.scene.remove(mesh);
    [mesh.material[2], mesh.material[3]].forEach((m) => {
      m.map.dispose();
      m.dispose();
    });
    this.meshes = this.meshes.filter((m) => m !== mesh);
    delete this.cards[spaceId];
  }

  clear() {
    Object.keys(this.cards).forEach((id) => this.removeCard(id));
    this.nearReach = 0;
    this.heldId = null;
    this.hoveredId = null;
  }

  /** Reprint the cards after the property names change. */
  reprint() {
    Object.entries(this.cards).forEach(([id, { mesh }]) => {
      [createFrontTexture, createBackTexture].forEach((print, i) => {
        const material = mesh.material[2 + i];
        material.map.dispose();
        material.map = print(BOARD_SPACES[id]);
      });
    });
  }

  /** Where every owned deed belongs, by space id. */
  layout(gameState, viewerId) {
    const { players, properties } = gameState;
    const first = Math.max(0, players.findIndex((p) => p.id === viewerId));
    const seats = SEATS[Math.min(4, players.length)];
    const spots = {};
    this.nearReach = 0;

    // With more than four players, people sharing a side lay their deeds next to each other
    const sides = seats.map((turn) => ({ turn, stacks: [] }));
    players.forEach((player, idx) => {
      const { stacks } = sides[((idx - first + players.length) % players.length) % seats.length];
      GROUP_ORDER.forEach((group) => {
        const spaces = BOARD_SPACES.filter(
          (s) => isOwnable(s) && s.group === group && properties[s.id]?.ownerId === player.id
        );
        if (spaces.length) stacks.push({ ownerId: player.id, spaces });
      });
    });

    sides.forEach(({ turn, stacks }) => {
      let width = 0;
      stacks.forEach((stack, i) => {
        if (i) width += stacks[i - 1].ownerId === stack.ownerId ? COLUMN : COLUMN + OWNER_GAP;
        stack.x = width;
      });
      const squeeze = Math.min(1, MAX_ROW / (width || 1));

      stacks.forEach(({ ownerId, spaces, x }, column) => {
        spaces.forEach((space, depth) => {
          const local = new THREE.Vector3(
            (x - width / 2) * squeeze,
            // Squeezed columns overlap, so each lies a little above the one before
            TABLE_Y + CARD_T / 2 + depth * (CARD_T + 0.004) + (squeeze < 1 ? column * 0.003 : 0),
            EDGE + CARD_H / 2 + depth * NAME_STRIP
          );
          if (turn === 0) this.nearReach = Math.max(this.nearReach, local.z + CARD_H / 2);
          // Laid down by hand, so never perfectly square
          const askew = (((space.id * 37) % 11) - 5) * 0.0045;
          const quat = new THREE.Quaternion().setFromAxisAngle(UP, turn + askew);
          if (properties[space.id].mortgaged) quat.multiply(FACE_DOWN);
          spots[space.id] = { ownerId, pos: local.applyAxisAngle(UP, turn), quat };
        });
      });
    });
    return spots;
  }

  /** Match the table to `gameState`; `from(spaceId)` is where a newly bought deed comes from. */
  sync(gameState, viewerId, { from, instant }) {
    const spots = this.layout(gameState, viewerId);
    Object.keys(this.cards).forEach((id) => {
      if (!spots[id]) this.removeCard(id);
    });

    Object.entries(spots).forEach(([id, spot]) => {
      let card = this.cards[id];
      const isNew = !card;
      if (isNew) {
        const mesh = this.createCard(BOARD_SPACES[id]);
        mesh.position.copy(from(Number(id)));
        mesh.quaternion.copy(spot.quat);
        card = { mesh, ownerId: null, spot };
        this.cards[id] = card;
      }
      const sameSpot = !isNew && card.spot.pos.equals(spot.pos) && card.spot.quat.equals(spot.quat);
      const changedHands = card.ownerId !== spot.ownerId;
      const flipped = Math.abs(card.spot.quat.dot(spot.quat)) < 0.5;
      card.ownerId = spot.ownerId;
      card.spot = spot;
      if (instant) this.settle(card);
      else if (!sameSpot) {
        this.send(card, changedHands ? { lift: 2.4, duration: 0.85 } : { lift: flipped ? 0.9 : 0.12, duration: 0.42 });
      }
    });
  }

  settle(card) {
    card.move = null;
    card.mesh.position.copy(card.spot.pos);
    card.mesh.quaternion.copy(card.spot.quat);
  }

  send(card, { lift, duration }) {
    card.move = {
      age: 0,
      lift,
      duration,
      fromPos: card.mesh.position.clone(),
      fromQuat: card.mesh.quaternion.clone()
    };
  }

  /** The deed being read is in someone's hand, so its place on the table is empty. */
  hold(spaceId, instant) {
    if (this.heldId === spaceId) return;
    const returned = this.cards[this.heldId];
    this.heldId = spaceId;
    if (!returned) return;
    if (instant) this.settle(returned);
    else {
      returned.mesh.position.copy(returned.spot.pos).add(new THREE.Vector3(0, 1.1, 0));
      this.send(returned, { lift: 0, duration: 0.3 });
    }
  }

  update(dt) {
    Object.entries(this.cards).forEach(([id, card]) => {
      const { mesh, move, spot } = card;
      mesh.visible = Number(id) !== this.heldId;
      if (move) {
        move.age += dt;
        const p = Math.min(1, move.age / move.duration);
        const glide = p * p * (3 - 2 * p);
        mesh.position.lerpVectors(move.fromPos, spot.pos, glide);
        mesh.position.y += Math.sin(p * Math.PI) * move.lift;
        mesh.quaternion.slerpQuaternions(move.fromQuat, spot.quat, glide);
        if (p >= 1) this.settle(card);
        return;
      }
      const target = spot.pos.y + (Number(id) === this.hoveredId ? 0.14 : 0);
      mesh.position.y += (target - mesh.position.y) * Math.min(1, dt * 14);
    });
  }

  dispose() {
    this.clear();
    this.geometry.dispose();
    this.edgeMaterial.dispose();
  }
}
