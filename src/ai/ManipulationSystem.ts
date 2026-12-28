/**
 * Sistema de Manipulación Psicológica y Faccional — rasgo firma de UMBRAL NEXUS.
 * - Rastrea `trust`, `suspicion`, `corruption`, `debt`, `deceptionAlerts`, `activeIllusion`
 *   y diplomacia por facción (`hostile | wary | truce | allied`).
 * - Ofrece encuentros de diálogo contextuales en español alineados con docs/02_PERSONAJES_Y_FACCIONES.md.
 * - Permite que el jugador manipule a la IA (provocar guerras entre facciones, señuelos, detectar mentiras).
 */
import type {
  DialogueOffer,
  DialogueOutcome,
  DiplomacyState,
  FactionId,
  FactionRelation,
  ManipulationEvent,
  ManipulationSnapshot,
  ManipulationTactic,
} from './types';

function clamp(value: number, min: number, max: number): number {
  if (Number.isNaN(value)) return min;
  if (value <= min) return min;
  if (value >= max) return max;
  return value;
}

const VALID_DIPLOMACY = new Set<DiplomacyState>(['hostile', 'wary', 'truce', 'allied']);

const ALL_FACTIONS: readonly FactionId[] = [
  'duendes',
  'bestias',
  'xenon_alien',
  'miticos',
  'jugador',
] as const;

