import { BARRIER_BOXES, COLLISION_BOXES, type BoxDef } from './map.js';
import {
  PLAYER_CROUCH_HEIGHT,
  PLAYER_HEIGHT,
  PLAYER_RADIUS,
  STEP_HEIGHT,
  type HitZone,
  type IceWallSegment,
  type SmokeSnapshot,
  type Vec3,
} from './protocol.js';

export function getActiveBoxes(buyPhase: boolean, dynamicWalls: IceWallSegment[] = []): BoxDef[] {
  const base = buyPhase ? COLLISION_BOXES.concat(BARRIER_BOXES) : COLLISION_BOXES;
  if (dynamicWalls.length === 0) return base;
  const extra: BoxDef[] = dynamicWalls.map((w) => ({
    id: w.id,
    x: w.x,
    y: w.y,
    z: w.z,
    w: w.w,
    h: w.h,
    d: w.d,
    mat: 'concrete',
    collides: true,
    blocksSight: true,
  }));
  return base.concat(extra);
}

export function resolvePlayerPosition(
  x: number,
  y: number,
  z: number,
  crouching: boolean,
  buyPhase: boolean,
  dynamicWalls: IceWallSegment[] = []
): { x: number; y: number; z: number; floorY: number; hitWall: boolean } {
  const boxes = getActiveBoxes(buyPhase, dynamicWalls);
  const pH = crouching ? PLAYER_CROUCH_HEIGHT : PLAYER_HEIGHT;
  let rx = x;
  let ry = y;
  let rz = z;
  let hitWall = false;

  for (let iter = 0; iter < 2; iter++) {
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      const top = b.y + b.h;
      const minY = b.y;
      if (minY >= ry + pH - 0.05) continue;
      if (top <= ry + 0.05) continue;

      const halfW = b.w * 0.5;
      const halfD = b.d * 0.5;
      const minX = b.x - halfW;
      const maxX = b.x + halfW;
      const minZ = b.z - halfD;
      const maxZ = b.z + halfD;

      const closestX = Math.max(minX, Math.min(rx, maxX));
      const closestZ = Math.max(minZ, Math.min(rz, maxZ));
      const dx = rx - closestX;
      const dz = rz - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq < PLAYER_RADIUS * PLAYER_RADIUS) {
        if (top - ry <= STEP_HEIGHT && !b.barrierTeam) continue;
        hitWall = true;
        if (distSq > 1e-8) {
          const dist = Math.sqrt(distSq);
          const overlap = PLAYER_RADIUS - dist;
          rx += (dx / dist) * overlap;
          rz += (dz / dist) * overlap;
        } else {
          const penL = rx - minX;
          const penR = maxX - rx;
          const penB = rz - minZ;
          const penF = maxZ - rz;
          const m = Math.min(penL, penR, penB, penF);
          if (m === penL) rx = minX - PLAYER_RADIUS;
          else if (m === penR) rx = maxX + PLAYER_RADIUS;
          else if (m === penB) rz = minZ - PLAYER_RADIUS;
          else rz = maxZ + PLAYER_RADIUS;
        }
      }
    }
  }

  let floorY = 0;
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (b.barrierTeam) continue;
    const top = b.y + b.h;
    if (top > ry + STEP_HEIGHT + 0.06) continue;
    if (top <= floorY) continue;

    const halfW = b.w * 0.5;
    const halfD = b.d * 0.5;
    if (
      rx + PLAYER_RADIUS * 0.65 > b.x - halfW &&
      rx - PLAYER_RADIUS * 0.65 < b.x + halfW &&
      rz + PLAYER_RADIUS * 0.65 > b.z - halfD &&
      rz - PLAYER_RADIUS * 0.65 < b.z + halfD
    ) {
      floorY = top;
    }
  }

  rx = Math.max(-40.5, Math.min(40.5, rx));
  rz = Math.max(-42.5, Math.min(42.5, rz));
  if (ry < floorY) ry = floorY;

  return { x: rx, y: ry, z: rz, floorY, hitWall };
}

