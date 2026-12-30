import * as CANNON from 'cannon-es';

/**
 * Physical dice throws with a known, fair result.
 *
 * The roll is decided first (uniform 1-6 per die). The throw is then simulated as rigid bodies
 * and recorded, and the printed faces are rotated by a cube symmetry so the side that physically
 * lands up carries the rolled number. The motion is never steered, and every client that receives
 * the same throw spec replays the same throw.
 */
export const DIE_SIZE = 0.7;
export const FELT_Y = 0.07;
export const DIE_REST_Y = FELT_Y + DIE_SIZE / 2;

const STEP = 1 / 120;
const MAX_STEPS = 420;
const STRIDE = 7; // x, y, z, qx, qy, qz, qw
const SETTLE_FRAMES = 14;
const MAX_ATTEMPTS = 24;
const WALL = 4.3;

// Face printed on each local side of the die (matches the material order in BoardScene.buildDice)
const FACE_NORMALS = {
  1: [0, 1, 0],
  2: [0, 0, 1],
  3: [1, 0, 0],
  4: [-1, 0, 0],
  5: [0, 0, -1],
  6: [0, -1, 0]
};

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const finite = (v, fallback) => (Number.isFinite(v) ? v : fallback);

/** angle 0 throws straight across the board, away from the camera. */
export function createThrowSpec({ power, angle, x, z } = {}) {
  return {
    seed: Math.floor(Math.random() * 0xffffffff),
    power: clamp(finite(power, 0.35 + Math.random() * 0.4), 0, 1),
    angle: finite(angle, (Math.random() - 0.5) * 0.7),
    x: clamp(finite(x, 0), -3.4, 3.4),
    z: clamp(finite(z, 3.1), -3.4, 3.4)
  };
}

function simulate(spec, seed) {
  const rand = mulberry32(seed);
  const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -34, 0), allowSleep: true });
  world.solver.iterations = 24;

  const dieMat = new CANNON.Material('die');
  const feltMat = new CANNON.Material('felt');
  const woodMat = new CANNON.Material('wood');
  world.addContactMaterial(new CANNON.ContactMaterial(dieMat, feltMat, { friction: 0.32, restitution: 0.34 }));
  world.addContactMaterial(new CANNON.ContactMaterial(dieMat, woodMat, { friction: 0.12, restitution: 0.5 }));
  world.addContactMaterial(new CANNON.ContactMaterial(dieMat, dieMat, { friction: 0.12, restitution: 0.5 }));

  const addStatic = (shape, material, surface, place) => {
    const body = new CANNON.Body({ mass: 0, material, shape });
    body.surface = surface;
    place(body);
    world.addBody(body);
  };

  addStatic(new CANNON.Plane(), feltMat, 'felt', (b) => {
    b.position.set(0, FELT_Y, 0);
    b.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
  });
  // Raised edge around the felt, tall enough that a hard throw stays on the board
  [
    [WALL, 0, -Math.PI / 2],
    [-WALL, 0, Math.PI / 2],
    [0, WALL, Math.PI],
    [0, -WALL, 0]
  ].forEach(([x, z, rotY]) => {
    addStatic(new CANNON.Plane(), woodMat, 'wood', (b) => {
      b.position.set(x, 0, z);
      b.quaternion.setFromEuler(0, rotY, 0);
    });
  });
  // The two card decks are solid obstacles
  [2.22, -2.22].forEach((p) => {
    addStatic(new CANNON.Box(new CANNON.Vec3(0.93, 0.2, 0.62)), woodMat, 'wood', (b) => {
      b.position.set(p, 0.14, p);
      b.quaternion.setFromEuler(0, Math.PI / 4, 0);
    });
  });

  const dirX = Math.sin(spec.angle);
  const dirZ = -Math.cos(spec.angle);
  const speed = 6 + spec.power * 9;
  const spin = 9 + spec.power * 11;
  const half = DIE_SIZE / 2;
  const impacts = [];
  let step = 0;

  const dice = [-1, 1].map((side) => {
    const body = new CANNON.Body({
      mass: 1,
      material: dieMat,
      shape: new CANNON.Box(new CANNON.Vec3(half, half, half)),
      linearDamping: 0.06,
      angularDamping: 0.1,
      sleepSpeedLimit: 0.22,
      sleepTimeLimit: 0.1
    });
    body.surface = 'die';
    body.position.set(spec.x - dirZ * side * 0.56, 2.5 + rand() * 0.25, spec.z + dirX * side * 0.56);
    body.quaternion.setFromEuler(rand() * 6.28, rand() * 6.28, rand() * 6.28);
    const v = speed * (0.88 + rand() * 0.24);
    const stray = (rand() - 0.5) * 1.8;
    body.velocity.set(dirX * v - dirZ * stray, -0.5 + rand() * 1.8, dirZ * v + dirX * stray);
    body.angularVelocity.set(dirZ * spin + (rand() - 0.5) * 10, (rand() - 0.5) * 12, -dirX * spin + (rand() - 0.5) * 10);
    world.addBody(body);
    return body;
  });

  dice.forEach((body, i) => {
    let lastHit = -99;
    body.addEventListener('collide', (e) => {
      if (e.body.surface === 'die' && i === 1) return; // count die-on-die once
      const strength = Math.abs(e.contact.getImpactVelocityAlongNormal());
      if (strength < 0.7 || step - lastHit < 5) return;
      lastHit = step;
      impacts.push({ t: step * STEP, surface: e.body.surface, strength: Math.min(1, strength / 13) });
    });
  });

  const tracks = dice.map(() => []);
  const record = () =>
    dice.forEach((b, i) => {
      const { position: p, quaternion: q } = b;
      tracks[i].push(p.x, p.y, p.z, q.x, q.y, q.z, q.w);
    });

  record();
  while (step < MAX_STEPS) {
    step += 1;
    world.step(STEP);
    record();
    if (dice.every((b) => b.sleepState === CANNON.Body.SLEEPING)) break;
  }

  const restUps = dice.map(upAxis);
  const settled =
    dice.every((b) => b.sleepState === CANNON.Body.SLEEPING && Math.abs(b.position.y - DIE_REST_Y) < 0.03) &&
    restUps.every((u) => u.dot > 0.998);
  return { tracks, impacts, restUps, settled, frames: step + 1 };
}

