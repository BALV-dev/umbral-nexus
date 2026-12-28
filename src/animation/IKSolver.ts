/**
 * Solvers de Cinemática Inversa puros (sin DOM ni Three.js):
 * - Two-Bone IK analítico (Ley de Cosenos, preservación exacta de l1 y l2, cero NaN).
 * - FABRIK iterativo (Aristidou & Lasenby, 2011) para colas de dragón, tentáculos y cadenas.
 * - Look-At distribuido en columna/cuello/cabeza con límites anatómicos.
 */
import { clamp, smoothstep } from './SpringMath';

export interface AnimVec3 {
  x: number;
  y: number;
  z: number;
}

export interface TwoBoneIKResult {
  mid: AnimVec3;
  end: AnimVec3;
  reachable: boolean;
}

export interface LookAtWeights {
  spine1Yaw: number;
  spine2Yaw: number;
  neckYaw: number;
  headYaw: number;
  spine1Pitch: number;
  spine2Pitch: number;
  neckPitch: number;
  headPitch: number;
  blend: number;
}

const EPS = 1e-6;

/**
 * Resuelve Two-Bone IK analítico preservando exactamente las longitudes l1 = |mid-root| y l2 = |end-mid|.
 * Si el objetivo es inalcanzable o está colapsado, extiende/pliega de forma segura sin producir NaN.
 */
export function solveTwoBoneIK(
  root: AnimVec3,
  mid: AnimVec3,
  end: AnimVec3,
  target: AnimVec3,
  poleDir: AnimVec3,
  outMid?: AnimVec3,
  outEnd?: AnimVec3,
): TwoBoneIKResult {
  const mOut = outMid ?? { x: 0, y: 0, z: 0 };
  const eOut = outEnd ?? { x: 0, y: 0, z: 0 };

  const isFinVec = (v: AnimVec3): boolean =>
    Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);

  if (!isFinVec(root) || !isFinVec(mid) || !isFinVec(end) || !isFinVec(target) || !isFinVec(poleDir)) {
    const safeMid = isFinVec(mid) ? mid : isFinVec(root) ? root : { x: 0, y: 0, z: 0 };
    const safeEnd = isFinVec(end) ? end : safeMid;
    mOut.x = safeMid.x;
    mOut.y = safeMid.y;
    mOut.z = safeMid.z;
    eOut.x = safeEnd.x;
    eOut.y = safeEnd.y;
    eOut.z = safeEnd.z;
    return { mid: mOut, end: eOut, reachable: false };
  }

  const l1 = Math.hypot(mid.x - root.x, mid.y - root.y, mid.z - root.z);
  const l2 = Math.hypot(end.x - mid.x, end.y - mid.y, end.z - mid.z);

  if (l1 < EPS || l2 < EPS) {
    mOut.x = mid.x;
    mOut.y = mid.y;
    mOut.z = mid.z;
    eOut.x = end.x;
    eOut.y = end.y;
    eOut.z = end.z;
    return { mid: mOut, end: eOut, reachable: false };
  }

  let tx = target.x - root.x;
  let ty = target.y - root.y;
  let tz = target.z - root.z;
  const rawDist = Math.hypot(tx, ty, tz);

  // Dirección base root -> target (fallback si target coincide con root)
  let dirX = 0;
  let dirY = -1;
  let dirZ = 0;
  if (rawDist > EPS) {
    dirX = tx / rawDist;
    dirY = ty / rawDist;
    dirZ = tz / rawDist;
  } else {
    const curX = end.x - root.x;
    const curY = end.y - root.y;
    const curZ = end.z - root.z;
    const curLen = Math.hypot(curX, curY, curZ);
    if (curLen > EPS) {
      dirX = curX / curLen;
      dirY = curY / curLen;
      dirZ = curZ / curLen;
    }
  }

  const maxReach = l1 + l2;
  const minReach = Math.abs(l1 - l2);
  const reachable = rawDist >= minReach + EPS && rawDist <= maxReach - EPS;

  // Caso extensión total (objetivo más allá de l1 + l2)
  if (rawDist >= maxReach - EPS) {
    mOut.x = root.x + dirX * l1;
    mOut.y = root.y + dirY * l1;
    mOut.z = root.z + dirZ * l1;
    eOut.x = root.x + dirX * maxReach;
    eOut.y = root.y + dirY * maxReach;
    eOut.z = root.z + dirZ * maxReach;
    return { mid: mOut, end: eOut, reachable: false };
  }

  // Clamp seguro para la ley de cosenos
  const d = clamp(rawDist, Math.max(minReach + EPS, EPS), maxReach - EPS);

  // Eje perpendicular del plano de flexión proyectando poleDir contra dir
  let px = poleDir.x;
  let py = poleDir.y;
  let pz = poleDir.z;
  let dotPole = px * dirX + py * dirY + pz * dirZ;
  px -= dotPole * dirX;
  py -= dotPole * dirY;
  pz -= dotPole * dirZ;
  let pLen = Math.hypot(px, py, pz);

  if (pLen < EPS) {
    // Fallback ortogonal determinista cuando poleDir es colineal con root->target
    const ax = Math.abs(dirY) < 0.9 ? 0 : 1;
    const ay = Math.abs(dirY) < 0.9 ? 1 : 0;
    const az = 0;
    px = ay * dirZ - az * dirY;
    py = az * dirX - ax * dirZ;
    pz = ax * dirY - ay * dirX;
    pLen = Math.hypot(px, py, pz);
    if (pLen < EPS) {
      px = 0;
      py = 0;
      pz = 1;
      pLen = 1;
    }
  }
  px /= pLen;
  py /= pLen;
  pz /= pLen;

  // Ley de cosenos para proyección a lo largo de dir y altura perpendicular h
  const cosAngle = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
  const sinAngle = Math.sqrt(Math.max(0, 1 - cosAngle * cosAngle));
  const along = l1 * cosAngle;
  const perp = l1 * sinAngle;

  mOut.x = root.x + dirX * along + px * perp;
  mOut.y = root.y + dirY * along + py * perp;
  mOut.z = root.z + dirZ * along + pz * perp;

  // Efector final exactamente a distancia d (conserva l2 por construcción geométrica)
  eOut.x = root.x + dirX * d;
  eOut.y = root.y + dirY * d;
  eOut.z = root.z + dirZ * d;

  return { mid: mOut, end: eOut, reachable };
}

