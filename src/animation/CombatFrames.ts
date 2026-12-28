/**
 * Máquina de estados de combate de 3 fases (`idle -> startup -> active -> recovery -> idle`)
 * con ventanas de cancelación, temporizador de `hitstop` (Sakurai) y callbacks de eventos.
 * Cero dependencias de DOM ni Three.js.
 */

export type CombatPhase = 'idle' | 'startup' | 'active' | 'recovery';

export interface AttackFrameData {
  id: string;
  /** Duración de anticipación en segundos. */
  startup: number;
  /** Duración de frames activos (hitbox) en segundos. */
  active: number;
  /** Duración de recuperación en segundos. */
  recovery: number;
  /** Fracción de `recovery` (0..1) desde la que se permite cancelar en combo/esquiva. */
  cancelWindowStart?: number;
  /** Hitstop por defecto al impactar (segundos). */
  hitstopDuration?: number;
  damage?: number;
  range?: number;
  knockback?: number;
}

export interface CombatEvent {
  type: 'phase' | 'hitstop_start' | 'hitstop_end' | 'attack_end';
  attackId: string | null;
  phase: CombatPhase;
  prevPhase?: CombatPhase;
}

export type CombatEventListener = (event: CombatEvent) => void;

export class CombatFrameMachine {
  private currentAttack: AttackFrameData | null = null;
  private phase: CombatPhase = 'idle';
  private phaseElapsed = 0;
  private totalElapsed = 0;
  private hitstopTimer = 0;
  private readonly listeners: CombatEventListener[] = [];

  onEvent(listener: CombatEventListener): () => void {
    this.listeners.push(listener);
    return () => {
      const idx = this.listeners.indexOf(listener);
      if (idx >= 0) this.listeners.splice(idx, 1);
    };
  }

  private emit(ev: CombatEvent, out: CombatEvent[]): void {
    out.push(ev);
    for (let i = 0; i < this.listeners.length; i++) {
      this.listeners[i](ev);
    }
  }

  getPhase(): CombatPhase {
    return this.phase;
  }

  getCurrentAttack(): AttackFrameData | null {
    return this.currentAttack;
  }

  getHitstopRemaining(): number {
    return this.hitstopTimer;
  }

  isHitstopActive(): boolean {
    return this.hitstopTimer > 0;
  }

  isActiveHitbox(): boolean {
    return this.phase === 'active' && this.hitstopTimer <= 0;
  }

  canCancel(): boolean {
    if (this.phase === 'idle') return true;
    if (this.phase !== 'recovery' || !this.currentAttack) return false;
    const dur = Math.max(this.currentAttack.recovery, 1e-5);
    const threshold = this.currentAttack.cancelWindowStart ?? 0.35;
    return this.phaseElapsed / dur >= threshold;
  }

  /** Progreso [0..1] dentro de la fase actual. */
  getPhaseProgress(): number {
    if (!this.currentAttack || this.phase === 'idle') return 0;
    const dur = this.getPhaseDuration(this.phase);
    if (dur <= 1e-6) return 1;
    return Math.max(0, Math.min(1, this.phaseElapsed / dur));
  }

  /** Progreso normalizado [0..1] del ataque completo. */
  getNormalizedTime(): number {
    if (!this.currentAttack || this.phase === 'idle') return 0;
    const total = this.currentAttack.startup + this.currentAttack.active + this.currentAttack.recovery;
    if (total <= 1e-6) return 1;
    return Math.max(0, Math.min(1, this.totalElapsed / total));
  }

  private getPhaseDuration(p: CombatPhase): number {
    if (!this.currentAttack) return 0;
    switch (p) {
      case 'startup':
        return Math.max(0, this.currentAttack.startup);
      case 'active':
        return Math.max(0, this.currentAttack.active);
      case 'recovery':
        return Math.max(0, this.currentAttack.recovery);
      default:
        return 0;
    }
  }

  /** Inicia un ataque si está en idle o dentro de la ventana de cancelación. */
  start(attack: AttackFrameData, force = false): boolean {
    if (!force && !this.canCancel()) return false;
    const prevPhase = this.phase;
    this.currentAttack = attack;
    this.phase = attack.startup > 0 ? 'startup' : attack.active > 0 ? 'active' : 'recovery';
    this.phaseElapsed = 0;
    this.totalElapsed = 0;
    const ev: CombatEvent = {
      type: 'phase',
      attackId: attack.id,
      phase: this.phase,
      prevPhase,
    };
    for (let i = 0; i < this.listeners.length; i++) {
      this.listeners[i](ev);
    }
    return true;
  }

