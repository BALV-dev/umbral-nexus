/**
 * Tipos compartidos para el ecosistema de entidades de UMBRAL NEXUS.
 * Cero dependencias de DOM ni Three.js (compatible con Node.js/Vitest y navegador).
 */
import type { PhysicsBodyHandle, Vec3Like } from '../physics';

export type WeaponVisualId = 'espada_runica' | 'baculo_astral' | 'blaster_xenon';

export type GoblinVariant = 'saqueador' | 'alquimista' | 'chaman';

export type EntityKind =
  | 'goblin'
  | 'lobo_runico'
  | 'aracnido_cristalino'
  | 'dragon_estelar'
  | 'ovni_cosechador';

export type EntityAIState =
  | 'idle'
  | 'patrol'
  | 'chase'
  | 'attack'
  | 'flank'
  | 'false_surrender'
  | 'flee'
  | 'stunned'
  | 'soar'
  | 'dive'
  | 'abduct'
  | 'dead';

export interface EntityLabFlags {
  footIK: boolean;
  hitstop: boolean;
  debugPhysics: boolean;
  animLOD: boolean;
  ufoPID: boolean;
}

export interface EntityCounts {
  goblins: number;
  beasts: number;
  ufos: number;
  dragons: number;
}

export interface PlayerInputState {
  /** Movimiento lateral deseado [-1..1] (izquierda/derecha relativo a la cámara). */
  moveX: number;
  /** Movimiento frontal deseado [-1..1] (atrás/adelante relativo a la cámara). */
  moveZ: number;
  /** Orientación yaw de la cámara en radianes (0 = -Z, +PI/2 = -X). */
  cameraYaw: number;
  /** Mantener para esprintar. */
  sprint?: boolean;
  /** Mantener para agacharse. */
  crouch?: boolean;
  /** Pulso de salto. */
  jump?: boolean;
  /** Pulso de esquiva / voltereta. */
  dodge?: boolean;
  /** Ascender / descender mientras se está en zona de gravedad cero. */
  verticalThrust?: number;
}

export interface FootIKHit {
  hit: boolean;
  position: Vec3Like;
  normal: Vec3Like;
  groundY: number;
}

export interface FootIKTargets {
  left: FootIKHit;
  right: FootIKHit;
}

/**
 * Interfaz uniforme para que M4 (IA, percepción, combate y poderes) lea y dañe
 * cualquier entidad viva del mundo sin acoplarse a sus mallas Three.js.
 */
export interface EntityTargetable {
  readonly id: string;
  readonly entityId: number;
  readonly kind: EntityKind;
  readonly faction: 'colmillo_cobre' | 'fauna_umbral' | 'centinelas_santuario' | 'cohorte_xenon';
  position: Vec3Like;
  velocity: Vec3Like;
  yaw: number;
  hp: number;
  maxHp: number;
  aiState: EntityAIState;
  alive: boolean;
  alertLevel: number;
  radius: number;
  height: number;
  variant?: GoblinVariant;
  isStunned?: boolean;
  applyDamage: (amount: number, impulseDir?: Vec3Like) => void;
  applyKnockback: (dir: Vec3Like, strength: number) => void;
  empStun?: (duration: number) => void;
}

/** Referencia ligera compatible con OpenWorld.DynamicPropRef (sin importar Three.js). */
export interface DynamicPropRefLike {
  entityId: number;
  body: PhysicsBodyHandle;
  kind?: string;
}

/** Configuración opcional de la zona de baja gravedad / cero-G. */
export interface ZeroGZoneInfo {
  center: Vec3Like;
  radius: number;
  gravityFactor: number;
}
