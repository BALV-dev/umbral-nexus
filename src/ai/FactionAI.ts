/**
 * Controlador táctico HFSM/Utility por facción para UMBRAL NEXUS.
 * - Duendes (`duendes`): coordinación en manada (flanqueo), emboscada, robo de orbes,
 *   falsa rendición ("¡Piedad, jefe!") con traición si el jugador se acerca, huida a HP < 20%,
 *   y pánico/conflicto emergente si un OVNI barre sobre su campamento.
 * - Bestias (`bestias`): acecho territorial, carga rápida y retirada si están aturdidas o heridas.
 * - Aliens/OVNIs (`xenon_alien`): patrulla orbital, escaneo con LOS, abducción por rayo tractor,
 *   despliegue de señuelos bajo daño fuerte y vulnerabilidad a Pulso Rúnico (EMP).
 * - Míticos (`miticos`): guardián territorial del Santuario, reacciona a intrusión o alta corrupción.
 */
import type { PhysicsWorld, Vec3Like } from '../physics';
import { ManipulationSystem } from './ManipulationSystem';
import { evaluatePerception } from './Perception';
import type {
  AIAgent,
  AIState,
  AISteerOutput,
  ActorSnapshot,
  FactionId,
  PerceptionContext,
} from './types';

function distXZ(a: Vec3Like, b: Vec3Like): number {
  return Math.hypot(b.x - a.x, b.z - a.z);
}

function dist3D(a: Vec3Like, b: Vec3Like): number {
  return Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
}

function normalizeXZ(dx: number, dz: number): { x: number; z: number } {
  const len = Math.hypot(dx, dz);
  if (len <= 1e-5) return { x: 0, z: 0 };
  return { x: dx / len, z: dz / len };
}

function yawFromDir(x: number, z: number): number {
  return Math.atan2(-x, -z);
}

function getBaitLocationLabel(x: number, z: number): string {
  if (x > 40 && z < -40) return 'Cráter del OVNI';
  if (x < -40 && z > 40) return 'Hueco de los Duendes';
  if (x < -40 && z < -40) return 'Santuario de los Mitos';
  if (x > 40 && z > 40) return 'Anomalía de los Monolitos';
  return 'Bosque Feérico';
}

export interface CreateAgentOptions {
  id: string;
  entityId: number;
  faction: FactionId;
  homePosition: Vec3Like;
  position?: Vec3Like;
  hp?: number;
  maxHp?: number;
  patrolRadius?: number;
  visionRange?: number;
  visionFovDeg?: number;
  hearingRange?: number;
  moveSpeed?: number;
  bodyIndexAndSeq?: number;
  role?: AIAgent['role'];
  isUFO?: boolean;
  isAirborne?: boolean;
  sanctuaryCenter?: Vec3Like;
  sanctuaryRadius?: number;
}

