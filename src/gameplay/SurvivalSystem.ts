/**
 * Sistema de supervivencia de UMBRAL NEXUS.
 * Gestiona hp, maxHp, stamina, energy, supplies y corruption con límites estrictos
 * (nunca NaN, negativos ni desbordamientos).
 * Incluye riesgo-recompensa de Corrupción (hasta +35% de multiplicador de daño de poder).
 */
import type { CorruptionBand, SurvivalSnapshot } from './types';

function sanitizeNumber(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, min: number, max: number): number {
  if (Number.isNaN(value)) return min;
  if (value <= min) return min;
  if (value >= max) return max;
  return value;
}

export function getCorruptionBand(corruption: number): CorruptionBand {
  const c = clamp(corruption, 0, 100);
  if (c >= 95) return 'colapso';
  if (c >= 75) return 'umbralizado';
  if (c >= 50) return 'fracturado';
  if (c >= 25) return 'resonante';
  return 'lucido';
}

export class SurvivalSystem {
  public readonly maxHp: number;
  public readonly maxStamina = 100;
  public readonly maxEnergy = 100;

  private hp: number;
  private stamina: number;
  private energy: number;
  private supplies: number;
  private corruption: number;

  private staminaRegenDelay = 0;
  private exhaustedTimer = 0;
  private corruptionFeedbackTimer = 0;

  constructor(initial?: {
    maxHp?: number;
    hp?: number;
    stamina?: number;
    energy?: number;
    supplies?: number;
    corruption?: number;
  }) {
    this.maxHp = Math.max(1, sanitizeNumber(initial?.maxHp ?? 100, 100));
    this.hp = clamp(initial?.hp ?? this.maxHp, 0, this.maxHp);
    this.stamina = clamp(initial?.stamina ?? 100, 0, this.maxStamina);
    this.energy = clamp(initial?.energy ?? 100, 0, this.maxEnergy);
    this.supplies = clamp(initial?.supplies ?? 60, 0, 100);
    this.corruption = clamp(initial?.corruption ?? 0, 0, 100);
  }

  getHp(): number {
    return this.hp;
  }

  getStamina(): number {
    return this.stamina;
  }

  getEnergy(): number {
    return this.energy;
  }

  getSupplies(): number {
    return this.supplies;
  }

  getCorruption(): number {
    return this.corruption;
  }

  isDead(): boolean {
    return this.hp <= 0;
  }

  isExhausted(): boolean {
    return this.exhaustedTimer > 0;
  }

  /**
   * Multiplicador suave de daño de poderes según Corrupción: `1.00` (0%) → `1.35` (100%).
   */
  getPowerDamageMultiplier(): number {
    return 1.0 + (this.corruption / 100) * 0.35;
  }

  /**
   * Factor de susceptibilidad a manipulación (`1.0` → `1.6`).
   */
  getManipulationSusceptibility(): number {
    return 1.0 + (this.corruption / 100) * 0.6;
  }

  takeDamage(amount: number): number {
    const dmg = Math.max(0, sanitizeNumber(amount, 0));
    const prev = this.hp;
    this.hp = clamp(this.hp - dmg, 0, this.maxHp);
    return prev - this.hp;
  }

  heal(amount: number): number {
    const gain = Math.max(0, sanitizeNumber(amount, 0));
    const prev = this.hp;
    this.hp = clamp(this.hp + gain, 0, this.maxHp);
    return this.hp - prev;
  }

  spendStamina(amount: number): boolean {
    if (!Number.isFinite(amount) || amount < 0) return false;
    const cost = amount;
    if (this.stamina < cost) return false;
    this.stamina = clamp(this.stamina - cost, 0, this.maxStamina);
    this.staminaRegenDelay = 0.75;
    if (this.stamina <= 0.0001) {
      this.stamina = 0;
      this.exhaustedTimer = 1.8;
    }
    return true;
  }

  restoreStamina(amount: number): number {
    const gain = Math.max(0, sanitizeNumber(amount, 0));
    const prev = this.stamina;
    this.stamina = clamp(this.stamina + gain, 0, this.maxStamina);
    return this.stamina - prev;
  }

  spendEnergy(amount: number): boolean {
    if (!Number.isFinite(amount) || amount < 0) return false;
    const cost = amount;
    if (this.energy < cost) return false;
    this.energy = clamp(this.energy - cost, 0, this.maxEnergy);
    return true;
  }

  restoreEnergy(amount: number): number {
    const gain = Math.max(0, sanitizeNumber(amount, 0));
    const prev = this.energy;
    this.energy = clamp(this.energy + gain, 0, this.maxEnergy);
    return this.energy - prev;
  }

  addSupplies(amount: number): number {
    const gain = Math.max(0, sanitizeNumber(amount, 0));
    const prev = this.supplies;
    this.supplies = clamp(this.supplies + gain, 0, 100);
    return this.supplies - prev;
  }

  /**
   * Consume una ración de emergencia de provisiones (`15 supplies`) para curar HP y aguante.
   * Si se especifica `cost`, consume esa cantidad exacta.
   */
  consumeSupply(cost = 15): boolean {
    const req = Math.max(0, sanitizeNumber(cost, 15));
    if (this.supplies < req) return false;
    this.supplies = clamp(this.supplies - req, 0, 100);
    this.heal(35);
    this.restoreStamina(40);
    return true;
  }