export const DIALOGUE_OFFERS: readonly DialogueOffer[] = [
  {
    id: 'offer_grizk_bridge',
    npcId: 'npc_grizk',
    npcName: 'Grizk el Doblapactos',
    npcTitle: 'Rey de la Rendición Falsa · Clan Colmillo de Cobre',
    faction: 'duendes',
    biome: 'hueco_duendes',
    prompt:
      '«¡Quietecito, alto y resplandeciente! Nadie saca el acero hoy. Los pobres Colmillo de Cobre nos rendimos, ¿ves? Solo no mires la puerta de atrás mientras me ato la bota…»',
    tactic: 'falsa_rendicion',
    isBluffing: true,
    bluffHint: 'Sus ojos vigilan un matraz oculto tras la barricada.',
    choices: [
      {
        id: 'grizk_trust_truce',
        label: 'Aceptar la tregua de Grizk sin revisar el flanco',
        trustDelta: -10,
        suspicionDelta: 20,
        corruptionDelta: 12,
        debtDelta: -30,
        setsDiplomacy: 'truce',
        truceSeconds: 45,
        triggersBetrayal: true,
        isLie: true,
        hiddenCostSummary: 'Deuda oculta -30 y trampa de humo preparada.',
        responseText:
          '«¡Qué corazón tan blando! Toma este atajo… ah, perdona el humo azul, son los nervios del negocio.»',
        alertText: '¡ALERTA DE ENGAÑO! Grizk ocultaba cargas de plasma bajo la tarima.',
      },
      {
        id: 'grizk_reveal_bluff',
        label: '[Pulso Rúnico] Desenmascarar la emboscada oculta',
        trustDelta: 22,
        suspicionDelta: -15,
        corruptionDelta: -5,
        debtDelta: 25,
        deceptionReveal: true,
        setsDiplomacy: 'truce',
        truceSeconds: 120,
        grantsKnowledge: 'mapa_hueco_duendes',
        responseText:
          '«¡Ah, qué ojo fino! Me encanta negociar con gente seria. Guarda el brillo azul y te cedo paso seguro y un favor pendiente.»',
        alertText: 'Engaño detectado: pacto honesto forjado con Grizk (+22 Confianza, +25 Deuda).',
      },
      {
        id: 'grizk_bribe',
        label: 'Ofrecer suministros para forzar alianza comercial',
        trustDelta: 16,
        suspicionDelta: -10,
        corruptionDelta: 0,
        debtDelta: 20,
        setsDiplomacy: 'allied',
        truceSeconds: 180,
        responseText:
          '«¡Cobre vivo y pan caliente! Los Colmillo de Cobre te debemos una, Portador.»',
        alertText: 'Tregua comercial sellada con el Clan Colmillo de Cobre.',
      },
    ],
  },
  {
    id: 'offer_aetherion_equation',
    npcId: 'npc_aetherion',
    npcName: 'VEX-0 / Aetherion',
    npcTitle: 'Emisario de Luz Fría · Cohorte Xenón',
    faction: 'xenon_alien',
    biome: 'crater_ovni',
    prompt:
      '«No te pido fe, Portador. La fe es un error de redondeo. Cede parte de tu firma neural y te entregaré el mapa térmico completo del Nexo Xenón.»',
    tactic: 'amplificacion_corrupcion',
    isBluffing: true,
    bluffHint: 'El contorno del holograma sufre micro-glitches magenta cada 0.8 s.',
    choices: [
      {
        id: 'aetherion_accept',
        label: 'Aceptar el conocimiento corrupto de la red Xenón',
        trustDelta: -12,
        suspicionDelta: 25,
        corruptionDelta: 22,
        debtDelta: -25,
        setsDiplomacy: 'truce',
        truceSeconds: 90,
        grantsKnowledge: 'coordenadas_nucleo_xenon',
        isLie: true,
        hiddenCostSummary: 'Corrupción +22 y sincronización con el Tejedor de Ecos.',
        responseText:
          '«Decisión estadísticamente óptima. Tu muñeca ahora resuena con un 18% más de eficiencia.»',
        alertText: 'Conocimiento Xenón asimilado… pero tu Corrupción aumenta (+22).',
      },
      {
        id: 'aetherion_scan_glitch',
        label: 'Silencio táctico: analizar la estática del holograma',
        trustDelta: 8,
        suspicionDelta: -10,
        corruptionDelta: -6,
        debtDelta: 10,
        deceptionReveal: true,
        grantsKnowledge: 'glifo_tejedor_ecos',
        responseText:
          '«…Detecto latencia en tu evaluación. Curioso. Retiro la oferta por ahora, Portador.»',
        alertText: '¡ALERTA DE ENGAÑO! Firma oculta del Tejedor de Ecos detectada en Aetherion.',
      },
    ],
  },
  {
    id: 'offer_miria_shard',
    npcId: 'npc_miria',
    npcName: 'Miria de los Telares',
    npcTitle: 'La Mentora Ciega · Círculo de los Telares',
    faction: 'miticos',
    biome: 'bosque_feerico',
    prompt:
      '«Siento el peso de tu pulso en el suelo. Perdóname por callar el origen de la Esquirla: temía que la verdad te quebrara antes del alba.»',
    tactic: 'oferta_envenenada',
    isBluffing: false,
    bluffHint: 'Sus manos tiemblan levemente, pero su ritmo cardíaco es sincero.',
    choices: [
      {
        id: 'miria_forgive',
        label: 'Perdonar su omisión y anclar la Esquirla al Santuario',
        trustDelta: 24,
        suspicionDelta: -20,
        corruptionDelta: -15,
        debtDelta: 15,
        setsDiplomacy: 'allied',
        grantsKnowledge: 'ritual_purificacion_santuario',
        responseText:
          '«Gracias, Portador. Mientras escuches el peso de la piedra, no estarás solo.»',
        alertText: 'Vínculo restaurado con Miria (-15 Corrupción, +24 Confianza).',
      },
      {
        id: 'miria_confront',
        label: 'Reprocharle con dureza sus secretos',
        trustDelta: -18,
        suspicionDelta: 22,
        corruptionDelta: 10,
        debtDelta: -10,
        setsDiplomacy: 'wary',
        responseText:
          '«Quizá tengas razón… pero la rabia suena igual que el eco que nos caza.»',
        alertText: 'Tensión con el Círculo de los Telares (-18 Confianza, +10 Corrupción).',
      },
    ],
  },
  {
    id: 'offer_weaver_mirror',
    npcId: 'boss_tejedor',
    npcName: 'El Tejedor de Ecos',
    npcTitle: 'La Sombra detrás del Archivo · Coro del Eco',
    faction: 'xenon_alien',
    biome: 'anomalia_monolitos',
    prompt:
      '«Curioso cómo te enfadas cuando yo uso atajos. Entrégame el control de las reliquias y crearé una biblioteca sin pérdida ni mentiras.»',
    tactic: 'falsa_alianza',
    isBluffing: true,
    bluffHint: 'Imita tu propia voz con un desfase de 120 ms.',
    choices: [
      {
        id: 'weaver_reject',
        label: 'Rechazar la fusión y desenmascarar el eco falso',
        trustDelta: 15,
        suspicionDelta: -15,
        corruptionDelta: -12,
        debtDelta: 0,
        deceptionReveal: true,
        setsDiplomacy: 'hostile',
        responseText:
          '«¿Prefieres el barro y la duda? Entonces que la gravedad decida qué queda en pie.»',
        alertText: '¡ALERTA DE ENGAÑO! El Tejedor de Ecos ha sido expuesto.',
      },
      {
        id: 'weaver_submit',
        label: 'Escuchar la promesa de perfección del Tejedor',
        trustDelta: -25,
        suspicionDelta: 30,
        corruptionDelta: 30,
        debtDelta: -40,
        setsDiplomacy: 'truce',
        grantsKnowledge: 'frecuencia_archivo_eco',
        isLie: true,
        hiddenCostSummary: 'Corrupción extrema (+30) y pérdida de alianzas míticas.',
        responseText:
          '«Al fin silencio… Bienvenido a la ecuación eterna, nuevo emisario.»',
        alertText: 'ADVERTENCIA: La Corrupción se dispara (+30). El Santuario se vuelve hostil.',
      },
    ],
  },
];

