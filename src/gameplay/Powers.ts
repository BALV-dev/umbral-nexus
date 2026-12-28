/**
 * Sistema de los 4 Poderes Físicos reales sobre Jolt Physics:
 * 1. `telequinesis`: captura el cuerpo dinámico `Layer.MOVING` más cercano vía `castRay`/`overlapSphere`,
 *    lo suspende frente al jugador con fuerza PD/resorte (`physics.applyForce`) y lo lanza con `physics.applyImpulse`.
 * 2. `onda_gravitatoria`: `physics.overlapSphere` + impulso radial fuerte hacia afuera y arriba.
 * 3. `velo_ilusion`: modo sigilo (`activeIllusion = true`) + ancla de señuelo holográfico para `Perception`.
 * 4. `pulso_runico`: onda EMP/arcana que reduce levemente la corrupción, daña escudos alienígenas y emite `empStun`.
 */
import { Layer, type PhysicsBodyHandle, type PhysicsWorld, type Vec3Like } from '../physics';
import { ManipulationSystem, DEFAULT_DECOY_ENTITY_ID } from '../ai';
import { SurvivalSystem } from './SurvivalSystem';
import type { PowerActivationResult, PowerId } from './types';

export const POWER_CONFIG: Record<
  PowerId,
  { name: string; energyCost: number; cooldownSec: number; corruptionGain: number }
> = {
  telequinesis: {
    name: 'Telequinesis Gravitatoria',
    energyCost: 18,
    cooldownSec: 1.5,
    corruptionGain: 2,
  },
  onda_gravitatoria: {
    name: 'Onda Gravitatoria',
    energyCost: 28,
    cooldownSec: 6.0,
    corruptionGain: 6,
  },
  velo_ilusion: {
    name: 'Velo de Ilusión',
    energyCost: 20,
    cooldownSec: 8.0,
    corruptionGain: 3,
  },
  pulso_runico: {
    name: 'Pulso Rúnico',
    energyCost: 34,
    cooldownSec: 9.0,
    corruptionGain: 0,
  },
};

