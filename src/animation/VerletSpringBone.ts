/**
 * Solver ligero de física secundaria Verlet para cadenas de huesos (capas, orejas de duende, colas, penachos).
 * Inspirado en Jakobsen (2001) y VRMC_springBone (marco de inercia local opcional `center`).
 * Cero dependencias de DOM/Three.js y cero allocaciones por frame en `step()`.
 */
import type { AnimVec3 } from './IKSolver';

export interface VerletColliderSphere {
  center: AnimVec3;
  radius: number;
}

export interface VerletSpringBoneConfig {
  /** Cantidad de nodos (mínimo 2: nodo 0 = ancla). */
  nodeCount: number;
  /** Longitud uniforme o array por segmento. */
  segmentLength: number | readonly number[];
  /** Dirección inicial unitaria de reposo (por defecto atrás y ligeramente abajo). */
  restDirection?: AnimVec3;
  /** Amortiguamiento de velocidad Verlet en [0..1] (por defecto 0.08). */
  drag?: number;
  /** Rigidez de retorno hacia la dirección de reposo (por defecto 0.0). */
  stiffness?: number;
  /** Iteraciones de relajación de distancia por paso (por defecto 3). */
  iterations?: number;
  /** Fracción de inercia compensada respecto al marco `center` [0..1] (por defecto 0.35). */
  centerInertiaBlend?: number;
  /** Distancia máxima de salto de ancla antes de hacer reset seguro (evita latigazos en teletransporte). */
  maxTeleportDist?: number;
}

const EPS = 1e-6;

export class VerletSpringBone {
  public readonly nodeCount: number;
  public readonly positions: AnimVec3[];
  public readonly prevPositions: AnimVec3[];
  public readonly lengths: Float32Array;
  public readonly drag: number;
  public readonly stiffness: number;
  public readonly iterations: number;
  public readonly centerInertiaBlend: number;
  public readonly maxTeleportDist: number;

  private readonly restDir: AnimVec3;
  private hasPrevCenter = false;
  private prevCenterX = 0;
  private prevCenterY = 0;
  private prevCenterZ = 0;
  private initialized = false;

  constructor(config: VerletSpringBoneConfig) {
    this.nodeCount = Math.max(2, Math.floor(config.nodeCount));
    this.drag = Math.max(0, Math.min(0.95, config.drag ?? 0.08));
    this.stiffness = Math.max(0, config.stiffness ?? 0);
    this.iterations = Math.max(1, Math.min(8, Math.floor(config.iterations ?? 3)));
    this.centerInertiaBlend = Math.max(0, Math.min(1, config.centerInertiaBlend ?? 0.35));
    this.maxTeleportDist = Math.max(0.5, config.maxTeleportDist ?? 3.5);

    const rd = config.restDirection ?? { x: 0, y: -0.92, z: -0.39 };
    const rLen = Math.hypot(rd.x, rd.y, rd.z) || 1;
    this.restDir = { x: rd.x / rLen, y: rd.y / rLen, z: rd.z / rLen };

    this.lengths = new Float32Array(this.nodeCount - 1);
    for (let i = 0; i < this.nodeCount - 1; i++) {
      if (typeof config.segmentLength === 'number') {
        const raw = Number.isFinite(config.segmentLength) ? config.segmentLength : 0.25;
        this.lengths[i] = Math.max(0.01, raw);
      } else {
        const entry = config.segmentLength[i];
        const raw = typeof entry === 'number' && Number.isFinite(entry) ? entry : 0.25;
        this.lengths[i] = Math.max(0.01, raw);
      }
    }

    this.positions = new Array<AnimVec3>(this.nodeCount);
    this.prevPositions = new Array<AnimVec3>(this.nodeCount);
    for (let i = 0; i < this.nodeCount; i++) {
      this.positions[i] = { x: 0, y: 0, z: 0 };
      this.prevPositions[i] = { x: 0, y: 0, z: 0 };
    }
  }