export interface RayHit {
  t: number;
  point: Vec3;
  normal: Vec3;
  box?: BoxDef;
  wallId?: string;
}

export function intersectRayAABB(
  origin: Vec3,
  dir: Vec3,
  minX: number,
  minY: number,
  minZ: number,
  maxX: number,
  maxY: number,
  maxZ: number,
  maxDist: number
): { t: number; normal: Vec3 } | null {
  let tmin = 0;
  let tmax = maxDist;
  let nx = 0;
  let ny = 0;
  let nz = 0;

  if (Math.abs(dir.x) < 1e-8) {
    if (origin.x < minX || origin.x > maxX) return null;
  } else {
    const inv = 1 / dir.x;
    let t1 = (minX - origin.x) * inv;
    let t2 = (maxX - origin.x) * inv;
    let sign = -1;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; sign = 1; }
    if (t1 > tmin) { tmin = t1; nx = sign; ny = 0; nz = 0; }
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }

  if (Math.abs(dir.y) < 1e-8) {
    if (origin.y < minY || origin.y > maxY) return null;
  } else {
    const inv = 1 / dir.y;
    let t1 = (minY - origin.y) * inv;
    let t2 = (maxY - origin.y) * inv;
    let sign = -1;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; sign = 1; }
    if (t1 > tmin) { tmin = t1; nx = 0; ny = sign; nz = 0; }
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }

  if (Math.abs(dir.z) < 1e-8) {
    if (origin.z < minZ || origin.z > maxZ) return null;
  } else {
    const inv = 1 / dir.z;
    let t1 = (minZ - origin.z) * inv;
    let t2 = (maxZ - origin.z) * inv;
    let sign = -1;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; sign = 1; }
    if (t1 > tmin) { tmin = t1; nx = 0; ny = 0; nz = sign; }
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }

  if (tmin < 0 || tmin > maxDist) return null;
  return { t: tmin, normal: { x: nx, y: ny, z: nz } };
}

export function raycastMap(
  origin: Vec3,
  dir: Vec3,
  maxDist: number,
  dynamicWalls: IceWallSegment[] = []
): RayHit | null {
  let best: RayHit | null = null;

  if (dir.y < -1e-6 && origin.y > 0) {
    const t = -origin.y / dir.y;
    if (t >= 0 && t <= maxDist) {
      best = {
        t,
        point: { x: origin.x + dir.x * t, y: 0, z: origin.z + dir.z * t },
        normal: { x: 0, y: 1, z: 0 },
      };
    }
  }

  const limit = () => (best ? best.t : maxDist);

  for (let i = 0; i < COLLISION_BOXES.length; i++) {
    const b = COLLISION_BOXES[i];
    if (!b.blocksSight) continue;
    const hit = intersectRayAABB(
      origin,
      dir,
      b.x - b.w * 0.5,
      b.y,
      b.z - b.d * 0.5,
      b.x + b.w * 0.5,
      b.y + b.h,
      b.z + b.d * 0.5,
      limit()
    );
    if (hit) {
      best = {
        t: hit.t,
        point: { x: origin.x + dir.x * hit.t, y: origin.y + dir.y * hit.t, z: origin.z + dir.z * hit.t },
        normal: hit.normal,
        box: b,
      };
    }
  }

  for (let i = 0; i < dynamicWalls.length; i++) {
    const w = dynamicWalls[i];
    const hit = intersectRayAABB(
      origin,
      dir,
      w.x - w.w * 0.5,
      w.y,
      w.z - w.d * 0.5,
      w.x + w.w * 0.5,
      w.y + w.h,
      w.z + w.d * 0.5,
      limit()
    );
    if (hit) {
      best = {
        t: hit.t,
        point: { x: origin.x + dir.x * hit.t, y: origin.y + dir.y * hit.t, z: origin.z + dir.z * hit.t },
        normal: hit.normal,
        wallId: w.id,
      };
    }
  }

  return best;
}