function normalizeVec(v: Vec3Like): Vec3Like {
  const len = Math.hypot(v.x, v.y, v.z);
  if (len <= 1e-6) return { x: 0, y: 0, z: -1 };
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

export class PowersSystem {
  private activePower: PowerId = 'telequinesis';
  private readonly cooldowns: Record<PowerId, number> = {
    telequinesis: 0,
    onda_gravitatoria: 0,
    velo_ilusion: 0,
    pulso_runico: 0,
  };

  // Estado de Telequinesis
  private grabbedHandle: PhysicsBodyHandle | null = null;
  private grabbedHoldDistance = 5.0;
  private grabbedMassEstimate = 15.0;

  // Estado de Velo de Ilusión / Señuelo
  private illusionTimer = 0;
  private decoyPosition: Vec3Like | null = null;

  // Buffers reutilizables
  private readonly tempPos: Vec3Like = { x: 0, y: 0, z: 0 };
  private readonly tempVel: Vec3Like = { x: 0, y: 0, z: 0 };

  getActivePower(): PowerId {
    return this.activePower;
  }

  setActivePower(id: PowerId): void {
    this.activePower = id;
  }

  getCooldown(id: PowerId): number {
    return this.cooldowns[id];
  }

  getGrabbedEntityId(): number | null {
    return this.grabbedHandle ? this.grabbedHandle.entityId : null;
  }

  isIllusionActive(): boolean {
    return this.illusionTimer > 0;
  }

  getDecoyPosition(): Vec3Like | null {
    return this.decoyPosition ? { ...this.decoyPosition } : null;
  }

  getDecoyEntityId(): number {
    return DEFAULT_DECOY_ENTITY_ID;
  }

  /**
   * Avanza enfriamientos, aplica la fuerza PD/resorte de Telequinesis si hay un cuerpo agarrado,
   * y actualiza la duración del Velo de Ilusión.
   */
  update(
    physics: PhysicsWorld,
    manipulation: ManipulationSystem | null,
    playerOrigin: Vec3Like,
    aimDirection: Vec3Like,
    dt: number,
  ): void {
    const safeDt = Math.max(0, Number.isFinite(dt) ? dt : 0);
    if (safeDt === 0) return;

    (Object.keys(this.cooldowns) as PowerId[]).forEach((k) => {
      if (this.cooldowns[k] > 0) {
        this.cooldowns[k] = Math.max(0, this.cooldowns[k] - safeDt);
      }
    });

    if (this.illusionTimer > 0) {
      this.illusionTimer = Math.max(0, this.illusionTimer - safeDt);
      if (this.illusionTimer <= 0) {
        this.decoyPosition = null;
        if (manipulation) manipulation.clearIllusionDecoy();
      }
    }

    // Suspensión PD/resorte real sobre el cuerpo Jolt capturado
    if (this.grabbedHandle) {
      if (!physics.hasBody(this.grabbedHandle)) {
        this.grabbedHandle = null;
        return;
      }
      const dir = normalizeVec(aimDirection);
      const anchor: Vec3Like = {
        x: playerOrigin.x + dir.x * this.grabbedHoldDistance,
        y: playerOrigin.y + Math.max(1.8, dir.y * this.grabbedHoldDistance + 1.4),
        z: playerOrigin.z + dir.z * this.grabbedHoldDistance,
      };

      physics.getBodyPose(this.grabbedHandle, this.tempPos);
      physics.getLinearVelocity(this.grabbedHandle, this.tempVel);

      const kp = 140 * (this.grabbedMassEstimate / 15);
      const kd = 22 * (this.grabbedMassEstimate / 15);
      let fx = (anchor.x - this.tempPos.x) * kp - this.tempVel.x * kd;
      let fy = (anchor.y - this.tempPos.y) * kp - this.tempVel.y * kd;
      let fz = (anchor.z - this.tempPos.z) * kp - this.tempVel.z * kd;

      const maxForce = 2400;
      const mag = Math.hypot(fx, fy, fz);
      if (mag > maxForce) {
        const s = maxForce / mag;
        fx *= s;
        fy *= s;
        fz *= s;
      }

      physics.applyForce(this.grabbedHandle, { x: fx, y: fy, z: fz });
    }
  }

  /**
   * Activa un poder físico real sobre Jolt Physics.
   */
  activate(
    powerId: PowerId,
    physics: PhysicsWorld,
    survival: SurvivalSystem,
    manipulation: ManipulationSystem | null,
    origin: Vec3Like,
    aimDirection: Vec3Like,
    options?: {
      ignoreBodyIndexAndSeq?: number;
      estimatedMass?: number;
      radius?: number;
      launchSpeed?: number;
    },
  ): PowerActivationResult {
    const cfg = POWER_CONFIG[powerId];
    const dir = normalizeVec(aimDirection);

    // 1. Telequinesis (segunda pulsación -> lanzar objeto retenido!)
    if (powerId === 'telequinesis') {
      if (this.grabbedHandle) {
        const launched = this.grabbedHandle;
        this.grabbedHandle = null;
        if (!physics.hasBody(launched)) {
          return {
            executed: false,
            powerId,
            energySpent: 0,
            cooldownRemaining: this.cooldowns.telequinesis,
            affectedEntityIds: [],
            grabbedEntityId: null,
            noiseRadius: 0,
            reason: 'El cuerpo capturado ya no existe.',
          };
        }
        physics.setGravityFactor(launched, 1.0);
        const speed = options?.launchSpeed ?? 28;
        const mass = options?.estimatedMass ?? this.grabbedMassEstimate;
        physics.applyImpulse(launched, {
          x: dir.x * speed * mass,
          y: (dir.y + 0.12) * speed * mass,
          z: dir.z * speed * mass,
        });
        this.cooldowns.telequinesis = cfg.cooldownSec;
        return {
          executed: true,
          powerId,
          energySpent: 0,
          cooldownRemaining: this.cooldowns.telequinesis,
          affectedEntityIds: [launched.entityId],
          grabbedEntityId: null,
          releasedEntityId: launched.entityId,
          noiseRadius: 18,
        };
      }

      if (this.cooldowns.telequinesis > 0) {
        return {
          executed: false,
          powerId,
          energySpent: 0,
          cooldownRemaining: this.cooldowns.telequinesis,
          affectedEntityIds: [],
          noiseRadius: 0,
          reason: 'Telequinesis en enfriamiento.',
        };
      }

      if (!survival.spendEnergy(cfg.energyCost)) {
        return {
          executed: false,
          powerId,
          energySpent: 0,
          cooldownRemaining: 0,
          affectedEntityIds: [],
          noiseRadius: 0,
          reason: 'Energía insuficiente para Telequinesis.',
        };
      }

      const maxReach = 18;
      let targetHandle: PhysicsBodyHandle | null = null;

      // Intentar selección precisa vía castRay
      const rayHit = physics.castRay(origin, dir, maxReach, options?.ignoreBodyIndexAndSeq, [
        Layer.MOVING,
      ]);
      if (rayHit) {
        const h = physics.getBodyHandleByEntityId(rayHit.entityId);
        if (h && h.motionType === 'dynamic') targetHandle = h;
      }

      // Fallback: cuerpo dinámico MOVING más cercano delante con overlapSphere
      if (!targetHandle) {
        const candidates = physics.overlapSphere(
          {
            x: origin.x + dir.x * 5,
            y: origin.y + dir.y * 5,
            z: origin.z + dir.z * 5,
          },
          10,
          [Layer.MOVING],
        );
        let bestDist = Infinity;
        for (const eid of candidates) {
          const h = physics.getBodyHandleByEntityId(eid);
          if (!h || h.motionType !== 'dynamic') continue;
          physics.getBodyPose(h, this.tempPos);
          const d = Math.hypot(
            this.tempPos.x - origin.x,
            this.tempPos.y - origin.y,
            this.tempPos.z - origin.z,
          );
          if (d < bestDist) {
            bestDist = d;
            targetHandle = h;
          }
        }
      }

      if (!targetHandle) {
        // Devolver energía si no había ningún cuerpo agarrable
        survival.restoreEnergy(cfg.energyCost);
        return {
          executed: false,
          powerId,
          energySpent: 0,
          cooldownRemaining: 0,
          affectedEntityIds: [],
          grabbedEntityId: null,
          noiseRadius: 0,
          reason: 'No hay cuerpos dinámicos al alcance.',
        };
      }

      this.grabbedHandle = targetHandle;
      this.grabbedMassEstimate = options?.estimatedMass ?? 15.0;
      this.grabbedHoldDistance = 5.0;
      physics.setGravityFactor(targetHandle, 0.0);
      physics.activateBody(targetHandle);
      survival.addCorruption(cfg.corruptionGain);

      return {
        executed: true,
        powerId,
        energySpent: cfg.energyCost,
        cooldownRemaining: 0,
        affectedEntityIds: [targetHandle.entityId],
        grabbedEntityId: targetHandle.entityId,
        corruptionDelta: cfg.corruptionGain,
        noiseRadius: 8,
      };
    }

    // Resto de poderes: verificar cooldown y energía
    if (this.cooldowns[powerId] > 0) {
      return {
        executed: false,
        powerId,
        energySpent: 0,
        cooldownRemaining: this.cooldowns[powerId],
        affectedEntityIds: [],
        noiseRadius: 0,
        reason: `${cfg.name} en enfriamiento.`,
      };
    }

    if (!survival.spendEnergy(cfg.energyCost)) {
      return {
        executed: false,
        powerId,
        energySpent: 0,
        cooldownRemaining: 0,
        affectedEntityIds: [],
        noiseRadius: 0,
        reason: `Energía insuficiente para ${cfg.name}.`,
      };
    }

    this.cooldowns[powerId] = cfg.cooldownSec;
    const dmgMult = survival.getPowerDamageMultiplier();

    // 2. Onda Gravitatoria
    if (powerId === 'onda_gravitatoria') {
      const radius = options?.radius ?? 9.5;
      const overlapped = physics.overlapSphere(origin, radius, [
        Layer.MOVING,
        Layer.ENEMY,
        Layer.VEHICLE,
      ]);
      const affected: number[] = [];

      for (const eid of overlapped) {
        const h = physics.getBodyHandleByEntityId(eid);
        if (!h) continue;
        affected.push(eid);
        if (h.motionType === 'dynamic') {
          physics.getBodyPose(h, this.tempPos);
          let dx = this.tempPos.x - origin.x;
          let dy = this.tempPos.y - origin.y;
          let dz = this.tempPos.z - origin.z;
          const dist = Math.hypot(dx, dy, dz);
          if (dist <= 0.01) {
            dx = dir.x;
            dy = 0.4;
            dz = dir.z;
          } else {
            dx /= dist;
            dy /= dist;
            dz /= dist;
          }
          const falloff = Math.max(0.25, 1 - dist / radius);
          const strength = 220 * falloff * dmgMult;
          physics.applyImpulse(h, {
            x: dx * strength,
            y: Math.max(0.45, dy + 0.55) * strength * 0.75,
            z: dz * strength,
          });
        }
      }

      survival.addCorruption(cfg.corruptionGain);
      return {
        executed: true,
        powerId,
        energySpent: cfg.energyCost,
        cooldownRemaining: cfg.cooldownSec,
        affectedEntityIds: affected,
        corruptionDelta: cfg.corruptionGain,
        noiseRadius: 35,
      };
    }

    // 3. Velo de Ilusión (Sigilo + Señuelo Holográfico)
    if (powerId === 'velo_ilusion') {
      const durationSec = 7.0;
      this.illusionTimer = durationSec;
      this.decoyPosition = {
        x: origin.x + dir.x * 6.0,
        y: origin.y,
        z: origin.z + dir.z * 6.0,
      };
      if (manipulation) {
        manipulation.triggerIllusionDecoy(durationSec, 'flanco cercano');
      }
      survival.addCorruption(cfg.corruptionGain);
      return {
        executed: true,
        powerId,
        energySpent: cfg.energyCost,
        cooldownRemaining: cfg.cooldownSec,
        affectedEntityIds: [DEFAULT_DECOY_ENTITY_ID],
        decoyPosition: { ...this.decoyPosition },
        corruptionDelta: cfg.corruptionGain,
        noiseRadius: 4,
      };
    }

    // 4. Pulso Rúnico (EMP + Purificación leve)
    const radius = options?.radius ?? 14.0;
    const affected = physics.overlapSphere(origin, radius, [
      Layer.ENEMY,
      Layer.VEHICLE,
      Layer.MOVING,
    ]);
    const purified = survival.purifyCorruption(12);
    const shieldDamage = Math.round(35 * dmgMult);

    return {
      executed: true,
      powerId,
      energySpent: cfg.energyCost,
      cooldownRemaining: cfg.cooldownSec,
      affectedEntityIds: affected,
      empStun: {
        entityIds: affected,
        durationSec: 4.0,
        shieldDamage,
      },
      corruptionDelta: -purified,
      noiseRadius: 24,
    };
  }

  /** Suelta cualquier objeto retenido por Telequinesis (p. ej. al morir o pausar). */
  releaseGrabbed(physics: PhysicsWorld): void {
    const handle = this.grabbedHandle;
    this.grabbedHandle = null;
    if (handle && physics.hasBody(handle)) {
      physics.setGravityFactor(handle, 1.0);
    }
  }

  /** Reinicia enfriamientos, ilusión, señuelo y cuerpo retenido por Telequinesis. */
  reset(physics?: PhysicsWorld): void {
    if (physics) {
      this.releaseGrabbed(physics);
    } else {
      this.grabbedHandle = null;
    }
    this.activePower = 'telequinesis';
    this.cooldowns.telequinesis = 0;
    this.cooldowns.onda_gravitatoria = 0;
    this.cooldowns.velo_ilusion = 0;
    this.cooldowns.pulso_runico = 0;
    this.illusionTimer = 0;
    this.decoyPosition = null;
  }
}
