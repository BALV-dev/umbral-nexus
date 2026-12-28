/**
 * Tipos puros para sistemas de gameplay de UMBRAL NEXUS.
 * CERO dependencias de DOM ni Three.js (ejecutable en Node.js y navegador).
 */
import type { Vec3Like, QuatLike } from '../physics';
import type { BiomeId } from '../world/terrainMath';
import type { ManipulationSaveState } from '../ai';

export type WeaponId = 'espada_runica' | 'baculo_astral' | 'blaster_xenon';

export type PowerId =
  | 'telequinesis'
  | 'onda_gravitatoria'
  | 'velo_ilusion'
  | 'pulso_runico';

export type ResourceId =
  | 'esencia_feérica'
  | 'plasma_xenón'
  | 'hongo_vespero'
  | 'fragmento_rúnico'
  | 'núcleo_gravitatorio';

export type CorruptionBand =
  | 'lucido'
  | 'resonante'
  | 'fracturado'
  | 'umbralizado'
  | 'colapso';

export type EndingId =
  | 'armonia_del_umbral'
  | 'dominio_xenon'
  | 'ascension_corrupta';

export interface EndingInfo {
  id: EndingId;
  title: string;
  summary: string;
}

export interface Recipe {
  id: string;
  name: string;
  description: string;
  ingredients: Partial<Record<ResourceId, number>>;
  effect:
    | { type: 'heal'; amount: number }
    | { type: 'energy'; amount: number }
    | { type: 'purify'; amount: number }
    | { type: 'upgrade_weapon'; weaponId: WeaponId };
}

export interface QuestItem {
  id: string;
  name: string;
  relicName: string;
  description: string;
  biome: BiomeId;
  position: Vec3Like;
  collectRadius: number;
  collected: boolean;
  scoreReward: number;
}

export interface GameHUDEvent {
  type:
    | 'damage'
    | 'heal'
    | 'relic'
    | 'craft'
    | 'weapon'
    | 'power'
    | 'emp_stun'
    | 'illusion'
    | 'corruption'
    | 'victory'
    | 'gameover'
    | 'save'
    | 'load'
    | 'info';
  message: string;
  timestamp: number;
}

export interface SurvivalSnapshot {
  hp: number;
  maxHp: number;
  stamina: number;
  maxStamina: number;
  energy: number;
  maxEnergy: number;
  supplies: number;
  corruption: number;
  corruptionBand: CorruptionBand;
  powerDamageMultiplier: number;
  manipulationSusceptibility: number;
  exhausted: boolean;
  isDead: boolean;
}

export interface WeaponFrameData {
  id: WeaponId;
  name: string;
  startupFrames: number;
  activeFrames: number;
  recoveryFrames: number;
  staminaCost: number;
  energyCost: number;
  heatCost: number;
  baseDamage: number;
  range: number;
  arcDeg: number;
  knockbackImpulse: number;
  hitstopNormalSec: number;
  hitstopCritSec: number;
}

export interface TargetableEntity {
  entityId: number;
  position: Vec3Like;
  radius?: number;
  height?: number;
  hp?: number;
  bodyIndexAndSeq?: number;
  isEnemy?: boolean;
  isUFO?: boolean;
}

export interface ProjectilePose {
  id: number;
  entityId: number;
  position: Vec3Like;
  rotation: QuatLike;
  velocity: Vec3Like;
  radius: number;
  bouncesLeft: number;
  age: number;
}

export interface BlasterBeamEvent {
  origin: Vec3Like;
  end: Vec3Like;
  hit: boolean;
  distance: number;
  entityId: number | null;
  damage: number;
  heatLevel: number;
  overheated: boolean;
}

export interface WeaponAttackResult {
  executed: boolean;
  weaponId: WeaponId;
  phase: 'startup' | 'active' | 'recovery' | 'cooldown' | 'insufficient_resource' | 'overheated';
  damageDealt: number;
  hitEntityIds: number[];
  hitstopDuration: number;
  isCrit: boolean;
  noiseRadius: number;
  projectile?: ProjectilePose;
  beam?: BlasterBeamEvent;
  reason?: string;
}

export interface PowerActivationResult {
  executed: boolean;
  powerId: PowerId;
  energySpent: number;
  cooldownRemaining: number;
  affectedEntityIds: number[];
  grabbedEntityId?: number | null;
  releasedEntityId?: number | null;
  decoyPosition?: Vec3Like | null;
  empStun?: { entityIds: number[]; durationSec: number; shieldDamage: number };
  corruptionDelta?: number;
  noiseRadius: number;
  reason?: string;
}

export interface SaveData {
  version: 1;
  savedAt: number;
  playerPos: [number, number, number];
  activeWeapon: WeaponId;
  activePower: PowerId;
  weaponTiers: Record<WeaponId, 1 | 2 | 3>;
  score: number;
  survival: {
    hp: number;
    maxHp: number;
    stamina: number;
    energy: number;
    supplies: number;
    corruption: number;
  };
  collectedRelicIds: string[];
  inventory: Record<ResourceId, number>;
  manipulation?: ManipulationSaveState;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}