export function createAIAgent(opts: CreateAgentOptions): AIAgent {
  const maxHp = opts.maxHp ?? (opts.faction === 'miticos' ? 240 : opts.faction === 'xenon_alien' ? 160 : opts.faction === 'bestias' ? 120 : 60);
  const pos = opts.position ? { ...opts.position } : { ...opts.homePosition };
  return {
    id: opts.id,
    entityId: opts.entityId,
    faction: opts.faction,
    state: 'patrol',
    homePosition: { ...opts.homePosition },
    patrolRadius: opts.patrolRadius ?? (opts.faction === 'xenon_alien' ? 28 : 14),
    visionRange: opts.visionRange ?? (opts.faction === 'xenon_alien' ? 42 : opts.faction === 'miticos' ? 36 : 24),
    visionFovDeg: opts.visionFovDeg ?? (opts.faction === 'xenon_alien' ? 140 : 120),
    hearingRange: opts.hearingRange ?? (opts.faction === 'bestias' ? 14 : 10),
    moveSpeed:
      opts.moveSpeed ??
      (opts.faction === 'duendes'
        ? 5.8
        : opts.faction === 'bestias'
          ? 7.2
          : opts.faction === 'xenon_alien'
            ? 8.0
            : 5.0),
    hp: opts.hp ?? maxHp,
    maxHp,
    position: pos,
    forward: { x: 0, y: 0, z: 1 },
    yaw: 0,
    bodyIndexAndSeq: opts.bodyIndexAndSeq,
    alertTimer: 0,
    lastKnownPos: null,
    perceivedTargetId: null,
    confidence: 0,
    threatTable: {},
    surrenderedOnce: false,
    decoyDeployed: false,
    staggered: false,
    empStunTimer: 0,
    orbitAngle: 0,
    orbitDir: 1,
    stateTimer: 0,
    role: opts.role,
    sanctuaryCenter: opts.sanctuaryCenter ? { ...opts.sanctuaryCenter } : undefined,
    sanctuaryRadius: opts.sanctuaryRadius ?? 28,
    isUFO: opts.isUFO ?? opts.faction === 'xenon_alien',
    isAirborne: opts.isAirborne ?? opts.faction === 'xenon_alien',
    shieldActive: opts.faction === 'xenon_alien',
  };
}

export class FactionAI {
  private lastStateSummary: Record<string, number> = {};
  private readonly baitCooldowns = new Set<string>();
  private readonly ufoPanicAgents = new Set<string>();

  /** Reinicia cachés de pánico y cooldowns de provocación entre partidas. */
  reset(): void {
    this.lastStateSummary = {};
    this.baitCooldowns.clear();
    this.ufoPanicAgents.clear();
  }

  /**
   * Añade amenaza cruzada entre entidades (p. ej. un disparo desviado o provocación OVNI ↔ Duendes).
   */
  applyCrossFactionThreat(
    agents: ReadonlyArray<AIAgent>,
    attackerEntityId: number,
    victimEntityId: number,
    threatAmount: number,
  ): void {
    if (!Number.isFinite(threatAmount) || threatAmount <= 0) return;
    for (let i = 0; i < agents.length; i++) {
      const ag = agents[i];
      if (ag.entityId === victimEntityId) {
        const prev = Number.isFinite(ag.threatTable[attackerEntityId])
          ? ag.threatTable[attackerEntityId]
          : 0;
        ag.threatTable[attackerEntityId] = prev + threatAmount;
        ag.alertTimer = Math.max(ag.alertTimer, 6.0);
      }
    }
  }

  /**
   * Aplica aturdimiento EMP (Pulso Rúnico) sobre naves/unidades alienígenas.
   */
  applyEmpStun(agents: ReadonlyArray<AIAgent>, entityIds: ReadonlyArray<number>, durationSec = 4.0): number {
    const idSet = new Set(entityIds);
    let stunned = 0;
    for (let i = 0; i < agents.length; i++) {
      const ag = agents[i];
      if (idSet.has(ag.entityId) || (ag.isUFO && idSet.has(ag.entityId))) {
        ag.empStunTimer = Math.max(ag.empStunTimer, durationSec);
        ag.shieldActive = false;
        ag.state = 'idle';
        ag.stateTimer = 0;
        stunned++;
      }
    }
    return stunned;
  }

  /**
   * Devuelve el conteo actual de agentes por estado HFSM (`window.__UMBRAL_DEBUG__`).
   */
  getAIStateSummary(): Record<string, number> {
    return { ...this.lastStateSummary };
  }