/**
 * FABRIK (Forward And Backward Reaching Inverse Kinematics — Aristidou & Lasenby, 2011).
 * Modifica `positions` en sitio con cero allocaciones.
 *
 * @param positions Array de `n + 1` nodos (positions[0] es la raíz fija).
 * @param lengths   Array de `n` longitudes de segmento.
 * @param target    Posición objetivo de la punta.
 * @param maxIter   Iteraciones máximas (por defecto 8).
 * @param tol       Tolerancia de convergencia en metros (por defecto 1e-3).
 * @returns Número de iteraciones realizadas.
 */
export function solveFABRIK(
  positions: AnimVec3[],
  lengths: readonly number[],
  target: AnimVec3,
  maxIter = 8,
  tol = 1e-3,
): number {
  const count = positions.length;
  const segCount = Math.min(lengths.length, count - 1);
  if (segCount <= 0) return 0;
  if (!Number.isFinite(target.x) || !Number.isFinite(target.y) || !Number.isFinite(target.z)) {
    return 0;
  }

  const baseX = positions[0].x;
  const baseY = positions[0].y;
  const baseZ = positions[0].z;
  if (!Number.isFinite(baseX) || !Number.isFinite(baseY) || !Number.isFinite(baseZ)) {
    return 0;
  }

  let totalLen = 0;
  for (let i = 0; i < segCount; i++) {
    const rawLen = lengths[i];
    if (!Number.isFinite(rawLen) || rawLen < 0) return 0;
    totalLen += rawLen;
  }

  let dx = target.x - baseX;
  let dy = target.y - baseY;
  let dz = target.z - baseZ;
  const distToTarget = Math.hypot(dx, dy, dz);

  // Objetivo inalcanzable: extensión recta segura hacia target (cero NaN)
  if (distToTarget >= totalLen - EPS) {
    let dirX = 0;
    let dirY = 1;
    let dirZ = 0;
    if (distToTarget > EPS) {
      dirX = dx / distToTarget;
      dirY = dy / distToTarget;
      dirZ = dz / distToTarget;
    }
    let acc = 0;
    for (let i = 1; i <= segCount; i++) {
      acc += Math.max(lengths[i - 1], 0);
      positions[i].x = baseX + dirX * acc;
      positions[i].y = baseY + dirY * acc;
      positions[i].z = baseZ + dirZ * acc;
    }
    return 1;
  }

  // Objetivo alcanzable: iteraciones forward + backward
  const last = segCount;
  const tolSq = tol * tol;
  let iter = 0;

  while (iter < maxIter) {
    iter++;

    // Forward pass (punta -> raíz)
    positions[last].x = target.x;
    positions[last].y = target.y;
    positions[last].z = target.z;
    for (let i = last - 1; i >= 0; i--) {
      const next = positions[i + 1];
      const cur = positions[i];
      dx = cur.x - next.x;
      dy = cur.y - next.y;
      dz = cur.z - next.z;
      const r = Math.hypot(dx, dy, dz);
      const l = Math.max(lengths[i], 0);
      if (r > EPS) {
        const s = l / r;
        cur.x = next.x + dx * s;
        cur.y = next.y + dy * s;
        cur.z = next.z + dz * s;
      } else {
        cur.x = next.x;
        cur.y = next.y - l;
        cur.z = next.z;
      }
    }

    // Backward pass (raíz -> punta)
    positions[0].x = baseX;
    positions[0].y = baseY;
    positions[0].z = baseZ;
    for (let i = 0; i < last; i++) {
      const cur = positions[i];
      const next = positions[i + 1];
      dx = next.x - cur.x;
      dy = next.y - cur.y;
      dz = next.z - cur.z;
      const r = Math.hypot(dx, dy, dz);
      const l = Math.max(lengths[i], 0);
      if (r > EPS) {
        const s = l / r;
        next.x = cur.x + dx * s;
        next.y = cur.y + dy * s;
        next.z = cur.z + dz * s;
      } else {
        next.x = cur.x;
        next.y = cur.y + l;
        next.z = cur.z;
      }
    }

    const ex = positions[last].x - target.x;
    const ey = positions[last].y - target.y;
    const ez = positions[last].z - target.z;
    if (ex * ex + ey * ey + ez * ez <= tolSq) break;
  }

  return iter;
}