export interface ManipulationSaveState {
  trust: number;
  suspicion: number;
  corruption: number;
  debt: number;
  deceptionAlerts: number;
  baitBonusScore: number;
  unlockedKnowledge?: string[];
  factions: Record<FactionId, FactionRelation>;
}

export class ManipulationSystem {
  private trust = 50;
  private suspicion = 15;
  private corruption = 0;
  private debt = 0;
  private deceptionAlerts = 0;
  private activeIllusion = false;
  private illusionTimer = 0;
  private baitBonusScore = 0;
  private nextEventId = 1;

  private readonly factions: Record<FactionId, FactionRelation>;
  private readonly recentEvents: ManipulationEvent[] = [];
  private readonly alertFeed: string[] = [];
  private readonly unlockedKnowledge = new Set<string>();

  constructor(initial?: Partial<{ trust: number; suspicion: number; corruption: number; debt: number }>) {
    this.trust = clamp(initial?.trust ?? 50, 0, 100);
    this.suspicion = clamp(initial?.suspicion ?? 15, 0, 100);
    this.corruption = clamp(initial?.corruption ?? 0, 0, 100);
    this.debt = clamp(initial?.debt ?? 0, -100, 100);

    this.factions = {
      duendes: {
        faction: 'duendes',
        trust: 45,
        suspicion: 30,
        debt: 0,
        diplomacy: 'wary',
        truceRemainingSec: 0,
        knownLiesCount: 0,
      },
      bestias: {
        faction: 'bestias',
        trust: 20,
        suspicion: 40,
        debt: 0,
        diplomacy: 'hostile',
        truceRemainingSec: 0,
        knownLiesCount: 0,
      },
      xenon_alien: {
        faction: 'xenon_alien',
        trust: 30,
        suspicion: 35,
        debt: 0,
        diplomacy: 'hostile',
        truceRemainingSec: 0,
        knownLiesCount: 0,
      },
      miticos: {
        faction: 'miticos',
        trust: 65,
        suspicion: 10,
        debt: 0,
        diplomacy: 'allied',
        truceRemainingSec: 0,
        knownLiesCount: 0,
      },
      jugador: {
        faction: 'jugador',
        trust: 100,
        suspicion: 0,
        debt: 0,
        diplomacy: 'allied',
        truceRemainingSec: 0,
        knownLiesCount: 0,
      },
    };
  }

  private pushEvent(ev: Omit<ManipulationEvent, 'id' | 'timestamp'>): ManipulationEvent {
    const record: ManipulationEvent = {
      id: `manip_${this.nextEventId++}`,
      timestamp: Date.now(),
      ...ev,
    };
    this.recentEvents.push(record);
    if (this.recentEvents.length > 20) this.recentEvents.shift();

    this.alertFeed.push(ev.message);
    if (this.alertFeed.length > 10) this.alertFeed.shift();
    return record;
  }

  private recomputeGlobalAverages(): void {
    const active: FactionId[] = ['duendes', 'xenon_alien', 'miticos'];
    let tSum = 0;
    let sSum = 0;
    let dSum = 0;
    for (const f of active) {
      tSum += this.factions[f].trust;
      sSum += this.factions[f].suspicion;
      dSum += this.factions[f].debt;
    }
    this.trust = clamp(tSum / active.length, 0, 100);
    this.suspicion = clamp(sSum / active.length, 0, 100);
    this.debt = clamp(dSum / active.length, -100, 100);
  }

