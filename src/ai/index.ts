export {
  type FactionId,
  type DiplomacyState,
  type AIState,
  type ManipulationTactic,
  type ActorSnapshot,
  type NoiseEvent,
  type PerceptionContext,
  type PerceptionResult,
  type AIAgent,
  type AISteerOutput,
  type ManipulationEvent,
  type DialogueChoice,
  type DialogueOffer,
  type DialogueOutcome,
  type FactionRelation,
  type ManipulationSnapshot,
} from './types';

export {
  LOS_LAYER_MASK,
  ILLUSION_DETECTION_MULT,
  ALERT_DECAY_SECONDS,
  DEFAULT_DECOY_ENTITY_ID,
  DEFAULT_DECOY_RADIUS,
  checkLineOfSight,
  evaluatePerception,
} from './Perception';

export { FactionAI, createAIAgent, type CreateAgentOptions } from './FactionAI';

export {
  ManipulationSystem,
  DIALOGUE_OFFERS,
  type ManipulationSaveState,
} from './ManipulationSystem';