  /** Actualiza la dirección de reposo sin allocaciones (útil para orientar la capa según el yaw del héroe). */
  setRestDirection(x: number, y: number, z: number): void {
    const len = Math.hypot(x, y, z) || 1;
    this.restDir.x = x / len;
    this.restDir.y = y / len;
    this.restDir.z = z / len;
  }

  /** Reinicia la cadena alineada desde el ancla actual (spawn o teletransporte). */
  reset(anchor: AnimVec3, customDir?: AnimVec3, center?: AnimVec3): void {
    if (customDir) {
      this.setRestDirection(customDir.x, customDir.y, customDir.z);
    }
    let acc = 0;
    for (let i = 0; i < this.nodeCount; i++) {
      const px = anchor.x + this.restDir.x * acc;
      const py = anchor.y + this.restDir.y * acc;
      const pz = anchor.z + this.restDir.z * acc;
      this.positions[i].x = px;
      this.positions[i].y = py;
      this.positions[i].z = pz;
      this.prevPositions[i].x = px;
      this.prevPositions[i].y = py;
      this.prevPositions[i].z = pz;
      if (i < this.nodeCount - 1) acc += this.lengths[i];
    }
    if (center) {
      this.prevCenterX = center.x;
      this.prevCenterY = center.y;
      this.prevCenterZ = center.z;
      this.hasPrevCenter = true;
    } else {
      this.hasPrevCenter = false;
    }
    this.initialized = true;
  }