  getTrust(): number {
    return this.trust;
  }

  getSuspicion(): number {
    return this.suspicion;
  }

  getCorruption(): number {
    return this.corruption;
  }

  setCorruption(value: number): void {
    this.corruption = clamp(value, 0, 100);
  }

  getDebt(): number {
    return this.debt;
  }

  getDeceptionAlerts(): number {
    return this.deceptionAlerts;
  }

  isIllusionActive(): boolean {
    return this.activeIllusion;
  }

  getFactionRelation(faction: FactionId): FactionRelation {
    return { ...this.factions[faction] };
  }

  getDiplomacy(faction: FactionId): DiplomacyState {
    return this.factions[faction].diplomacy;
  }

  setDiplomacy(faction: FactionId, state: DiplomacyState, truceSeconds = 0): void {
    const rel = this.factions[faction];
    rel.diplomacy = state;
    rel.truceRemainingSec = Math.max(0, truceSeconds);
  }

  getOffers(biome?: string): DialogueOffer[] {
    if (!biome) return [...DIALOGUE_OFFERS];
    const matching = DIALOGUE_OFFERS.filter((o) => o.biome === biome);
    return matching.length > 0 ? matching : [...DIALOGUE_OFFERS];
  }

  getOfferById(offerId: string): DialogueOffer | undefined {
    return DIALOGUE_OFFERS.find((o) => o.id === offerId);
  }

  hasKnowledge(key: string): boolean {
    return this.unlockedKnowledge.has(key);
  }

  /**
   * Aplica una elección de diálogo: muta ejes psicológicos/faccionales, diplomacia,
   * detecta engaños o activa traición inmediata.
   */
  applyDialogueChoice(offerId: string, choiceId: string): DialogueOutcome {
    const offer = this.getOfferById(offerId);
    if (!offer) {
      throw new Error(`Oferta de diálogo no encontrada: ${offerId}`);
    }
    const choice = offer.choices.find((c) => c.id === choiceId);
    if (!choice) {
      throw new Error(`Opción de diálogo no encontrada: ${choiceId} en ${offerId}`);
    }

    const rel = this.factions[offer.faction];
    rel.trust = clamp(rel.trust + choice.trustDelta, 0, 100);
    rel.suspicion = clamp(rel.suspicion + choice.suspicionDelta, 0, 100);
    rel.debt = clamp(rel.debt + choice.debtDelta, -100, 100);
    this.corruption = clamp(this.corruption + choice.corruptionDelta, 0, 100);

    if (choice.setsDiplomacy) {
      rel.diplomacy = choice.setsDiplomacy;
      rel.truceRemainingSec = Math.max(0, choice.truceSeconds ?? 0);
    }

    if (choice.grantsKnowledge) {
      this.unlockedKnowledge.add(choice.grantsKnowledge);
    }

    let deceptionDetected = false;
    if (choice.deceptionReveal) {
      deceptionDetected = true;
      rel.knownLiesCount += 1;
      this.detectDeception(offer.npcName, offer.tactic, choice.alertText);
    } else if (choice.isLie || choice.triggersBetrayal) {
      this.deceptionAlerts += 1;
      this.pushEvent({
        faction: offer.faction,
        tactic: offer.tactic,
        detectedByPlayer: false,
        message: choice.alertText,
        rewardSummary: choice.grantsKnowledge ? `Conocimiento: ${choice.grantsKnowledge}` : 'Beneficio inmediato',
        hiddenCostSummary: choice.hiddenCostSummary ?? 'Posible traición o deuda oculta.',
      });
    } else {
      this.pushEvent({
        faction: offer.faction,
        tactic: offer.tactic,
        detectedByPlayer: false,
        message: choice.alertText,
        rewardSummary: `Confianza ${choice.trustDelta >= 0 ? '+' : ''}${choice.trustDelta}`,
        hiddenCostSummary: 'Ninguno',
      });
    }

    this.recomputeGlobalAverages();

    return {
      offerId: offer.id,
      choiceId: choice.id,
      npcName: offer.npcName,
      faction: offer.faction,
      responseText: choice.responseText,
      alertText: choice.alertText,
      deceptionDetected,
      betrayalTriggered: Boolean(choice.triggersBetrayal),
      knowledgeGranted: choice.grantsKnowledge,
      diplomacy: rel.diplomacy,
      trust: this.trust,
      suspicion: this.suspicion,
      corruption: this.corruption,
      debt: this.debt,
    };
  }