/** Which local side of the die points up, and how level it is. */
function upAxis(body) {
  let best = { axis: null, dot: -2 };
  for (const n of Object.values(FACE_NORMALS)) {
    const world = body.quaternion.vmult(new CANNON.Vec3(...n));
    if (world.y > best.dot) best = { axis: n, dot: world.y };
  }
  return best;
}

/** Cube rotation carrying the printed `value` onto the side that landed up. */
function faceOffset(value, axis) {
  const from = new CANNON.Vec3(...FACE_NORMALS[value]);
  const to = new CANNON.Vec3(...axis);
  const q = new CANNON.Quaternion();
  const d = from.dot(to);
  if (d > 0.5) return q;
  if (d < -0.5) {
    // Opposite faces: half turn around any perpendicular side
    q.setFromAxisAngle(new CANNON.Vec3(from.y || from.z ? 1 : 0, from.x ? 1 : 0, 0), Math.PI);
    return q;
  }
  q.setFromAxisAngle(from.cross(to), Math.PI / 2);
  return q;
}

/**
 * @returns {{ duration: number, impacts: Array<{t:number, surface:string, strength:number}>,
 *             sample: (die:number, t:number, out:{position, quaternion}) => void }}
 */
export function planThrow(spec, values) {
  let sim = null;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    // A cocked die (leaning on a deck, stacked) is a mis-throw, as it is at a real table
    sim = simulate(spec, (spec.seed + attempt * 7919) >>> 0);
    if (sim.settled) break;
  }

  const { tracks, frames, restUps, impacts } = sim;
  const offsets = values.map((v, i) => faceOffset(v, restUps[i].axis));

  // Ease out the last fraction of a degree so each die ends perfectly flat on the felt
  tracks.forEach((track, i) => {
    const end = (frames - 1) * STRIDE;
    const endQ = new CANNON.Quaternion(track[end + 3], track[end + 4], track[end + 5], track[end + 6]);
    const up = endQ.vmult(new CANNON.Vec3(...restUps[i].axis));
    const level = new CANNON.Quaternion().setFromVectors(up, new CANNON.Vec3(0, 1, 0));
    const identity = new CANNON.Quaternion();
    const dy = DIE_REST_Y - track[end + 1];
    for (let f = Math.max(0, frames - SETTLE_FRAMES); f < frames; f++) {
      const k = 1 - (frames - 1 - f) / SETTLE_FRAMES;
      const o = f * STRIDE;
      const q = identity
        .slerp(level, k)
        .mult(new CANNON.Quaternion(track[o + 3], track[o + 4], track[o + 5], track[o + 6]));
      track[o + 1] += dy * k;
      track[o + 3] = q.x;
      track[o + 4] = q.y;
      track[o + 5] = q.z;
      track[o + 6] = q.w;
    }
  });

  const a = new CANNON.Quaternion();
  const b = new CANNON.Quaternion();
  const sample = (die, t, out) => {
    const track = tracks[die];
    const f = clamp(t / STEP, 0, frames - 1);
    const i0 = Math.floor(f);
    const k = f - i0;
    const o = i0 * STRIDE;
    const n = Math.min(frames - 1, i0 + 1) * STRIDE;
    out.position.set(
      track[o] + (track[n] - track[o]) * k,
      track[o + 1] + (track[n + 1] - track[o + 1]) * k,
      track[o + 2] + (track[n + 2] - track[o + 2]) * k
    );
    a.set(track[o + 3], track[o + 4], track[o + 5], track[o + 6]);
    b.set(track[n + 3], track[n + 4], track[n + 5], track[n + 6]);
    const q = a.slerp(b, k).mult(offsets[die]);
    out.quaternion.set(q.x, q.y, q.z, q.w);
  };

  return { duration: (frames - 1) * STEP, impacts, sample, settled: sim.settled };
}