  addCorruption(amount: number): number {
    const gain = Math.max(0, sanitizeNumber(amount, 0));
    const prev = this.corruption;
    this.corruption = clamp(this.corruption + gain, 0, 100);
    return this.corruption - prev;
  }

  purifyCorruption(amount: number): number {
    const loss = Math.max(0, sanitizeNumber(amount, 0));
    const prev = this.corruption;
    this.corruption = clamp(this.corruption - loss, 0, 100);
    return prev - this.corruption;
  }

  /**
   * Actualización fija por tick: regeneración/drenaje clamped y feedback periódico de corrupción.
   */
  update(
    dt: number,
    options?: { isSprinting?: boolean; inSanctuary?: boolean; inAnomaly?: boolean },
  ): { corruptionPulse: string | null } {
    const safeDt = Math.max(0, sanitizeNumber(dt, 0));
    if (safeDt === 0) return { corruptionPulse: null };

    // Provisiones decaen suavemente con el esfuerzo
    const supplyDecay = options?.isSprinting ? 0.65 : 0.35;
    this.supplies = clamp(this.supplies - supplyDecay * safeDt, 0, 100);

    // Regeneración de aguante (penalizada con provisiones bajas o agotamiento)
    if (this.exhaustedTimer > 0) {
      this.exhaustedTimer = Math.max(0, this.exhaustedTimer - safeDt);
    }
    if (options?.isSprinting && this.exhaustedTimer <= 0) {
      this.stamina = clamp(this.stamina - 14 * safeDt, 0, this.maxStamina);
      this.staminaRegenDelay = 0.75;
      if (this.stamina === 0) this.exhaustedTimer = 1.8;
    } else if (this.staminaRegenDelay > 0) {
      this.staminaRegenDelay = Math.max(0, this.staminaRegenDelay - safeDt);
    } else {
      const lowSupplyMult = this.supplies < 15 ? 0.65 : 1.0;
      const exhaustedMult = this.exhaustedTimer > 0 ? 0.6 : 1.0;
      this.stamina = clamp(
        this.stamina + 24 * lowSupplyMult * exhaustedMult * safeDt,
        0,
        this.maxStamina,
      );
    }

    // Regeneración de energía del Umbral
    const energyRate = options?.inAnomaly ? 16 : 9;
    this.energy = clamp(this.energy + energyRate * safeDt, 0, this.maxEnergy);

    // Purificación pasiva en el Santuario de los Mitos
    if (options?.inSanctuary) {
      this.corruption = clamp(this.corruption - 6.0 * safeDt, 0, 100);
    }

    // Sin provisiones: drenaje suave de vida
    if (this.supplies <= 0) {
      this.hp = clamp(this.hp - 1.0 * safeDt, 0, this.maxHp);
    }

    // Colapso psiónico (Corrupción >= 95): drenaje de HP
    if (this.corruption >= 95) {
      this.hp = clamp(this.hp - 3.5 * safeDt, 0, this.maxHp);
    }

    // Feedback sutil periódico de corrupción alta
    let corruptionPulse: string | null = null;
    if (this.corruption >= 50) {
      this.corruptionFeedbackTimer += safeDt;
      if (this.corruptionFeedbackTimer >= 6.0) {
        this.corruptionFeedbackTimer = 0;
        corruptionPulse =
          this.corruption >= 95
            ? '¡Colapso psiónico! La Esquirla está drenando tu vida.'
            : this.corruption >= 75
              ? 'Susurros del Tejedor distorsionan tu percepción (+poder, +riesgo).'
              : 'La Esquirla vibra con energía fracturada.';
      }
    } else {
      this.corruptionFeedbackTimer = 0;
    }

    return { corruptionPulse };
  }

  getSnapshot(): SurvivalSnapshot {
    return {
      hp: this.hp,
      maxHp: this.maxHp,
      stamina: this.stamina,
      maxStamina: this.maxStamina,
      energy: this.energy,
      maxEnergy: this.maxEnergy,
      supplies: this.supplies,
      corruption: this.corruption,
      corruptionBand: getCorruptionBand(this.corruption),
      powerDamageMultiplier: this.getPowerDamageMultiplier(),
      manipulationSusceptibility: this.getManipulationSusceptibility(),
      exhausted: this.isExhausted(),
      isDead: this.isDead(),
    };
  }

  toSaveState(): {
    hp: number;
    maxHp: number;
    stamina: number;
    energy: number;
    supplies: number;
    corruption: number;
  } {
    return {
      hp: this.hp,
      maxHp: this.maxHp,
      stamina: this.stamina,
      energy: this.energy,
      supplies: this.supplies,
      corruption: this.corruption,
    };
  }

  loadSaveState(state: {
    hp: number;
    stamina: number;
    energy: number;
    supplies: number;
    corruption: number;
  }): void {
    this.hp = clamp(state.hp, 0, this.maxHp);
    this.stamina = clamp(state.stamina, 0, this.maxStamina);
    this.energy = clamp(state.energy, 0, this.maxEnergy);
    this.supplies = clamp(state.supplies, 0, 100);
    this.corruption = clamp(state.corruption, 0, 100);
    this.staminaRegenDelay = 0;
    this.exhaustedTimer = 0;
  }
}