  /**
   * Ejecuta un tick de percepción + decisión táctica HFSM/Utility para todos los agentes vivos.
   */
  step(
    physics: PhysicsWorld,
    agents: AIAgent[],
    actors: ReadonlyArray<ActorSnapshot>,
    context: PerceptionContext,
    manipulation: ManipulationSystem | null,
    dt: number,
  ): AISteerOutput[] {
    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 1 / 60;
    const summary: Record<string, number> = {};
    const outputs: AISteerOutput[] = [];

    // Índice rápido de actores por entityId
    const actorById = new Map<number, ActorSnapshot>();
    const ufoActors: ActorSnapshot[] = [];
    let playerActor: ActorSnapshot | undefined;
    for (let i = 0; i < actors.length; i++) {
      const a = actors[i];
      actorById.set(a.entityId, a);
      if (a.isAlive && a.isUFO) ufoActors.push(a);
      if (a.isAlive && a.faction === 'jugador' && !a.isDecoy) {
        if (context.playerEntityId === undefined || a.entityId === context.playerEntityId) {
          playerActor = a;
        }
      }
    }

    // Contar duendes vivos por índice para coordinación de flanqueo
    const goblins = agents.filter((a) => a.faction === 'duendes' && a.hp > 0);
    const goblinIndexMap = new Map<string, number>();
    goblins.forEach((g, idx) => goblinIndexMap.set(g.id, idx));

    const effectiveDiplomacy =
      context.diplomacy ?? (manipulation ? manipulation.getSnapshot().diplomacy : undefined);

    const effectiveContext: PerceptionContext = {
      ...context,
      diplomacy: effectiveDiplomacy,
      playerIllusionActive:
        context.playerIllusionActive ?? (manipulation ? manipulation.isIllusionActive() : false),
      playerCorruption:
        context.playerCorruption ?? (manipulation ? manipulation.getCorruption() : 0),
    };

    for (let i = 0; i < agents.length; i++) {
      const agent = agents[i];
      if (agent.hp <= 0) {
        agent.state = 'idle';
        continue;
      }

      // 1. Aturdimiento EMP (Pulso Rúnico sobre OVNIs/aliens)
      if (agent.empStunTimer > 0) {
        agent.empStunTimer = Math.max(0, agent.empStunTimer - safeDt);
        agent.state = 'idle';
        agent.speechBubble = '¡SISTEMA INESTABLE!';
        summary[agent.state] = (summary[agent.state] ?? 0) + 1;
        outputs.push({
          agentId: agent.id,
          entityId: agent.entityId,
          faction: agent.faction,
          state: 'idle',
          desiredVelocity: { x: 0, y: -1.5, z: 0 },
          desiredYaw: agent.yaw + safeDt * 3.5,
          targetPosition: null,
          shouldAttack: false,
          shouldSteal: false,
          shouldDeployDecoy: false,
          shouldAbduct: false,
          shouldBetray: false,
          speechBubble: agent.speechBubble,
        });
        continue;
      }

      // 2. Percepción física (castRay LOS, oído, ilusión, señuelo)
      const perc = evaluatePerception(physics, agent, actors, effectiveContext, safeDt);
      const hpRatio = agent.hp / Math.max(1, agent.maxHp);
      const prevState = agent.state;
      let nextState: AIState = prevState;
      let desiredVelocity: Vec3Like = { x: 0, y: 0, z: 0 };
      let targetPos: Vec3Like | null = perc.targetPosition ?? perc.lastKnownPosition;
      let shouldAttack = false;
      let shouldSteal = false;
      let shouldDeployDecoy = false;
      let shouldAbduct = false;
      let shouldBetray = false;
      let speechBubble: string | undefined;

      const trust = manipulation ? manipulation.getTrust() : 50;
      const corruption = effectiveContext.playerCorruption ?? 0;

      // 3. Controlador específico por facción
      if (agent.faction === 'duendes') {
        // ¿Un OVNI barre sobre el duende? Histéresis: entra < 26 m, sale > 32 m y dwell >= 0.6 s
        const wasInUfoPanic = this.ufoPanicAgents.has(agent.id);
        let overheadUfo: ActorSnapshot | undefined;
        let nearestUfoDist = Infinity;
        for (let u = 0; u < ufoActors.length; u++) {
          const d = distXZ(agent.position, ufoActors[u].position);
          if (d < nearestUfoDist) {
            nearestUfoDist = d;
            overheadUfo = ufoActors[u];
          }
        }
        const inUfoPanic =
          overheadUfo !== undefined &&
          (wasInUfoPanic
            ? nearestUfoDist <= 32 || agent.stateTimer < 0.6
            : nearestUfoDist < 26);

        if (inUfoPanic && overheadUfo) {
          this.ufoPanicAgents.add(agent.id);
          agent.threatTable[overheadUfo.entityId] = Math.max(
            agent.threatTable[overheadUfo.entityId] ?? 0,
            60,
          );
          if (manipulation && playerActor) {
            const playerInvolved =
              distXZ(playerActor.position, overheadUfo.position) < 50 ||
              distXZ(playerActor.position, agent.position) < 45;
            if (playerInvolved) {
              const pairKey = `${agent.id}_${overheadUfo.entityId}`;
              if (!this.baitCooldowns.has(pairKey)) {
                this.baitCooldowns.add(pairKey);
                manipulation.baitFactionConflict(
                  'xenon_alien',
                  'duendes',
                  getBaitLocationLabel(agent.position.x, agent.position.z),
                );
              }
            }
          }
          if (hpRatio < 0.55) {
            nextState = 'flee';
            const away = normalizeXZ(
              agent.position.x - overheadUfo.position.x,
              agent.position.z - overheadUfo.position.z,
            );
            desiredVelocity = {
              x: away.x * agent.moveSpeed * 1.15,
              y: 0,
              z: away.z * agent.moveSpeed * 1.15,
            };
            speechBubble = '¡El disco del cielo! ¡A cubierto!';
          } else {
            nextState = 'alert';
            targetPos = overheadUfo.position;
            const toUfo = normalizeXZ(
              overheadUfo.position.x - agent.position.x,
              overheadUfo.position.z - agent.position.z,
            );
            desiredVelocity = { x: toUfo.x * agent.moveSpeed, y: 0, z: toUfo.z * agent.moveSpeed };
            shouldAttack = nearestUfoDist < 16;
            speechBubble = '¡Tírenle bombas de hongo al OVNI!';
          }
        } else {
          if (wasInUfoPanic) {
            this.ufoPanicAgents.delete(agent.id);
          }
        }

        if (inUfoPanic) {
          // Ya se resolvió el estado en el bloque anterior.
        } else if (hpRatio < 0.2) {
          // Huida cuando HP < 20%
          nextState = 'flee';
          const ref = targetPos ?? playerActor?.position ?? agent.homePosition;
          const away = normalizeXZ(agent.position.x - ref.x, agent.position.z - ref.z);
          desiredVelocity = {
            x: away.x * agent.moveSpeed * 1.25,
            y: 0,
            z: away.z * agent.moveSpeed * 1.25,
          };
          speechBubble = '¡Patas para qué las quiero!';
        } else if (
          prevState === 'false_surrender' &&
          playerActor &&
          dist3D(agent.position, playerActor.position) < 3.8
        ) {
          // ¡Traición! El jugador se acercó demasiado durante la falsa rendición
          nextState = 'betray';
          shouldBetray = true;
          shouldAttack = true;
          targetPos = playerActor.position;
          const dir = normalizeXZ(
            playerActor.position.x - agent.position.x,
            playerActor.position.z - agent.position.z,
          );
          desiredVelocity = {
            x: dir.x * agent.moveSpeed * 1.45,
            y: 0,
            z: dir.z * agent.moveSpeed * 1.45,
          };
          speechBubble = '¡Ja! ¡Creíste mi rendición, incauto!';
          if (manipulation) {
            manipulation.detectDeception(
              'Duende Emboscador',
              'falsa_rendicion',
              '¡ALERTA DE ENGAÑO! El duende fingió rendirse y se lanzó a emboscada.',
            );
          }
        } else if (
          hpRatio >= 0.2 &&
          hpRatio <= 0.45 &&
          trust > 40 &&
          (!agent.surrenderedOnce || prevState === 'false_surrender')
        ) {
          // Falsa rendición firma de los duendes
          nextState = 'false_surrender';
          agent.surrenderedOnce = true;
          desiredVelocity = { x: 0, y: 0, z: 0 };
          speechBubble = '¡Piedad, jefe! ¡Nos rendimos!';
        } else if (
          effectiveContext.orbPositions &&
          effectiveContext.orbPositions.length > 0 &&
          this.findNearestOrb(agent.position, effectiveContext.orbPositions, 14)
        ) {
          const orb = this.findNearestOrb(agent.position, effectiveContext.orbPositions, 14)!;
          nextState = 'steal';
          shouldSteal = dist3D(agent.position, orb) < 2.2;
          targetPos = orb;
          const dir = normalizeXZ(orb.x - agent.position.x, orb.z - agent.position.z);
          desiredVelocity = {
            x: dir.x * agent.moveSpeed * 1.15,
            y: 0,
            z: dir.z * agent.moveSpeed * 1.15,
          };
          speechBubble = '¡Brilla! ¡Es mío!';
        } else if (perc.visible || perc.heard || perc.confidence > 0.25) {
          if (targetPos) {
            const targetActor =
              perc.targetEntityId !== null ? actorById.get(perc.targetEntityId) : undefined;
            const dToTarget = distXZ(agent.position, targetPos);

            if (goblins.length >= 2 && targetActor) {
              // Coordinación en manada: flanqueo perpendicular al heading del jugador
              nextState = 'flank';
              const gIdx = goblinIndexMap.get(agent.id) ?? 0;
              const side = gIdx % 2 === 0 ? 1 : -1;
              const fwd = normalizeXZ(targetActor.forward.x, targetActor.forward.z);
              const perpX = -fwd.z * side;
              const perpZ = fwd.x * side;
              const flankDist = 4.2;
              const flankTarget = {
                x: targetPos.x + perpX * flankDist,
                z: targetPos.z + perpZ * flankDist,
              };
              const toFlank = normalizeXZ(
                flankTarget.x - agent.position.x,
                flankTarget.z - agent.position.z,
              );
              desiredVelocity = {
                x: toFlank.x * agent.moveSpeed,
                y: 0,
                z: toFlank.z * agent.moveSpeed,
              };
              shouldAttack = dToTarget < 3.4;
              speechBubble = perc.isDecoy ? '¡Allá! ¡Destrúyanlo!' : undefined;
            } else if (
              effectiveContext.coverPositions &&
              effectiveContext.coverPositions.length > 0 &&
              dToTarget > 10
            ) {
              nextState = 'ambush';
              const cover = this.findNearestOrb(agent.position, effectiveContext.coverPositions, 12);
              if (cover) {
                const toCover = normalizeXZ(cover.x - agent.position.x, cover.z - agent.position.z);
                desiredVelocity = {
                  x: toCover.x * agent.moveSpeed * 0.9,
                  y: 0,
                  z: toCover.z * agent.moveSpeed * 0.9,
                };
              }
            } else {
              nextState = perc.isDecoy ? 'investigate' : 'alert';
              const dir = normalizeXZ(targetPos.x - agent.position.x, targetPos.z - agent.position.z);
              desiredVelocity = { x: dir.x * agent.moveSpeed, y: 0, z: dir.z * agent.moveSpeed };
              shouldAttack = dToTarget < 2.8;
            }
          }
        } else {
          // Patrulla orbital alrededor del campamento
          nextState = 'patrol';
          desiredVelocity = this.computeOrbitPatrol(agent, safeDt, 0.45);
        }
      } else if (agent.faction === 'bestias') {
        if (agent.staggered || hpRatio < 0.22) {
          nextState = 'flee';
          const ref = targetPos ?? agent.homePosition;
          const away = normalizeXZ(agent.position.x - ref.x, agent.position.z - ref.z);
          desiredVelocity = {
            x: away.x * agent.moveSpeed * 1.1,
            y: 0,
            z: away.z * agent.moveSpeed * 1.1,
          };
        } else if (targetPos && (perc.visible || perc.heard || perc.confidence > 0.2)) {
          const d = distXZ(agent.position, targetPos);
          if (d <= 14) {
            // Carga territorial rápida
            nextState = 'charge';
            const dir = normalizeXZ(targetPos.x - agent.position.x, targetPos.z - agent.position.z);
            desiredVelocity = {
              x: dir.x * agent.moveSpeed * 1.55,
              y: 0,
              z: dir.z * agent.moveSpeed * 1.55,
            };
            shouldAttack = d < 2.8;
          } else {
            // Acecho lento
            nextState = 'hunt';
            const dir = normalizeXZ(targetPos.x - agent.position.x, targetPos.z - agent.position.z);
            desiredVelocity = {
              x: dir.x * agent.moveSpeed * 0.55,
              y: 0,
              z: dir.z * agent.moveSpeed * 0.55,
            };
          }
        } else {
          nextState = 'patrol';
          desiredVelocity = this.computeOrbitPatrol(agent, safeDt, 0.35);
        }
      } else if (agent.faction === 'xenon_alien') {
        if (hpRatio < 0.5 && !agent.decoyDeployed) {
          // Despliegue de señuelos holográficos si recibe daño fuerte
          nextState = 'decoy';
          agent.decoyDeployed = true;
          shouldDeployDecoy = true;
          desiredVelocity = this.computeOrbitPatrol(agent, safeDt, 0.9);
          speechBubble = 'Desplegando contramedidas holográficas.';
        } else if (perc.visible && targetPos) {
          const horizontalDist = distXZ(agent.position, targetPos);
          if (
            prevState === 'abduct' ||
            (prevState === 'scan' && agent.stateTimer > 1.2) ||
            corruption >= 70 ||
            horizontalDist < 10
          ) {
            // Abducción: rayo tractor sobre el objetivo
            nextState = 'abduct';
            shouldAbduct = true;
            const toTarget = normalizeXZ(
              targetPos.x - agent.position.x,
              targetPos.z - agent.position.z,
            );
            desiredVelocity = {
              x: toTarget.x * agent.moveSpeed * 0.7,
              y: 0,
              z: toTarget.z * agent.moveSpeed * 0.7,
            };
          } else {
            // Escaneo fotónico activo con LOS confirmada
            nextState = 'scan';
            const toTarget = normalizeXZ(
              targetPos.x - agent.position.x,
              targetPos.z - agent.position.z,
            );
            desiredVelocity = {
              x: toTarget.x * agent.moveSpeed * 0.45,
              y: 0,
              z: toTarget.z * agent.moveSpeed * 0.45,
            };
          }
        } else if (perc.heard && targetPos) {
          nextState = 'investigate';
          const dir = normalizeXZ(targetPos.x - agent.position.x, targetPos.z - agent.position.z);
          desiredVelocity = { x: dir.x * agent.moveSpeed * 0.8, y: 0, z: dir.z * agent.moveSpeed * 0.8 };
        } else {
          // Patrulla orbital amplia
          nextState = 'patrol';
          desiredVelocity = this.computeOrbitPatrol(agent, safeDt, 0.55);
        }
      } else if (agent.faction === 'miticos') {
        const shrine = agent.sanctuaryCenter ?? agent.homePosition;
        const playerDistToShrine = playerActor ? distXZ(playerActor.position, shrine) : Infinity;
        const intruder =
          playerDistToShrine < (agent.sanctuaryRadius ?? 28) || corruption >= 50 || perc.visible;

        if (playerActor && trust >= 65 && corruption < 30 && !Object.keys(agent.threatTable).length) {
          nextState = 'allied';
          desiredVelocity = this.computeOrbitPatrol(agent, safeDt, 0.3, shrine);
        } else if (intruder && targetPos) {
          const d = distXZ(agent.position, targetPos);
          if (d < 16) {
            nextState = 'charge';
            const dir = normalizeXZ(targetPos.x - agent.position.x, targetPos.z - agent.position.z);
            desiredVelocity = {
              x: dir.x * agent.moveSpeed * 1.25,
              y: 0,
              z: dir.z * agent.moveSpeed * 1.25,
            };
            shouldAttack = d < 5.0;
          } else {
            nextState = 'alert';
            const dir = normalizeXZ(targetPos.x - agent.position.x, targetPos.z - agent.position.z);
            desiredVelocity = { x: dir.x * agent.moveSpeed * 0.8, y: 0, z: dir.z * agent.moveSpeed * 0.8 };
          }
          speechBubble =
            corruption >= 50
              ? 'Tu corrupción profana el Santuario.'
              : 'Has cruzado el umbral prohibido.';
        } else {
          nextState = 'patrol';
          desiredVelocity = this.computeOrbitPatrol(agent, safeDt, 0.3, shrine);
        }
      }

      if (nextState !== prevState) {
        agent.state = nextState;
        agent.stateTimer = 0;
      } else {
        agent.stateTimer += safeDt;
      }

      let desiredYaw = agent.yaw;
      if (Math.hypot(desiredVelocity.x, desiredVelocity.z) > 0.05) {
        desiredYaw = yawFromDir(desiredVelocity.x, desiredVelocity.z);
        const dirXZ = normalizeXZ(desiredVelocity.x, desiredVelocity.z);
        agent.forward = { x: dirXZ.x, y: 0, z: dirXZ.z };
      } else if (targetPos) {
        const dirXZ = normalizeXZ(targetPos.x - agent.position.x, targetPos.z - agent.position.z);
        if (dirXZ.x !== 0 || dirXZ.z !== 0) {
          desiredYaw = yawFromDir(dirXZ.x, dirXZ.z);
          agent.forward = { x: dirXZ.x, y: 0, z: dirXZ.z };
        }
      }
      agent.yaw = desiredYaw;
      agent.speechBubble = speechBubble;

      summary[agent.state] = (summary[agent.state] ?? 0) + 1;
      outputs.push({
        agentId: agent.id,
        entityId: agent.entityId,
        faction: agent.faction,
        state: agent.state,
        desiredVelocity,
        desiredYaw,
        targetPosition: targetPos ? { ...targetPos } : null,
        shouldAttack,
        shouldSteal,
        shouldDeployDecoy,
        shouldAbduct,
        shouldBetray,
        speechBubble,
      });
    }

    this.lastStateSummary = summary;
    return outputs;
  }

  private computeOrbitPatrol(
    agent: AIAgent,
    dt: number,
    angularSpeed: number,
    center?: Vec3Like,
  ): Vec3Like {
    const c = center ?? agent.homePosition;
    agent.orbitAngle += angularSpeed * agent.orbitDir * dt;
    const tx = c.x + Math.cos(agent.orbitAngle) * agent.patrolRadius;
    const tz = c.z + Math.sin(agent.orbitAngle) * agent.patrolRadius;
    const dir = normalizeXZ(tx - agent.position.x, tz - agent.position.z);
    return {
      x: dir.x * agent.moveSpeed * 0.6,
      y: 0,
      z: dir.z * agent.moveSpeed * 0.6,
    };
  }

  private findNearestOrb(
    origin: Vec3Like,
    positions: ReadonlyArray<Vec3Like>,
    maxDist: number,
  ): Vec3Like | null {
    let best: Vec3Like | null = null;
    let bestD = maxDist;
    for (let i = 0; i < positions.length; i++) {
      const p = positions[i];
      const d = dist3D(origin, p);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    return best;
  }
}
