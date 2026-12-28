/**
 * Matemática pura de resortes críticamente amortiguados, interpolación y cuaterniones.
 * Basado en Daniel Holden, "Spring-It-On" (2021) y Ken Shoemake (1985).
 * CERO dependencias de DOM ni Three.js (reutilizable en Node.js/Vitest y navegador).
 */

export interface AnimQuat {
  x: number;
  y: number;
  z: number;
  w: number;
}

const LN2_4 = 4.0 * 0.6931471805599453; // 4 * ln(2) ≈ 2.77258872224
const TWO_PI = Math.PI * 2;

export function clamp(v: number, min: number, max: number): number {
  if (Number.isNaN(v)) return min;
  if (v <= min) return min;
  if (v >= max) return max;
  return v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const denom = edge1 - edge0;
  if (Math.abs(denom) < 1e-8) return x >= edge1 ? 1 : 0;
  const t = clamp((x - edge0) / denom, 0, 1);
  return t * t * (3 - 2 * t);
}

/** Envuelve cualquier ángulo (radianes) al rango (-PI, PI]. */
export function wrapAngle(rad: number): number {
  let a = rad % TWO_PI;
  if (a > Math.PI) a -= TWO_PI;
  else if (a <= -Math.PI) a += TWO_PI;
  return a;
}

/** Delta angular de arco más corto desde `from` hasta `to` en (-PI, PI]. */
export function shortestAngleDelta(from: number, to: number): number {
  return wrapAngle(to - from);
}

/**
 * Resorte críticamente amortiguado exacto (Holden, 2021).
 * Invariante respecto al timestep: 1 paso de 0.1s equivale a 10 pasos de 0.01s.
 *
 * @param x        Valor actual
 * @param v        Velocidad actual
 * @param xGoal    Objetivo
 * @param halflife Vida media de convergencia en segundos (> 0)
 * @param dt       Delta de tiempo en segundos (>= 0)
 * @returns Tupla `[nuevoX, nuevaV]`
 */
export function criticalSpringExact(
  x: number,
  v: number,
  xGoal: number,
  halflife: number,
  dt: number,
): [number, number] {
  if (dt <= 0) return [x, v];
  const y = (LN2_4 / Math.max(halflife, 1e-5)) * 0.5;
  const j0 = x - xGoal;
  const j1 = v + j0 * y;
  const eydt = Math.exp(-y * dt);
  return [eydt * (j0 + j1 * dt) + xGoal, eydt * (v - j1 * y * dt)];
}

/**
 * Variante cero-allocación de `criticalSpringExact` que escribe en un objeto estado mutable.
 */
export function stepCriticalSpring(
  state: { x: number; v: number },
  xGoal: number,
  halflife: number,
  dt: number,
): void {
  if (dt <= 0) return;
  const y = (LN2_4 / Math.max(halflife, 1e-5)) * 0.5;
  const j0 = state.x - xGoal;
  const j1 = state.v + j0 * y;
  const eydt = Math.exp(-y * dt);
  state.x = eydt * (j0 + j1 * dt) + xGoal;
  state.v = eydt * (state.v - j1 * y * dt);
}

/**
 * Resorte crítico exacto para ángulos (radianes) siguiendo siempre el arco más corto.
 */
export function criticalSpringAngleExact(
  angle: number,
  v: number,
  angleGoal: number,
  halflife: number,
  dt: number,
): [number, number] {
  if (dt <= 0) return [wrapAngle(angle), v];
  const delta = shortestAngleDelta(angle, angleGoal);
  const effectiveGoal = angle + delta;
  const [nextAngle, nextV] = criticalSpringExact(angle, v, effectiveGoal, halflife, dt);
  return [wrapAngle(nextAngle), nextV];
}

/** Normaliza un cuaternión en sitio (identidad si norma nula o no finita). */
export function normalizeQuat(q: AnimQuat): AnimQuat {
  if (!Number.isFinite(q.x) || !Number.isFinite(q.y) || !Number.isFinite(q.z) || !Number.isFinite(q.w)) {
    q.x = 0;
    q.y = 0;
    q.z = 0;
    q.w = 1;
    return q;
  }
  const len = Math.hypot(q.x, q.y, q.z, q.w);
  if (len <= 1e-8) {
    q.x = 0;
    q.y = 0;
    q.z = 0;
    q.w = 1;
    return q;
  }
  const inv = 1 / len;
  q.x *= inv;
  q.y *= inv;
  q.z *= inv;
  q.w *= inv;
  return q;
}

/**
 * SLERP (Shoemake, 1985) garantizando siempre el arco más corto sobre S^3.
 * Cero allocaciones escribiendo en `out`.
 */
export function slerpQuat(a: AnimQuat, b: AnimQuat, t: number, out: AnimQuat): AnimQuat {
  const ct = clamp(t, 0, 1);
  let bx = b.x;
  let by = b.y;
  let bz = b.z;
  let bw = b.w;

  let dot = a.x * bx + a.y * by + a.z * bz + a.w * bw;
  if (dot < 0) {
    dot = -dot;
    bx = -bx;
    by = -by;
    bz = -bz;
    bw = -bw;
  }

  if (dot > 0.9995) {
    out.x = a.x + (bx - a.x) * ct;
    out.y = a.y + (by - a.y) * ct;
    out.z = a.z + (bz - a.z) * ct;
    out.w = a.w + (bw - a.w) * ct;
    return normalizeQuat(out);
  }

  const omega = Math.acos(clamp(dot, -1, 1));
  const sinOmega = Math.sin(omega);
  const wA = Math.sin((1 - ct) * omega) / sinOmega;
  const wB = Math.sin(ct * omega) / sinOmega;

  out.x = a.x * wA + bx * wB;
  out.y = a.y * wA + by * wB;
  out.z = a.z * wA + bz * wB;
  out.w = a.w * wA + bw * wB;
  return normalizeQuat(out);
}

/**
 * NLERP rápido garantizando arco más corto y norma unitaria.
 */
export function nlerpQuat(a: AnimQuat, b: AnimQuat, t: number, out: AnimQuat): AnimQuat {
  const ct = clamp(t, 0, 1);
  let bx = b.x;
  let by = b.y;
  let bz = b.z;
  let bw = b.w;
  const dot = a.x * bx + a.y * by + a.z * bz + a.w * bw;
  if (dot < 0) {
    bx = -bx;
    by = -by;
    bz = -bz;
    bw = -bw;
  }
  out.x = a.x + (bx - a.x) * ct;
  out.y = a.y + (by - a.y) * ct;
  out.z = a.z + (bz - a.z) * ct;
  out.w = a.w + (bw - a.w) * ct;
  return normalizeQuat(out);
}