  /**
   * Avanza la simulación Verlet un paso de tiempo `dt` (cero allocaciones).
   */
  step(
    anchor: AnimVec3,
    dt: number,
    externalAccel: AnimVec3,
    center?: AnimVec3,
    colliders?: readonly VerletColliderSphere[],
    outPositions?: AnimVec3[],
  ): void {
    if (!Number.isFinite(anchor.x) || !Number.isFinite(anchor.y) || !Number.isFinite(anchor.z)) {
      if (outPositions) this.copyTo(outPositions);
      return;
    }
    if (!this.initialized) {
      this.reset(anchor, undefined, center);
      if (outPositions) this.copyTo(outPositions);
      return;
    }

    const safeDt = Math.max(0, Math.min(dt, 0.05));
    const dtSq = safeDt * safeDt;

    // Detectar teletransporte brusco del ancla para evitar explosiones
    const jumpDist = Math.hypot(
      anchor.x - this.positions[0].x,
      anchor.y - this.positions[0].y,
      anchor.z - this.positions[0].z,
    );
    if (jumpDist > this.maxTeleportDist) {
      this.reset(anchor, undefined, center);
      if (outPositions) this.copyTo(outPositions);
      return;
    }

    // Compensación de inercia en marco local `center` (VRMC_springBone)
    let shiftX = 0;
    let shiftY = 0;
    let shiftZ = 0;
    if (center && this.hasPrevCenter && this.centerInertiaBlend > 0) {
      shiftX = (center.x - this.prevCenterX) * this.centerInertiaBlend;
      shiftY = (center.y - this.prevCenterY) * this.centerInertiaBlend;
      shiftZ = (center.z - this.prevCenterZ) * this.centerInertiaBlend;
    }
    if (center) {
      this.prevCenterX = center.x;
      this.prevCenterY = center.y;
      this.prevCenterZ = center.z;
      this.hasPrevCenter = true;
    }

    // Integración Verlet para nodos libres (1..nodeCount-1)
    const keepVel = 1 - this.drag;
    const ax = Number.isFinite(externalAccel.x) ? externalAccel.x : 0;
    const ay = Number.isFinite(externalAccel.y) ? externalAccel.y : -9.81;
    const az = Number.isFinite(externalAccel.z) ? externalAccel.z : 0;

    if (safeDt > 0) {
      for (let i = 1; i < this.nodeCount; i++) {
        const cur = this.positions[i];
        const prev = this.prevPositions[i];

        const curX = cur.x + shiftX;
        const curY = cur.y + shiftY;
        const curZ = cur.z + shiftZ;
        const prevX = prev.x + shiftX;
        const prevY = prev.y + shiftY;
        const prevZ = prev.z + shiftZ;

        const vx = (curX - prevX) * keepVel;
        const vy = (curY - prevY) * keepVel;
        const vz = (curZ - prevZ) * keepVel;

        let nx = curX + vx + ax * dtSq;
        let ny = curY + vy + ay * dtSq;
        let nz = curZ + vz + az * dtSq;

        if (this.stiffness > 0) {
          const parent = this.positions[i - 1];
          const restLen = this.lengths[i - 1];
          const goalX = parent.x + this.restDir.x * restLen;
          const goalY = parent.y + this.restDir.y * restLen;
          const goalZ = parent.z + this.restDir.z * restLen;
          const stiffT = Math.min(1, this.stiffness * safeDt);
          nx += (goalX - nx) * stiffT;
          ny += (goalY - ny) * stiffT;
          nz += (goalZ - nz) * stiffT;
        }

        prev.x = curX;
        prev.y = curY;
        prev.z = curZ;
        cur.x = Number.isFinite(nx) ? nx : anchor.x;
        cur.y = Number.isFinite(ny) ? ny : anchor.y - 0.2 * i;
        cur.z = Number.isFinite(nz) ? nz : anchor.z;
      }
    }

    // Fijar ancla y relajar restricciones de longitud + colisiones esféricas
    this.positions[0].x = anchor.x;
    this.positions[0].y = anchor.y;
    this.positions[0].z = anchor.z;
    this.prevPositions[0].x = anchor.x;
    this.prevPositions[0].y = anchor.y;
    this.prevPositions[0].z = anchor.z;

    for (let it = 0; it < this.iterations; it++) {
      this.positions[0].x = anchor.x;
      this.positions[0].y = anchor.y;
      this.positions[0].z = anchor.z;

      for (let i = 0; i < this.nodeCount - 1; i++) {
        const a = this.positions[i];
        const b = this.positions[i + 1];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dz = b.z - a.z;
        const dist = Math.hypot(dx, dy, dz);
        const targetLen = this.lengths[i];

        if (dist > EPS) {
          const diff = (dist - targetLen) / dist;
          if (i === 0) {
            // Ancla fija: mover solo el hijo
            b.x -= dx * diff;
            b.y -= dy * diff;
            b.z -= dz * diff;
          } else {
            // Relajación asimétrica suave (raíz más firme que punta)
            a.x += dx * diff * 0.25;
            a.y += dy * diff * 0.25;
            a.z += dz * diff * 0.25;
            b.x -= dx * diff * 0.75;
            b.y -= dy * diff * 0.75;
            b.z -= dz * diff * 0.75;
          }
        } else {
          b.x = a.x + this.restDir.x * targetLen;
          b.y = a.y + this.restDir.y * targetLen;
          b.z = a.z + this.restDir.z * targetLen;
        }
      }

      if (colliders && colliders.length > 0) {
        for (let i = 1; i < this.nodeCount; i++) {
          const p = this.positions[i];
          for (let c = 0; c < colliders.length; c++) {
            const col = colliders[c];
            const dx = p.x - col.center.x;
            const dy = p.y - col.center.y;
            const dz = p.z - col.center.z;
            const dist = Math.hypot(dx, dy, dz);
            if (dist < col.radius) {
              if (dist > EPS) {
                const inv = col.radius / dist;
                p.x = col.center.x + dx * inv;
                p.y = col.center.y + dy * inv;
                p.z = col.center.z + dz * inv;
              } else {
                p.z = col.center.z - col.radius;
              }
            }
          }
        }
      }
    }

    if (outPositions) {
      this.copyTo(outPositions);
    }
  }

  copyTo(outPositions: AnimVec3[]): void {
    const n = Math.min(this.nodeCount, outPositions.length);
    for (let i = 0; i < n; i++) {
      outPositions[i].x = this.positions[i].x;
      outPositions[i].y = this.positions[i].y;
      outPositions[i].z = this.positions[i].z;
    }
  }
}