  /**
   * Registra una alerta de engaño (por falsa rendición, bluff detectado o escaneo rúnico).
   */
  detectDeception(sourceLabel: string, tactic: ManipulationTactic, reasonSpanish: string): ManipulationEvent {
    this.deceptionAlerts += 1;
    const msg = reasonSpanish.includes('ALERTA') || reasonSpanish.includes('Engaño')
      ? reasonSpanish
      : `¡ALERTA DE ENGAÑO! (${sourceLabel}): ${reasonSpanish}`;
    return this.pushEvent({
      faction: sourceLabel.toLowerCase().includes('grizk') || sourceLabel.toLowerCase().includes('duende')
        ? 'duendes'
        : sourceLabel.toLowerCase().includes('vex') || sourceLabel.toLowerCase().includes('aetherion')
          ? 'xenon_alien'
          : 'miticos',
      tactic,
      detectedByPlayer: true,
      message: msg,
      rewardSummary: 'Engaño neutralizado antes del impacto',
      hiddenCostSummary: 'Ninguno',
    });
  }

  /**
   * El jugador provoca un conflicto entre dos facciones (ej. atraer un OVNI sobre un campamento duende).
   */
  baitFactionConflict(
    sourceFaction: FactionId,
    targetFaction: FactionId,
    locationLabel = 'la cuenca',
  ): { bonusScore: number; event: ManipulationEvent } {
    const bonusScore = 150;
    this.baitBonusScore += bonusScore;

    if (sourceFaction !== 'jugador') {
      this.factions[sourceFaction].diplomacy = 'hostile';
      this.factions[sourceFaction].suspicion = clamp(this.factions[sourceFaction].suspicion + 15, 0, 100);
    }
    if (targetFaction !== 'jugador') {
      this.factions[targetFaction].diplomacy = 'hostile';
      this.factions[targetFaction].suspicion = clamp(this.factions[targetFaction].suspicion + 15, 0, 100);
    }
    this.recomputeGlobalAverages();

    const message = `¡MANIPULACIÓN FACCIONAL! Has enfrentado a ${sourceFaction} contra ${targetFaction} en ${locationLabel} (+${bonusScore} pts).`;
    const event = this.pushEvent({
      faction: targetFaction,
      tactic: 'conflicto_provocado',
      detectedByPlayer: true,
      message,
      rewardSummary: `+${bonusScore} puntos de astucia`,
      hiddenCostSummary: 'Mayor hostilidad regional entre facciones.',
    });

    return { bonusScore, event };
  }

  /**
   * Activa el estado de ilusión/señuelo para sigilo y distracción de IA.
   */
  triggerIllusionDecoy(durationSec: number, locationLabel = 'posición actual'): void {
    const valid = Number.isFinite(durationSec) && durationSec > 0;
    this.activeIllusion = valid;
    this.illusionTimer = valid ? durationSec : 0;
    if (this.activeIllusion) {
      this.pushEvent({
        faction: 'jugador',
        tactic: 'senuelo_ilusion',
        detectedByPlayer: true,
        message: `Señuelo holográfico desplegado en ${locationLabel} (${durationSec.toFixed(1)} s).`,
        rewardSummary: 'Desvía percepción e investigaciones de la IA',
        hiddenCostSummary: 'Aumenta ligeramente tu Corrupción al abusar del velo.',
      });
    }
  }

  clearIllusionDecoy(): void {
    this.activeIllusion = false;
    this.illusionTimer = 0;
  }

  /**
   * Evalúa determinísticamente la utilidad de traición de una facción (docs/05 §7.3).
   */
  evaluateBetrayalUtility(
    faction: FactionId,
    playerHpRatio: number,
    playerCorruption: number,
    rngRoll: number,
  ): { shouldBetray: boolean; utility: number } {
    const rel = this.factions[faction];
    const weaknessFactor = playerHpRatio < 0.4 ? 0.35 : 0.0;
    const corruptionFactor = (clamp(playerCorruption, 0, 100) / 100) * 0.25;
    const distrustFactor = ((100 - rel.trust) / 100) * 0.3;
    const debtPenalty = rel.debt < -20 ? 0.2 : 0.0;

    const utility = Math.min(1, weaknessFactor + corruptionFactor + distrustFactor + debtPenalty);
    return { shouldBetray: utility > 0.55 && rngRoll < utility, utility };
  }

