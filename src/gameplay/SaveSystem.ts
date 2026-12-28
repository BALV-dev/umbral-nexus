/**
 * Sistema de guardado/carga JSON con validación estricta de esquema.
 * Acepta `StorageLike` inyectable para ejecutarse en Node.js (tests) y en `window.localStorage` (navegador).
 */
import type { PowerId, ResourceId, SaveData, StorageLike, WeaponId } from './types';

export const SAVE_STORAGE_KEY = 'umbral_nexus_save_v1';

const VALID_WEAPONS = new Set<WeaponId>(['espada_runica', 'baculo_astral', 'blaster_xenon']);
const VALID_POWERS = new Set<PowerId>([
  'telequinesis',
  'onda_gravitatoria',
  'velo_ilusion',
  'pulso_runico',
]);
const VALID_RESOURCES: readonly ResourceId[] = [
  'esencia_feérica',
  'plasma_xenón',
  'hongo_vespero',
  'fragmento_rúnico',
  'núcleo_gravitatorio',
];

const VALID_FACTIONS = new Set(['duendes', 'bestias', 'xenon_alien', 'miticos', 'jugador']);
const VALID_DIPLOMACY = new Set(['hostile', 'wary', 'truce', 'allied']);

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function isInRange(v: unknown, min: number, max: number): v is number {
  return isFiniteNum(v) && v >= min && v <= max;
}

function isValidTier(v: unknown): v is 1 | 2 | 3 {
  return v === 1 || v === 2 || v === 3;
}

function validateManipulationState(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const m = raw as Record<string, unknown>;
  if (!isInRange(m.trust, 0, 100)) return false;
  if (!isInRange(m.suspicion, 0, 100)) return false;
  if (!isInRange(m.corruption, 0, 100)) return false;
  if (!isInRange(m.debt, -100, 100)) return false;
  if (!isFiniteNum(m.deceptionAlerts) || m.deceptionAlerts < 0) return false;
  if (!isFiniteNum(m.baitBonusScore) || m.baitBonusScore < 0) return false;

  if (m.unlockedKnowledge !== undefined) {
    if (
      !Array.isArray(m.unlockedKnowledge) ||
      !m.unlockedKnowledge.every((k) => typeof k === 'string')
    ) {
      return false;
    }
  }

  if (!m.factions || typeof m.factions !== 'object' || Array.isArray(m.factions)) {
    return false;
  }
  const factions = m.factions as Record<string, unknown>;
  for (const factionKey of VALID_FACTIONS) {
    const relRaw = factions[factionKey];
    if (relRaw === undefined) continue;
    if (!relRaw || typeof relRaw !== 'object' || Array.isArray(relRaw)) return false;
    const rel = relRaw as Record<string, unknown>;
    if (rel.faction !== factionKey) return false;
    if (!isInRange(rel.trust, 0, 100)) return false;
    if (!isInRange(rel.suspicion, 0, 100)) return false;
    if (!isInRange(rel.debt, -100, 100)) return false;
    if (typeof rel.diplomacy !== 'string' || !VALID_DIPLOMACY.has(rel.diplomacy)) return false;
    if (!isFiniteNum(rel.truceRemainingSec) || rel.truceRemainingSec < 0) return false;
    if (!isFiniteNum(rel.knownLiesCount) || rel.knownLiesCount < 0) return false;
  }
  return true;
}

/**
 * Valida estrictamente que un objeto desconocido cumple el esquema `SaveData` v1.
 */
export function validateSaveData(raw: unknown): raw is SaveData {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const obj = raw as Record<string, unknown>;

  if (obj.version !== 1) return false;
  if (!isFiniteNum(obj.savedAt) || obj.savedAt < 0) return false;

  if (
    !Array.isArray(obj.playerPos) ||
    obj.playerPos.length !== 3 ||
    !obj.playerPos.every(isFiniteNum)
  ) {
    return false;
  }

  if (typeof obj.activeWeapon !== 'string' || !VALID_WEAPONS.has(obj.activeWeapon as WeaponId)) {
    return false;
  }
  if (typeof obj.activePower !== 'string' || !VALID_POWERS.has(obj.activePower as PowerId)) {
    return false;
  }

  if (!obj.weaponTiers || typeof obj.weaponTiers !== 'object' || Array.isArray(obj.weaponTiers)) {
    return false;
  }
  const wt = obj.weaponTiers as Record<string, unknown>;
  if (
    !isValidTier(wt.espada_runica) ||
    !isValidTier(wt.baculo_astral) ||
    !isValidTier(wt.blaster_xenon)
  ) {
    return false;
  }

  if (!isFiniteNum(obj.score) || obj.score < 0) return false;

  if (!obj.survival || typeof obj.survival !== 'object' || Array.isArray(obj.survival)) {
    return false;
  }
  const surv = obj.survival as Record<string, unknown>;
  if (
    !isFiniteNum(surv.maxHp) ||
    surv.maxHp <= 0 ||
    surv.maxHp > 10000 ||
    !isFiniteNum(surv.hp) ||
    surv.hp <= 0 ||
    surv.hp > surv.maxHp ||
    !isInRange(surv.stamina, 0, 100) ||
    !isInRange(surv.energy, 0, 100) ||
    !isInRange(surv.supplies, 0, 100) ||
    !isInRange(surv.corruption, 0, 100)
  ) {
    return false;
  }

  if (
    !Array.isArray(obj.collectedRelicIds) ||
    !obj.collectedRelicIds.every((id) => typeof id === 'string')
  ) {
    return false;
  }

  if (!obj.inventory || typeof obj.inventory !== 'object' || Array.isArray(obj.inventory)) {
    return false;
  }
  const inv = obj.inventory as Record<string, unknown>;
  for (const res of VALID_RESOURCES) {
    const count = inv[res];
    if (!isFiniteNum(count) || count < 0 || !Number.isInteger(count)) return false;
  }

  if (obj.manipulation !== undefined && !validateManipulationState(obj.manipulation)) {
    return false;
  }

  return true;
}

export function serializeSaveData(data: SaveData): string {
  if (!validateSaveData(data)) {
    throw new Error('Datos de guardado inválidos: no cumplen el esquema SaveData v1.');
  }
  return JSON.stringify(data);
}

export function deserializeSaveData(json: string): SaveData | null {
  try {
    const parsed: unknown = JSON.parse(json);
    return validateSaveData(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export class SaveSystem {
  private readonly storage: StorageLike | null;
  private readonly key: string;

  constructor(storage?: StorageLike | null, key = SAVE_STORAGE_KEY) {
    this.storage = storage ?? null;
    this.key = key;
  }

  save(data: SaveData): boolean {
    if (!this.storage) return false;
    try {
      const json = serializeSaveData(data);
      this.storage.setItem(this.key, json);
      return true;
    } catch {
      return false;
    }
  }

  load(): SaveData | null {
    if (!this.storage) return null;
    try {
      const raw = this.storage.getItem(this.key);
      if (!raw) return null;
      return deserializeSaveData(raw);
    } catch {
      return null;
    }
  }

  hasSave(): boolean {
    return this.load() !== null;
  }

  clear(): void {
    if (!this.storage) return;
    try {
      this.storage.removeItem(this.key);
    } catch {
      // Ignorar errores de almacenamiento restringido
    }
  }
}
