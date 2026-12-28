/**
 * Sistema de percepción física usando `physics.castRay` real de Jolt.
 * - Comprueba oclusión real de línea de visión (LOS) contra obstáculos estáticos/móviles.
 * - Aplica cono de visión (FOV), radio de audición y eventos de ruido.
 * - Consciente de `Velo de Ilusión` (reduce rango efectivo de detección drásticamente)
 *   y señuelos holográficos (prioriza investigar/atacar al señuelo).
 */
import { Layer, type PhysicsWorld, type Vec3Like } from '../physics';
import type {
  AIAgent,
  ActorSnapshot,
  FactionId,
  PerceptionContext,
  PerceptionResult,
} from './types';

export const LOS_LAYER_MASK: number[] = [
  Layer.NON_MOVING,
  Layer.MOVING,
  Layer.PLAYER,
  Layer.ENEMY,
  Layer.VEHICLE,
];

export const ILLUSION_DETECTION_MULT = 0.25;
export const ALERT_DECAY_SECONDS = 4.5;
export const DEFAULT_DECOY_ENTITY_ID = 999_001;
export const DEFAULT_DECOY_RADIUS = 28;

function distance3D(a: Vec3Like, b: Vec3Like): number {
  return Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
}

function normalize3D(x: number, y: number, z: number): Vec3Like {
  const len = Math.hypot(x, y, z);
  if (len <= 1e-6) return { x: 0, y: 0, z: 1 };
  return { x: x / len, y: y / len, z: z / len };
}

function dot3D(a: Vec3Like, b: Vec3Like): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

/**
 * Comprueba la línea de visión física real mediante `physics.castRay`.
 * Devuelve `true` si NO hay obstáculo bloqueando entre `origin` y `targetPos`.
 */
export function checkLineOfSight(
  physics: PhysicsWorld,
  origin: Vec3Like,
  targetPos: Vec3Like,
  ignoreBodyIndexAndSeq?: number,
  targetEntityId?: number,
  layerMask: number[] = LOS_LAYER_MASK,
): boolean {
  const dx = targetPos.x - origin.x;
  const dy = targetPos.y - origin.y;
  const dz = targetPos.z - origin.z;
  const dist = Math.hypot(dx, dy, dz);
  if (dist <= 0.15) return true;

  const dir = { x: dx / dist, y: dy / dist, z: dz / dist };
  const hit = physics.castRay(origin, dir, dist, ignoreBodyIndexAndSeq, layerMask);
  if (!hit) return true;

  // Si impacta directamente al cuerpo del objetivo, la LOS está despejada.
  if (targetEntityId !== undefined && hit.entityId === (targetEntityId >>> 0)) {
    return true;
  }

  // Margen pequeño cerca del destino (el rayo pudo rozar el borde del collider del objetivo).
  if (hit.distance >= dist - 0.35) {
    return true;
  }

  return false;
}

function isWithinFov(forward: Vec3Like, origin: Vec3Like, target: Vec3Like, fovDeg: number): boolean {
  if (fovDeg >= 360) return true;
  const dir = normalize3D(target.x - origin.x, target.y - origin.y, target.z - origin.z);
  const fwd = normalize3D(forward.x, forward.y, forward.z);
  const halfRad = (fovDeg * 0.5 * Math.PI) / 180;
  return dot3D(fwd, dir) >= Math.cos(halfRad);
}

function isHostilePair(
  agentFaction: FactionId,
  otherFaction: FactionId,
  diplomacy?: Partial<Record<FactionId, string>>,
): boolean {
  if (agentFaction === otherFaction) return false;
  if (agentFaction === 'jugador') return false;
  if (otherFaction === 'jugador') {
    const state = diplomacy?.[agentFaction];
    if (state === 'truce' || state === 'allied') return false;
    return true;
  }
  // Conflictos emergentes posibles entre facciones del mundo
  if (agentFaction === 'duendes' && otherFaction === 'xenon_alien') return true;
  if (agentFaction === 'xenon_alien' && otherFaction === 'duendes') return true;
  if (agentFaction === 'bestias') return true;
  if (agentFaction === 'miticos' && (otherFaction === 'xenon_alien' || otherFaction === 'duendes')) {
    return true;
  }
  return false;
}