  update(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;

    if (this.activeIllusion) {
      this.illusionTimer -= dt;
      if (this.illusionTimer <= 0) {
        this.illusionTimer = 0;
        this.activeIllusion = false;
      }
    }

    for (const f of ALL_FACTIONS) {
      const rel = this.factions[f];
      if (rel.truceRemainingSec > 0) {
        rel.truceRemainingSec = Math.max(0, rel.truceRemainingSec - dt);
        if (rel.truceRemainingSec === 0 && rel.diplomacy === 'truce') {
          rel.diplomacy = rel.trust >= 60 ? 'allied' : 'wary';
        }
      }
    }
  }

  getSnapshot(): ManipulationSnapshot {
    const diplomacy = {} as Record<FactionId, DiplomacyState>;
    const factionsCopy = {} as Record<FactionId, FactionRelation>;
    for (const f of ALL_FACTIONS) {
      diplomacy[f] = this.factions[f].diplomacy;
      factionsCopy[f] = { ...this.factions[f] };
    }
    return {
      trust: this.trust,
      suspicion: this.suspicion,
      corruption: this.corruption,
      debt: this.debt,
      deceptionAlerts: this.deceptionAlerts,
      activeIllusion: this.activeIllusion,
      illusionRemainingSec: this.illusionTimer,
      baitBonusScore: this.baitBonusScore,
      diplomacy,
      factions: factionsCopy,
      recentEvents: this.recentEvents.slice(),
      alertFeed: this.alertFeed.slice(),
    };
  }

  toSaveState(): ManipulationSaveState {
    const factionsCopy = {} as Record<FactionId, FactionRelation>;
    for (const f of ALL_FACTIONS) {
      factionsCopy[f] = { ...this.factions[f] };
    }
    return {
      trust: this.trust,
      suspicion: this.suspicion,
      corruption: this.corruption,
      debt: this.debt,
      deceptionAlerts: this.deceptionAlerts,
      baitBonusScore: this.baitBonusScore,
      unlockedKnowledge: Array.from(this.unlockedKnowledge),
      factions: factionsCopy,
    };
  }

  loadSaveState(state: ManipulationSaveState): void {
    this.trust = clamp(state.trust, 0, 100);
    this.suspicion = clamp(state.suspicion, 0, 100);
    this.corruption = clamp(state.corruption, 0, 100);
    this.debt = clamp(state.debt, -100, 100);
    this.deceptionAlerts =
      Number.isFinite(state.deceptionAlerts) && state.deceptionAlerts >= 0
        ? Math.floor(state.deceptionAlerts)
        : 0;
    this.baitBonusScore =
      Number.isFinite(state.baitBonusScore) && state.baitBonusScore >= 0
        ? state.baitBonusScore
        : 0;
    this.unlockedKnowledge.clear();
    if (Array.isArray(state.unlockedKnowledge)) {
      for (const k of state.unlockedKnowledge) {
        if (typeof k === 'string') this.unlockedKnowledge.add(k);
      }
    }
    for (const f of ALL_FACTIONS) {
      const incoming = state.factions?.[f];
      if (!incoming || typeof incoming !== 'object') continue;
      const current = this.factions[f];
      this.factions[f] = {
        faction: f,
        trust: clamp(incoming.trust, 0, 100),
        suspicion: clamp(incoming.suspicion, 0, 100),
        debt: clamp(incoming.debt, -100, 100),
        diplomacy: VALID_DIPLOMACY.has(incoming.diplomacy) ? incoming.diplomacy : current.diplomacy,
        truceRemainingSec:
          Number.isFinite(incoming.truceRemainingSec) && incoming.truceRemainingSec >= 0
            ? incoming.truceRemainingSec
            : 0,
        knownLiesCount:
          Number.isFinite(incoming.knownLiesCount) && incoming.knownLiesCount >= 0
            ? Math.floor(incoming.knownLiesCount)
            : 0,
      };
    }
    this.activeIllusion = false;
    this.illusionTimer = 0;
  }
}