/**
 * Calcula pesos distribuidos Look-At para columna (20% / 30%), cuello (20%) y cabeza (30%).
 * Atenúa suavemente hacia 0 si el objetivo queda detrás de la espalda (|yaw| > 110°).
 */
export function computeLookAtWeights(
  yaw: number,
  pitch: number,
  maxYaw = (75 * Math.PI) / 180,
  maxPitch = (45 * Math.PI) / 180,
): LookAtWeights {
  if (!Number.isFinite(yaw) || !Number.isFinite(pitch)) {
    return {
      spine1Yaw: 0,
      spine2Yaw: 0,
      neckYaw: 0,
      headYaw: 0,
      spine1Pitch: 0,
      spine2Pitch: 0,
      neckPitch: 0,
      headPitch: 0,
      blend: 0,
    };
  }
  const absYaw = Math.abs(yaw);
  const backFadeStart = (95 * Math.PI) / 180;
  const backFadeEnd = (135 * Math.PI) / 180;
  const blend = 1 - smoothstep(backFadeStart, backFadeEnd, absYaw);

  const clampedYaw = clamp(yaw, -maxYaw, maxYaw) * blend;
  const clampedPitch = clamp(pitch, -maxPitch, maxPitch) * blend;

  return {
    spine1Yaw: clampedYaw * 0.2,
    spine2Yaw: clampedYaw * 0.3,
    neckYaw: clampedYaw * 0.2,
    headYaw: clampedYaw * 0.3,
    spine1Pitch: clampedPitch * 0.2,
    spine2Pitch: clampedPitch * 0.3,
    neckPitch: clampedPitch * 0.2,
    headPitch: clampedPitch * 0.3,
    blend,
  };
}
