/**
 * Tipos y constantes puras de física para UMBRAL NEXUS.
 * Sin dependencias de DOM ni Three.js (compatible con Node.js y navegador).
 */

export const FIXED_DT = 1 / 60;
export const MAX_FRAME_DT = 0.1;
export const DEFAULT_GRAVITY = -9.81;

/** Capas de objeto Jolt (7 capas según contrato de arquitectura). */
export enum Layer {
  NON_MOVING = 0,
  MOVING = 1,
  PLAYER = 2,
  ENEMY = 3,
  PROJECTILE = 4,
  VEHICLE = 5,
  SENSOR = 6,
}

export const LAYER_COUNT = 7;

/** Capas de fase ancha (BroadPhase). */
export enum BroadPhaseLayer {
  BP_STATIC = 0,
  BP_DYNAMIC = 1,
}

export const BROAD_PHASE_LAYER_COUNT = 2;

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export interface QuatLike {
  x: number;
  y: number;
  z: number;
  w: number;
}

export type MotionTypeOption = 'static' | 'kinematic' | 'dynamic';

export interface PhysicsBodyHandle {
  /** ID secuencial interno único dentro de PhysicsWorld. */
  readonly id: number;
  /** Valor uint32 de BodyID.GetIndexAndSequenceNumber() (inmutable). */
  readonly indexAndSeq: number;
  /** Identificador entero denso de 32 bits (mUserData). */
  readonly entityId: number;
  /** Capa de colisión Jolt asignada. */
  readonly layer: Layer;
  /** Tipo de movimiento Jolt. */
  readonly motionType: MotionTypeOption;
  /** Indica si el cuerpo es sensor (sin respuesta física). */
  readonly isSensor: boolean;
}

export interface BodyCommonOptions {
  entityId: number;
  layer?: Layer;
  motionType?: MotionTypeOption;
  position?: Vec3Like;
  rotation?: QuatLike;
  friction?: number;
  restitution?: number;
  linearDamping?: number;
  angularDamping?: number;
  gravityFactor?: number;
  mass?: number;
  isSensor?: boolean;
  allowSleeping?: boolean;
  linearCast?: boolean;
  /** Si es false, crea el cuerpo sin añadirlo al PhysicsSystem (útil para batching). */
  addToWorld?: boolean;
}

export interface RayHit {
  bodyId: number;
  indexAndSeq: number;
  entityId: number;
  layer: Layer;
  fraction: number;
  distance: number;
  position: Vec3Like;
  normal: Vec3Like;
}

export interface HingeDoorOptions {
  /** Posición del centro geométrico de la puerta en el mundo. */
  position: Vec3Like;
  /** Dimensiones completas (ancho X, alto Y, grosor Z). */
  size: Vec3Like;
  /** Posición del eje de bisagra en coordenadas de mundo (si se omite, borde -X). */
  pivot?: Vec3Like;
  /** Ángulo mínimo de apertura en radianes (por defecto -PI/2). */
  limitsMin?: number;
  /** Ángulo máximo de apertura en radianes (por defecto PI/2). */
  limitsMax?: number;
  /** Fricción máxima de la bisagra para evitar giro infinito. */
  maxFrictionTorque?: number;
  mass?: number;
  entityId: number;
  layer?: Layer;
  rotation?: QuatLike;
  friction?: number;
  restitution?: number;
}

export interface HingeDoorHandle {
  body: PhysicsBodyHandle;
  constraintPtr: number;
}

export interface StaticMeshData {
  vertices: Float32Array;
  indices: Uint32Array;
  entityId: number;
  position?: Vec3Like;
  rotation?: QuatLike;
  layer?: Layer;
  friction?: number;
  restitution?: number;
  addToWorld?: boolean;
}

export interface PhysicsWorldOptions {
  debug?: boolean;
  wasmBinary?: Uint8Array;
  maxBodies?: number;
  maxBodyPairs?: number;
  maxContactConstraints?: number;
  gravity?: Vec3Like;
  /** Si true, registra un ContactListenerJS mínimo para colas de eventos seguras. */
  enableContactEvents?: boolean;
}

export interface ContactEvent {
  type: 'added' | 'removed';
  entityIdA: number;
  entityIdB: number;
  bodyIndexAndSeqA: number;
  bodyIndexAndSeqB: number;
}

/**
 * Referencias seguras para que M3 construya CharacterVirtual dentro del mismo PhysicsSystem
 * sin duplicar la instancia de Jolt ni romper el orden de destrucción.
 */
export interface CharacterHelpers {
  // Se tipan con `any` solo en el borde del módulo para evitar acoplamiento con subpaths de Jolt;
  // PhysicsWorld siempre expone los objetos reales de jolt-physics@1.1.2.
  jolt: unknown;
  physicsSystem: unknown;
  tempAllocator: unknown;
  broadPhaseLayerFilter: (layer: Layer) => unknown;
  objectLayerFilter: (layer: Layer) => unknown;
  bodyFilter: unknown;
  shapeFilter: unknown;
  getBodyInterface: () => unknown;
  createOwnedBodyID: (indexAndSeq: number) => unknown;
}
