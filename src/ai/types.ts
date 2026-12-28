/**
 * Tipos puros para IA táctica y sistema de manipulación psicológica/faccional.
 * CERO dependencias de DOM ni Three.js (ejecutable en Node.js y navegador).
 */
import type { Vec3Like } from '../physics';

export type FactionId = 'duendes' | 'bestias' | 'xenon_alien' | 'miticos' | 'jugador';

export type DiplomacyState = 'hostile' | 'wary' | 'truce' | 'allied';

export type AIState =
  | 'idle'
  | 'patrol'
  | 'investigate'
  | 'alert'
  | 'flank'
  | 'ambush'
  | 'false_surrender'
  | 'steal'
  | 'flee'
  | 'hunt'
  | 'charge'
  | 'scan'
  | 'abduct'
  | 'decoy'
  | 'allied'
  | 'betray';

export type ManipulationTactic =
  | 'oferta_envenenada'
  | 'desinformacion_reliquia'
  | 'falsa_alianza'
  | 'falsa_rendicion'
  | 'distraccion_coordinada'
  | 'amplificacion_corrupcion'
  | 'conflicto_provocado'
  | 'senuelo_ilusion';

export interface ActorSnapshot {
  entityId: number;
  faction: FactionId;
  position: Vec3Like;
  forward: Vec3Like;
  velocity?: Vec3Like;
  hp: number;
  maxHp: number;
  isAlive: boolean;
  bodyIndexAndSeq?: number;
  isDecoy?: boolean;
  isAirborne?: boolean;
  isUFO?: boolean;
  isStaggered?: boolean;
  hasShield?: boolean;
}

export interface NoiseEvent {
  position: Vec3Like;
  radius: number;
  intensity: number;
  sourceEntityId: number;
  faction?: FactionId;
}

export interface PerceptionContext {
  playerEntityId?: number;
  playerIllusionActive?: boolean;
  decoyPosition?: Vec3Like | null;
  decoyEntityId?: number;
  decoyRadius?: number;
  playerCorruption?: number;
  nightVisibilityFactor?: number;
  noiseEvents?: ReadonlyArray<NoiseEvent>;
  coverPositions?: ReadonlyArray<Vec3Like>;
  orbPositions?: ReadonlyArray<Vec3Like>;
  diplomacy?: Partial<Record<FactionId, DiplomacyState>>;
}

export interface PerceptionResult {
  visible: boolean;
  heard: boolean;
  targetEntityId: number | null;
  targetPosition: Vec3Like | null;
  targetFaction: FactionId | null;
  isDecoy: boolean;
  distance: number;
  losBlocked: boolean;
  confidence: number;
  lastKnownPosition: Vec3Like | null;
}

export interface AIAgent {
  id: string;
  entityId: number;
  faction: FactionId;
  state: AIState;
  homePosition: Vec3Like;
  patrolRadius: number;
  visionRange: number;
  visionFovDeg: number;
  hearingRange: number;
  moveSpeed: number;
  hp: number;
  maxHp: number;
  position: Vec3Like;
  forward: Vec3Like;
  yaw: number;
  bodyIndexAndSeq?: number;
  alertTimer: number;
  lastKnownPos: Vec3Like | null;
  perceivedTargetId: number | null;
  confidence: number;
  threatTable: Record<number, number>;
  surrenderedOnce: boolean;
  decoyDeployed: boolean;
  staggered: boolean;
  empStunTimer: number;
  orbitAngle: number;
  orbitDir: 1 | -1;
  stateTimer: number;
  role?: 'vanguard' | 'flanker' | 'looter' | 'guardian' | 'scout';
  sanctuaryCenter?: Vec3Like;
  sanctuaryRadius?: number;
  isUFO?: boolean;
  isAirborne?: boolean;
  shieldActive?: boolean;
  speechBubble?: string;
}

export interface AISteerOutput {
  agentId: string;
  entityId: number;
  faction: FactionId;
  state: AIState;
  desiredVelocity: Vec3Like;
  desiredYaw: number;
  targetPosition: Vec3Like | null;
  shouldAttack: boolean;
  shouldSteal: boolean;
  shouldDeployDecoy: boolean;
  shouldAbduct: boolean;
  shouldBetray: boolean;
  speechBubble?: string;
}

export interface ManipulationEvent {
  id: string;
  faction: FactionId;
  tactic: ManipulationTactic;
  timestamp: number;
  detectedByPlayer: boolean;
  message: string;
  rewardSummary: string;
  hiddenCostSummary: string;
}

export interface DialogueChoice {
  id: string;
  label: string;
  trustDelta: number;
  suspicionDelta: number;
  corruptionDelta: number;
  debtDelta: number;
  deceptionReveal?: boolean;
  setsDiplomacy?: DiplomacyState;
  truceSeconds?: number;
  triggersBetrayal?: boolean;
  grantsKnowledge?: string;
  isLie?: boolean;
  hiddenCostSummary?: string;
  responseText: string;
  alertText: string;
}

export interface DialogueOffer {
  id: string;
  npcId: string;
  npcName: string;
  npcTitle: string;
  faction: FactionId;
  biome: string;
  prompt: string;
  tactic: ManipulationTactic;
  isBluffing: boolean;
  bluffHint: string;
  choices: DialogueChoice[];
}

export interface DialogueOutcome {
  offerId: string;
  choiceId: string;
  npcName: string;
  faction: FactionId;
  responseText: string;
  alertText: string;
  deceptionDetected: boolean;
  betrayalTriggered: boolean;
  knowledgeGranted?: string;
  diplomacy: DiplomacyState;
  trust: number;
  suspicion: number;
  corruption: number;
  debt: number;
}

export interface FactionRelation {
  faction: FactionId;
  trust: number;
  suspicion: number;
  debt: number;
  diplomacy: DiplomacyState;
  truceRemainingSec: number;
  knownLiesCount: number;
}

export interface ManipulationSnapshot {
  trust: number;
  suspicion: number;
  corruption: number;
  debt: number;
  deceptionAlerts: number;
  activeIllusion: boolean;
  illusionRemainingSec: number;
  baitBonusScore: number;
  diplomacy: Record<FactionId, DiplomacyState>;
  factions: Record<FactionId, FactionRelation>;
  recentEvents: ManipulationEvent[];
  alertFeed: string[];
}
