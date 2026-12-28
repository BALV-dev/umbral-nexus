/**
 * Tipos compartidos para la capa de interfaz de usuario de UMBRAL NEXUS.
 */
import type { DialogueOffer, DiplomacyState, FactionId } from '../ai';
import type {
  EndingInfo,
  PowerId,
  QuestItem,
  ResourceId,
  SurvivalSnapshot,
  WeaponId,
} from '../gameplay';
import type { Vec3Like } from '../physics';
import type { BiomeId, WorldLandmark } from '../world';

export type GameSceneState = 'start' | 'playing' | 'paused' | 'gameover' | 'victory';

export type QualityTier = 'low' | 'medium' | 'high';

export interface LabFlagsState {
  footIK: boolean;
  hitstop: boolean;
  debugPhysics: boolean;
  animLOD: boolean;
  ufoPID: boolean;
  quality: QualityTier;
}

export interface MinimapEntityDot {
  x: number;
  z: number;
  kind: 'goblin' | 'beast' | 'ufo' | 'dragon' | 'decoy';
  alive: boolean;
}

export interface HUDAlert {
  id: number;
  text: string;
  tone: 'info' | 'warning' | 'deception' | 'relic' | 'corruption' | 'craft';
}

export interface ContextPrompt {
  key: string;
  label: string;
  kind: 'dialogue' | 'resource' | 'relic' | 'heal';
}

export interface WeaponHudInfo {
  id: WeaponId;
  key: string;
  name: string;
  tier: 1 | 2 | 3;
  heat: number;
  overheated: boolean;
}

export interface PowerHudInfo {
  id: PowerId;
  key: string;
  name: string;
  cooldown: number;
  maxCooldown: number;
  energyCost: number;
  active: boolean;
}

export interface UISnapshot {
  scene: GameSceneState;
  biomeId: BiomeId;
  biomeName: string;
  timeOfDay: number;
  playerPos: Vec3Like;
  playerYaw: number;
  groundStateLabel: string;
  zeroGActive: boolean;
  survival: SurvivalSnapshot;
  score: number;
  relicsFound: number;
  totalRelics: number;
  quests: QuestItem[];
  activeWeapon: WeaponId;
  activePower: PowerId;
  weapons: WeaponHudInfo[];
  powers: PowerHudInfo[];
  trust: number;
  suspicion: number;
  debt: number;
  deceptionAlerts: number;
  activeIllusion: boolean;
  diplomacy: Record<FactionId, DiplomacyState>;
  fps: number;
  drawCalls: number;
  triangles: number;
  bodyCount: number;
  joltFreeMem: number;
  hasSave: boolean;
  inventory: Record<ResourceId, number>;
  craftableIds: Record<string, boolean>;
  labFlags: LabFlagsState;
  minimapEntities: MinimapEntityDot[];
  landmarks: WorldLandmark[];
  contextPrompt: ContextPrompt | null;
  activeEnding: EndingInfo | null;
  alerts: HUDAlert[];
  activeDialogueOffer: DialogueOffer | null;
  dialogueResultText: string | null;
  dialogueResultAlert: string | null;
  dialogueChoiceDone: boolean;
}

export interface UICallbacks {
  onStartGame: () => void;
  onContinueGame: () => void;
  onResumeGame: () => void;
  onRestartGame: () => void;
  onPauseGame: () => void;
  onSaveGame: () => void;
  onLoadGame: () => void;
  onSelectWeapon: (id: WeaponId) => void;
  onTriggerPower: (id: PowerId) => void;
  onSetLabFlag: (flag: keyof LabFlagsState, value: boolean | QualityTier) => void;
  onSetTimeOfDay: (hours: number) => void;
  onCraftRecipe: (recipeId: string) => void;
  onDialogueChoice: (offerId: string, choiceId: string) => void;
  onCloseDialogue: () => void;
  onOpenDialogueById?: (offerId: string) => void;
  onModalStateChange: (pausedByModal: boolean) => void;
}