  /** Activa congelamiento temporal `hitstop` (en segundos). */
  triggerHitstop(duration: number): void {
    if (!Number.isFinite(duration) || duration <= 0) return;
    const wasActive = this.hitstopTimer > 0;
    this.hitstopTimer = Math.max(this.hitstopTimer, duration);
    if (!wasActive) {
      const ev: CombatEvent = {
        type: 'hitstop_start',
        attackId: this.currentAttack?.id ?? null,
        phase: this.phase,
      };
      for (let i = 0; i < this.listeners.length; i++) {
        this.listeners[i](ev);
      }
    }
  }

  /** Cancela inmediatamente el ataque actual y vuelve a `idle`. */
  cancel(): void {
    if (this.phase === 'idle') return;
    const prevPhase = this.phase;
    const attackId = this.currentAttack?.id ?? null;
    this.currentAttack = null;
    this.phase = 'idle';
    this.phaseElapsed = 0;
    this.totalElapsed = 0;
    const ev: CombatEvent = {
      type: 'phase',
      attackId,
      phase: 'idle',
      prevPhase,
    };
    for (let i = 0; i < this.listeners.length; i++) {
      this.listeners[i](ev);
    }
  }

  /**
   * Avanza la máquina de fases respetando el temporizador `hitstop`.
   * Cuando `hitstopEnabled = false`, ignora la pausa de hitstop para comparación en el Lab 3D.
   */
  update(dt: number, hitstopEnabled = true): CombatEvent[] {
    const events: CombatEvent[] = [];
    if (dt <= 0) return events;

    if (this.hitstopTimer > 0) {
      if (!hitstopEnabled) {
        this.hitstopTimer = 0;
        this.emit({ type: 'hitstop_end', attackId: this.currentAttack?.id ?? null, phase: this.phase }, events);
      } else {
        this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
        if (this.hitstopTimer === 0) {
          this.emit({ type: 'hitstop_end', attackId: this.currentAttack?.id ?? null, phase: this.phase }, events);
        }
        // Durante el hitstop se congela el avance de las fases de ataque
        return events;
      }
    }

    if (this.phase === 'idle' || !this.currentAttack) return events;

    let remaining = dt;
    while (remaining > 0 && this.phase !== 'idle' && this.currentAttack) {
      const dur = this.getPhaseDuration(this.phase);
      const leftInPhase = dur - this.phaseElapsed;

      if (remaining < leftInPhase) {
        this.phaseElapsed += remaining;
        this.totalElapsed += remaining;
        remaining = 0;
      } else {
        const consumed = Math.max(0, leftInPhase);
        this.totalElapsed += consumed;
        remaining -= consumed;
        this.phaseElapsed = 0;

        const prevPhase = this.phase;
        const attackId = this.currentAttack.id;

        if (prevPhase === 'startup') {
          this.phase = this.currentAttack.active > 0 ? 'active' : 'recovery';
          this.emit({ type: 'phase', attackId, phase: this.phase, prevPhase }, events);
        } else if (prevPhase === 'active') {
          this.phase = this.currentAttack.recovery > 0 ? 'recovery' : 'idle';
          if (this.phase === 'idle') {
            this.currentAttack = null;
            this.emit({ type: 'phase', attackId, phase: 'idle', prevPhase }, events);
            this.emit({ type: 'attack_end', attackId, phase: 'idle', prevPhase }, events);
          } else {
            this.emit({ type: 'phase', attackId, phase: 'recovery', prevPhase }, events);
          }
        } else if (prevPhase === 'recovery') {
          this.phase = 'idle';
          this.currentAttack = null;
          this.emit({ type: 'phase', attackId, phase: 'idle', prevPhase }, events);
          this.emit({ type: 'attack_end', attackId, phase: 'idle', prevPhase }, events);
        }
      }
    }

    return events;
  }
}

/** Frame data preconfigurada para el arsenal de UMBRAL NEXUS. */
export const DEFAULT_ATTACK_FRAMES: Record<string, AttackFrameData> = {
  espada_runica_1: {
    id: 'espada_runica_1',
    startup: 0.08,
    active: 0.14,
    recovery: 0.2,
    cancelWindowStart: 0.35,
    hitstopDuration: 0.065,
    damage: 28,
    range: 3.1,
    knockback: 7.5,
  },
  espada_runica_heavy: {
    id: 'espada_runica_heavy',
    startup: 0.18,
    active: 0.18,
    recovery: 0.32,
    cancelWindowStart: 0.5,
    hitstopDuration: 0.12,
    damage: 48,
    range: 3.6,
    knockback: 12,
  },
  baculo_astral: {
    id: 'baculo_astral',
    startup: 0.1,
    active: 0.1,
    recovery: 0.24,
    cancelWindowStart: 0.4,
    hitstopDuration: 0.035,
    damage: 24,
    range: 24,
    knockback: 5,
  },
  blaster_xenon: {
    id: 'blaster_xenon',
    startup: 0.04,
    active: 0.08,
    recovery: 0.14,
    cancelWindowStart: 0.3,
    hitstopDuration: 0.03,
    damage: 22,
    range: 45,
    knockback: 4,
  },
};
