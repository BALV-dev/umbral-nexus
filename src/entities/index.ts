/**
 * Barrel export de entidades y rigs procedimentales para UMBRAL NEXUS.
 */
export { PlayerController, type PlayerControllerConfig } from './PlayerController';
export { PlayerVisual, type PlayerVisualState } from './PlayerVisual';
export { GoblinHorde, type GoblinEntity } from './GoblinHorde';
export { MagicalBeasts, type BeastEntity } from './MagicalBeasts';
export { StarDragon } from './StarDragon';
export { UFOFleet, type UFOUnit } from './UFOCraft';
export { PIDController, type PIDConfig } from './PIDHover';
export { EntityManager, type EntityManagerOptions } from './EntityManager';
export type {
  WeaponVisualId,
  GoblinVariant,
  EntityKind,
  EntityAIState,
  EntityLabFlags,
  EntityCounts,
  PlayerInputState,
  FootIKHit,
  FootIKTargets,
  EntityTargetable,
  DynamicPropRefLike,
  ZeroGZoneInfo,
} from './types';
