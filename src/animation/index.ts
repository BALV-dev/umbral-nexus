/**
 * Biblioteca pura de animación 3D para UMBRAL NEXUS (cero DOM / cero Three.js).
 */
export {
  clamp,
  lerp,
  smoothstep,
  wrapAngle,
  shortestAngleDelta,
  criticalSpringExact,
  stepCriticalSpring,
  criticalSpringAngleExact,
  normalizeQuat,
  slerpQuat,
  nlerpQuat,
  type AnimQuat,
} from './SpringMath';

export {
  solveTwoBoneIK,
  solveFABRIK,
  computeLookAtWeights,
  type AnimVec3,
  type TwoBoneIKResult,
  type LookAtWeights,
} from './IKSolver';

export {
  VerletSpringBone,
  type VerletColliderSphere,
  type VerletSpringBoneConfig,
} from './VerletSpringBone';

export {
  CombatFrameMachine,
  DEFAULT_ATTACK_FRAMES,
  type CombatPhase,
  type AttackFrameData,
  type CombatEvent,
  type CombatEventListener,
} from './CombatFrames';

export {
  AnimLODScheduler,
  DEFAULT_LOD_THRESHOLDS,
  getAnimLODBand,
  type AnimLODBand,
  type AnimLODThresholds,
  type AnimLODDecision,
} from './AnimLOD';