/**
 * Evalúa percepción visual, auditiva, psiónica (corrupción), sigilo por `Velo de Ilusión`
 * y atracción hacia señuelo holográfico usando `physics.castRay` real.
 */
export function evaluatePerception(
  physics: PhysicsWorld,
  agent: AIAgent,
  actors: ReadonlyArray<ActorSnapshot>,
  context: PerceptionContext = {},
  dt = 1 / 60,
): PerceptionResult {
  const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
  const eyeOrigin: Vec3Like = {
    x: agent.position.x,
    y: agent.position.y + (agent.isUFO ? 0 : 1.4),
    z: agent.position.z,
  };

  const nightFactor =
    context.nightVisibilityFactor !== undefined
      ? Math.max(0.35, Math.min(1.2, context.nightVisibilityFactor))
      : 1.0;
  const corruption = Math.max(0, Math.min(100, context.playerCorruption ?? 0));
  const illusionActive = Boolean(context.playerIllusionActive);

  // 1. Comprobar prioridad del señuelo holográfico (Velo de Ilusión)
  if (context.decoyPosition) {
    const decoyPos = context.decoyPosition;
    const decoyEntityId = context.decoyEntityId ?? DEFAULT_DECOY_ENTITY_ID;
    const decoyRadius = context.decoyRadius ?? DEFAULT_DECOY_RADIUS;
    const decoyTarget: Vec3Like = { x: decoyPos.x, y: decoyPos.y + 1.0, z: decoyPos.z };
    const distToDecoy = distance3D(agent.position, decoyPos);

    if (distToDecoy <= decoyRadius) {
      const losOk = checkLineOfSight(
        physics,
        eyeOrigin,
        decoyTarget,
        agent.bodyIndexAndSeq,
        decoyEntityId,
      );
      if (losOk || distToDecoy <= agent.hearingRange * 1.15) {
        agent.lastKnownPos = { x: decoyPos.x, y: decoyPos.y, z: decoyPos.z };
        agent.perceivedTargetId = decoyEntityId;
        agent.alertTimer = ALERT_DECAY_SECONDS;
        agent.confidence = 0.92;
        return {
          visible: losOk,
          heard: distToDecoy <= agent.hearingRange * 1.15,
          targetEntityId: decoyEntityId,
          targetPosition: { x: decoyPos.x, y: decoyPos.y, z: decoyPos.z },
          targetFaction: 'jugador',
          isDecoy: true,
          distance: distToDecoy,
          losBlocked: !losOk,
          confidence: agent.confidence,
          lastKnownPosition: { ...agent.lastKnownPos },
        };
      }
    }
  }

  // 2. Comprobar candidatos reales (jugador y otras facciones/amenazas)
  let bestResult: {
    score: number;
    actor: ActorSnapshot;
    visible: boolean;
    heard: boolean;
    losBlocked: boolean;
    distance: number;
  } | null = null;

  let anyLosBlocked = false;

  for (let i = 0; i < actors.length; i++) {
    const actor = actors[i];
    if (!actor.isAlive || actor.entityId === agent.entityId) continue;

    const threatBonus = agent.threatTable[actor.entityId] ?? 0;
    const hostile =
      isHostilePair(agent.faction, actor.faction, context.diplomacy) || threatBonus > 0.1;
    if (!hostile) continue;

    const isPlayer =
      actor.faction === 'jugador' &&
      (context.playerEntityId === undefined || actor.entityId === context.playerEntityId);

    const dist = distance3D(agent.position, actor.position);

    // Rango efectivo visual (Velo de Ilusión reduce drásticamente el alcance)
    const stealthMult = isPlayer && illusionActive ? ILLUSION_DETECTION_MULT : 1.0;
    const effectiveVisionRange = agent.visionRange * nightFactor * stealthMult;

    // Aura psiónica por corrupción para bestias y aliens
    const psionicRange =
      isPlayer && corruption >= 50
        ? agent.faction === 'xenon_alien'
          ? 38
          : agent.faction === 'bestias'
            ? 24
            : 0
        : 0;

    let visible = false;
    let losBlocked = false;
    let heard = false;

    if (dist <= effectiveVisionRange) {
      const inFov =
        isWithinFov(agent.forward, agent.position, actor.position, agent.visionFovDeg) ||
        dist < 3.0;
      if (inFov) {
        const targetEye: Vec3Like = {
          x: actor.position.x,
          y: actor.position.y + (actor.isUFO ? 0 : 1.1),
          z: actor.position.z,
        };
        const los = checkLineOfSight(
          physics,
          eyeOrigin,
          targetEye,
          agent.bodyIndexAndSeq,
          actor.entityId,
        );
        if (los) {
          visible = true;
        } else {
          losBlocked = true;
          anyLosBlocked = true;
        }
      }
    }

    // Audición por proximidad o eventos de ruido
    const baseHear = agent.hearingRange * (isPlayer && illusionActive ? 0.35 : 1.0);
    if (dist <= baseHear) {
      heard = true;
    }
    if (!heard && context.noiseEvents) {
      for (let n = 0; n < context.noiseEvents.length; n++) {
        const ev = context.noiseEvents[n];
        if (ev.sourceEntityId !== actor.entityId) continue;
        const noiseDist = distance3D(agent.position, ev.position);
        if (noiseDist <= ev.radius * ev.intensity) {
          heard = true;
          break;
        }
      }
    }

    // Detección psiónica por corrupción alta (bestias y aliens)
    const psionicDetected = psionicRange > 0 && dist <= psionicRange && !(isPlayer && illusionActive);

    if (!visible && !heard && !psionicDetected) continue;

    // Si hay otra entidad marcada en threatTable con daño alto (p. ej. conflicto provocado OVNI vs Duendes), priorizarla
    const baseScore =
      (visible ? 2.0 : 1.0) +
      (actor.isDecoy ? 3.0 : 0) +
      Math.min(4.0, threatBonus * 0.05) +
      Math.max(0, 1 - dist / Math.max(1, agent.visionRange));

    if (!bestResult || baseScore > bestResult.score) {
      bestResult = {
        score: baseScore,
        actor,
        visible,
        heard: heard || psionicDetected,
        losBlocked,
        distance: dist,
      };
    }
  }

  if (bestResult) {
    const tPos = bestResult.actor.position;
    agent.lastKnownPos = { x: tPos.x, y: tPos.y, z: tPos.z };
    agent.perceivedTargetId = bestResult.actor.entityId;
    agent.alertTimer = ALERT_DECAY_SECONDS;
    agent.confidence = bestResult.visible ? 1.0 : Math.max(agent.confidence, 0.65);

    return {
      visible: bestResult.visible,
      heard: bestResult.heard,
      targetEntityId: bestResult.actor.entityId,
      targetPosition: { x: tPos.x, y: tPos.y, z: tPos.z },
      targetFaction: bestResult.actor.faction,
      isDecoy: Boolean(bestResult.actor.isDecoy),
      distance: bestResult.distance,
      losBlocked: bestResult.losBlocked,
      confidence: agent.confidence,
      lastKnownPosition: { ...agent.lastKnownPos },
    };
  }

  // Sin detección directa: decaer alerta y confianza exponencialmente
  agent.alertTimer = Math.max(0, agent.alertTimer - safeDt);
  agent.confidence = agent.confidence * Math.exp(-safeDt / ALERT_DECAY_SECONDS);
  if (agent.confidence < 0.03) {
    agent.confidence = 0;
  }
  if (agent.alertTimer <= 0) {
    agent.perceivedTargetId = null;
  }

  return {
    visible: false,
    heard: false,
    targetEntityId: agent.perceivedTargetId,
    targetPosition: null,
    targetFaction: null,
    isDecoy: false,
    distance: agent.lastKnownPos ? distance3D(agent.position, agent.lastKnownPos) : Infinity,
    losBlocked: anyLosBlocked,
    confidence: agent.confidence,
    lastKnownPosition: agent.lastKnownPos ? { ...agent.lastKnownPos } : null,
  };
}