export function raycastPlayerHitbox(
  origin: Vec3,
  dir: Vec3,
  px: number,
  py: number,
  pz: number,
  crouching: boolean,
  maxDist: number
): { t: number; zone: HitZone } | null {
  const height = crouching ? PLAYER_CROUCH_HEIGHT : PLAYER_HEIGHT;
  const headRadius = 0.255;
  const headCenterY = py + height - 0.2;

  let bestT = maxDist;
  let bestZone: HitZone | null = null;

  const ox = origin.x - px;
  const oy = origin.y - headCenterY;
  const oz = origin.z - pz;
  const b = ox * dir.x + oy * dir.y + oz * dir.z;
  const c = ox * ox + oy * oy + oz * oz - headRadius * headRadius;
  const disc = b * b - c;
  if (disc >= 0) {
    const t = -b - Math.sqrt(disc);
    if (t >= 0 && t < bestT) {
      bestT = t;
      bestZone = 'head';
    }
  }

  const bodyMinY = crouching ? py + 0.36 : py + 0.68;
  const bodyMaxY = headCenterY - 0.14;
  const torsoHit = intersectRayAABB(origin, dir, px - 0.34, bodyMinY, pz - 0.34, px + 0.34, bodyMaxY, pz + 0.34, bestT);
  if (torsoHit && torsoHit.t < bestT) {
    bestT = torsoHit.t;
    bestZone = 'body';
  }

  const legsHit = intersectRayAABB(origin, dir, px - 0.29, py, pz - 0.29, px + 0.29, bodyMinY, pz + 0.29, bestT);
  if (legsHit && legsHit.t < bestT) {
    bestT = legsHit.t;
    bestZone = 'legs';
  }

  return bestZone ? { t: bestT, zone: bestZone } : null;
}

export function hasLineOfSight(
  a: Vec3,
  b: Vec3,
  smokes: SmokeSnapshot[] = [],
  dynamicWalls: IceWallSegment[] = []
): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (dist < 1e-3) return true;
  const dir = { x: dx / dist, y: dy / dist, z: dz / dist };

  if (raycastMap(a, dir, dist - 0.05, dynamicWalls)) return false;

  for (let i = 0; i < smokes.length; i++) {
    const s = smokes[i];
    const sx = s.x - a.x;
    const sy = s.y + 1.5 - a.y;
    const sz = s.z - a.z;
    const proj = Math.max(0, Math.min(dist, sx * dir.x + sy * dir.y + sz * dir.z));
    const cx = a.x + dir.x * proj - s.x;
    const cy = a.y + dir.y * proj - (s.y + 1.5);
    const cz = a.z + dir.z * proj - s.z;
    const r = s.radius * 0.85;
    if (cx * cx + cy * cy + cz * cz <= r * r) return false;
  }
  return true;
}

export function normalizeVec(v: Vec3): Vec3 {
  const len = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
  if (len < 1e-8) return { x: 0, y: 0, z: -1 };
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

export function applySpread(dir: Vec3, spreadRad: number): Vec3 {
  if (spreadRad <= 0) return normalizeVec(dir);
  const f = normalizeVec(dir);
  const up = Math.abs(f.y) > 0.9 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 };
  const rx = up.y * f.z - up.z * f.y;
  const ry = up.z * f.x - up.x * f.z;
  const rz = up.x * f.y - up.y * f.x;
  const rLen = Math.sqrt(rx * rx + ry * ry + rz * rz) || 1;
  const r = { x: rx / rLen, y: ry / rLen, z: rz / rLen };
  const u = {
    x: f.y * r.z - f.z * r.y,
    y: f.z * r.x - f.x * r.z,
    z: f.x * r.y - f.y * r.x,
  };
  const angle = Math.random() * Math.PI * 2;
  const radius = Math.sqrt(Math.random()) * Math.tan(spreadRad);
  return normalizeVec({
    x: f.x + (r.x * Math.cos(angle) + u.x * Math.sin(angle)) * radius,
    y: f.y + (r.y * Math.cos(angle) + u.y * Math.sin(angle)) * radius,
    z: f.z + (r.z * Math.cos(angle) + u.z * Math.sin(angle)) * radius,
  });
}
