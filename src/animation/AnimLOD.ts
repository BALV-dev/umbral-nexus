/**
 * Planificador Animation LOD de 4 bandas con time-slicing round-robin:
 * - LOD0 (0–20 m):    60 Hz (stride 1) + Foot IK + Spring Bones secundarios
 * - LOD1 (20–55 m):   20–30 Hz (stride 2–3) sin IK ni física secundaria
 * - LOD2 (55–120 m):  5–10 Hz (stride 6–12)
 * - LOD3 (> 120 m o fuera de frustum): pausado (0 Hz)
 *
 * Cero dependencias de DOM ni Three.js.
 */

export type AnimLODBand = 0 | 1 | 2 | 3;

export interface AnimLODThresholds {
  lod0: number;
  lod1: number;
  lod2: number;
}

export interface AnimLODDecision {
  band: AnimLODBand;
  /** true si esta entidad debe actualizar su animación en este frame. */
  update: boolean;
  /** true si se debe evaluar IK (Foot IK / FABRIK detallado). */
  ikEnabled: boolean;
  /** true si se debe evaluar física secundaria (Verlet Spring Bones). */
  secondaryEnabled: boolean;
  /** Multiplicador de dt acumulado para compensar saltos de frames en LOD1/LOD2. */
  dtScale: number;
}

export const DEFAULT_LOD_THRESHOLDS: AnimLODThresholds = {
  lod0: 20,
  lod1: 55,
  lod2: 120,
};

/** Clasifica una entidad en bandas LOD0..LOD3 según distancia y visibilidad en frustum. */
export function getAnimLODBand(
  distance: number,
  inFrustum = true,
  thresholds: AnimLODThresholds = DEFAULT_LOD_THRESHOLDS,
): AnimLODBand {
  if (!inFrustum) return 3;
  if (distance <= thresholds.lod0) return 0;
  if (distance <= thresholds.lod1) return 1;
  if (distance <= thresholds.lod2) return 2;
  return 3;
}

export class AnimLODScheduler {
  public readonly thresholds: AnimLODThresholds;
  public readonly lod1Stride: number;
  public readonly lod2Stride: number;
  private frameIndex = 0;

  // Objeto scratch reutilizable para evitar allocaciones en bucles de multitudes
  private readonly decisionScratch: AnimLODDecision = {
    band: 0,
    update: true,
    ikEnabled: true,
    secondaryEnabled: true,
    dtScale: 1,
  };

  constructor(
    thresholds: AnimLODThresholds = DEFAULT_LOD_THRESHOLDS,
    lod1Stride = 3,
    lod2Stride = 8,
  ) {
    this.thresholds = { ...thresholds };
    this.lod1Stride = Math.max(2, Math.floor(lod1Stride));
    this.lod2Stride = Math.max(4, Math.floor(lod2Stride));
  }

  /** Avanza el contador de frame global (llamar una vez por tick/render). */
  beginFrame(): void {
    this.frameIndex = (this.frameIndex + 1) >>> 0;
  }

  getFrameIndex(): number {
    return this.frameIndex;
  }

  /**
   * Evalúa si la entidad `entityIndex` debe animarse en este frame.
   * Si `enabled = false` (ej. toggle en el Lab 3D), fuerza LOD0 en todas las entidades.
   * Devuelve un objeto reutilizado (no retener entre llamadas).
   */
  evaluate(
    entityIndex: number,
    distance: number,
    inFrustum = true,
    enabled = true,
  ): AnimLODDecision {
    const out = this.decisionScratch;
    if (!enabled) {
      out.band = 0;
      out.update = true;
      out.ikEnabled = true;
      out.secondaryEnabled = true;
      out.dtScale = 1;
      return out;
    }

    const band = getAnimLODBand(distance, inFrustum, this.thresholds);
    out.band = band;

    if (band === 0) {
      out.update = true;
      out.ikEnabled = true;
      out.secondaryEnabled = true;
      out.dtScale = 1;
    } else if (band === 1) {
      out.update = (this.frameIndex + entityIndex) % this.lod1Stride === 0;
      out.ikEnabled = false;
      out.secondaryEnabled = false;
      out.dtScale = this.lod1Stride;
    } else if (band === 2) {
      out.update = (this.frameIndex + entityIndex) % this.lod2Stride === 0;
      out.ikEnabled = false;
      out.secondaryEnabled = false;
      out.dtScale = this.lod2Stride;
    } else {
      out.update = false;
      out.ikEnabled = false;
      out.secondaryEnabled = false;
      out.dtScale = 0;
    }
    return out;
  }
}
