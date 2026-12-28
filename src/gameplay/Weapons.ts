/**
 * Sistema de armas con Frame Data a 60 Hz (`startup / active / recovery`) y física real Jolt:
 * - `espada_runica`: arco cuerpo a cuerpo, knockback real (`applyImpulse`), hitstop (`0.065s` / `0.11s` crit).
 * - `baculo_astral`: crea cuerpos proyectil dinámicos reales en Jolt (`Layer.PROJECTILE`, CCD `linearCast: true`),
 *   rebote rúnico y limpieza RAII estricta (cero leaks).
 * - `blaster_xenon`: disparo hitscan usando `physics.castRay`, medidor de calor y sobrecalentamiento.
 */
import {
  FIXED_DT,
  Layer,
  type PhysicsBodyHandle,
  type PhysicsWorld,
  type QuatLike,
  type Vec3Like,
} from '../physics';
import { SurvivalSystem } from './SurvivalSystem';
import type {
  BlasterBeamEvent,
  ProjectilePose,
  TargetableEntity,
  WeaponAttackResult,
  WeaponFrameData,
  WeaponId,
} from './types';

export const WEAPON_FRAME_DATA: Record<WeaponId, WeaponFrameData> = {
  espada_runica: {
    id: 'espada_runica',
    name: 'Espada Rúnica del Umbral',
    startupFrames: 7,
    activeFrames: 6,
    recoveryFrames: 12,
    staminaCost: 12,
    energyCost: 0,
    heatCost: 0,
    baseDamage: 24,
    range: 3.4,
    arcDeg: 130,
    knockbackImpulse: 18,
    hitstopNormalSec: 0.065,
    hitstopCritSec: 0.11,
  },
  baculo_astral: {
    id: 'baculo_astral',
    name: 'Báculo Astral',
    startupFrames: 8,
    activeFrames: 2,
    recoveryFrames: 12,
    staminaCost: 0,
    energyCost: 10,
    heatCost: 0,
    baseDamage: 22,
    range: 60,
    arcDeg: 0,
    knockbackImpulse: 8,
    hitstopNormalSec: 0.033,
    hitstopCritSec: 0.065,
  },
  blaster_xenon: {
    id: 'blaster_xenon',
    name: 'Blaster Xenón',
    startupFrames: 4,
    activeFrames: 2,
    recoveryFrames: 7,
    staminaCost: 0,
    energyCost: 0,
    heatCost: 14,
    baseDamage: 18,
    range: 85,
    arcDeg: 0,
    knockbackImpulse: 6,
    hitstopNormalSec: 0.033,
    hitstopCritSec: 0.065,
  },
};

interface ActiveProjectile {
  id: number;
  entityId: number;
  handle: PhysicsBodyHandle;
  radius: number;
  damage: number;
  bouncesLeft: number;
  age: number;
  maxAge: number;
  lastPos: Vec3Like;
  velocity: Vec3Like;
  rotation: QuatLike;
}

export interface ProjectileHitEvent {
  projectileId: number;
  entityId: number;
  position: Vec3Like;
  damage: number;
  bounced: boolean;
}

function normalizeVec(v: Vec3Like): Vec3Like {
  const len = Math.hypot(v.x, v.y, v.z);
  if (len <= 1e-6) return { x: 0, y: 0, z: -1 };
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function getTargetHitSphere(t: TargetableEntity): { center: Vec3Like; radius: number } {
  const radius =
    typeof t.radius === 'number' && Number.isFinite(t.radius) && t.radius > 0 ? t.radius : 1.0;
  const heightOffset =
    !t.isUFO && typeof t.height === 'number' && Number.isFinite(t.height) && t.height > 0
      ? t.height * 0.5
      : 0;
  return {
    center: { x: t.position.x, y: t.position.y + heightOffset, z: t.position.z },
    radius,
  };
}

function intersectRaySphere(
  origin: Vec3Like,
  unitDir: Vec3Like,
  maxDist: number,
  center: Vec3Like,
  radius: number,
): { distance: number; point: Vec3Like } | null {
  if (!Number.isFinite(maxDist) || maxDist <= 0 || !Number.isFinite(radius) || radius <= 0) {
    return null;
  }
  const ocX = origin.x - center.x;
  const ocY = origin.y - center.y;
  const ocZ = origin.z - center.z;
  const b = ocX * unitDir.x + ocY * unitDir.y + ocZ * unitDir.z;
  const c = ocX * ocX + ocY * ocY + ocZ * ocZ - radius * radius;

  if (c <= 0) {
    return { distance: 0, point: { x: origin.x, y: origin.y, z: origin.z } };
  }
  if (b > 0) return null;
  const disc = b * b - c;
  if (disc < 0) return null;
  const t = -b - Math.sqrt(disc);
  if (t < 0 || t > maxDist) return null;
  return {
    distance: t,
    point: {
      x: origin.x + unitDir.x * t,
      y: origin.y + unitDir.y * t,
      z: origin.z + unitDir.z * t,
    },
  };
}

export class WeaponsSystem {
  private activeWeapon: WeaponId = 'espada_runica';
  private weaponTiers: Record<WeaponId, 1 | 2 | 3> = {
    espada_runica: 1,
    baculo_astral: 1,
    blaster_xenon: 1,
  };

  // Estado térmico del Blaster Xenón
  private heatLevel = 0;
  private overheated = false;
  private heatCoolDelay = 0;

  // Frame state machine (60 Hz)
  private currentAttackWeapon: WeaponId | null = null;
  private attackFrameElapsed = 0;

  // Proyectiles activos en Jolt (RAII)
  private nextProjectileId = 1;
  private nextProjectileEntityId = 800_000;
  private readonly projectiles: ActiveProjectile[] = [];
  private readonly tempPos: Vec3Like = { x: 0, y: 0, z: 0 };
  private readonly tempVel: Vec3Like = { x: 0, y: 0, z: 0 };
  private readonly tempQuat: QuatLike = { x: 0, y: 0, z: 0, w: 1 };

  getActiveWeapon(): WeaponId {
    return this.activeWeapon;
  }

  setActiveWeapon(id: WeaponId): void {
    this.activeWeapon = id;
  }

  getWeaponTier(id: WeaponId): 1 | 2 | 3 {
    return this.weaponTiers[id];
  }

  getWeaponTiers(): Record<WeaponId, 1 | 2 | 3> {
    return { ...this.weaponTiers };
  }

  setWeaponTiers(tiers: Record<WeaponId, 1 | 2 | 3>): void {
    this.weaponTiers = { ...tiers };
  }

  upgradeWeapon(id: WeaponId): 1 | 2 | 3 {
    const next = Math.min(3, this.weaponTiers[id] + 1) as 1 | 2 | 3;
    this.weaponTiers[id] = next;
    return next;
  }

  getHeatLevel(): number {
    return this.heatLevel;
  }

  isOverheated(): boolean {
    return this.overheated;
  }

  getActiveProjectileCount(): number {
    return this.projectiles.length;
  }

  private getTierMultiplier(id: WeaponId): number {
    const tier = this.weaponTiers[id];
    return tier === 3 ? 1.5 : tier === 2 ? 1.25 : 1.0;
  }

  /**
   * Avanza cooldown térmico, timers de frame-data y mueve/comprueba colisiones de proyectiles Jolt.
   */
  update(
    physics: PhysicsWorld,
    dt: number,
    targets?: ReadonlyArray<TargetableEntity>,
  ): ProjectileHitEvent[] {
    const safeDt = Math.max(0, Number.isFinite(dt) ? dt : 0);

    // 1. Frame data timer
    if (this.currentAttackWeapon) {
      const def = WEAPON_FRAME_DATA[this.currentAttackWeapon];
      this.attackFrameElapsed += safeDt / FIXED_DT;
      const totalFrames = def.startupFrames + def.activeFrames + def.recoveryFrames;
      if (this.attackFrameElapsed >= totalFrames) {
        this.currentAttackWeapon = null;
        this.attackFrameElapsed = 0;
      }
    }

    // 2. Disipación térmica Blaster Xenón
    if (this.heatCoolDelay > 0) {
      this.heatCoolDelay = Math.max(0, this.heatCoolDelay - safeDt);
    } else if (this.heatLevel > 0) {
      const coolRate = this.weaponTiers.blaster_xenon >= 2 ? 28.6 : 22;
      this.heatLevel = Math.max(0, this.heatLevel - coolRate * safeDt);
      if (this.overheated && this.heatLevel <= 25) {
        this.overheated = false;
      }
    }

    // 3. Sincronización y limpieza de proyectiles del Báculo Astral
    const hits: ProjectileHitEvent[] = [];
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const proj = this.projectiles[i];
      if (!physics.hasBody(proj.handle)) {
        this.projectiles.splice(i, 1);
        continue;
      }
      proj.age += safeDt;

      physics.getBodyPose(proj.handle, this.tempPos, this.tempQuat);
      physics.getLinearVelocity(proj.handle, this.tempVel);

      // Comprobar trayecto contra obstáculos usando castRay corto desde última posición
      const dx = this.tempPos.x - proj.lastPos.x;
      const dy = this.tempPos.y - proj.lastPos.y;
      const dz = this.tempPos.z - proj.lastPos.z;
      const stepDist = Math.hypot(dx, dy, dz);

      let shouldDestroy = proj.age >= proj.maxAge;
      if (!shouldDestroy && stepDist > 0.01) {
        const segDir = { x: dx / stepDist, y: dy / stepDist, z: dz / stepDist };
        const segLen = stepDist + proj.radius;

        const worldHit = physics.castRay(
          proj.lastPos,
          segDir,
          segLen,
          proj.handle.indexAndSeq,
          [Layer.NON_MOVING, Layer.MOVING, Layer.ENEMY, Layer.VEHICLE],
        );

        let targetHit: { entityId: number; distance: number; point: Vec3Like } | null = null;
        if (targets && targets.length > 0) {
          for (const t of targets) {
            if (t.hp !== undefined && t.hp <= 0) continue;
            const sphere = getTargetHitSphere(t);
            const isect = intersectRaySphere(
              proj.lastPos,
              segDir,
              segLen,
              sphere.center,
              sphere.radius + proj.radius,
            );
            if (isect && (!targetHit || isect.distance < targetHit.distance)) {
              targetHit = {
                entityId: t.entityId >>> 0,
                distance: isect.distance,
                point: isect.point,
              };
            }
          }
        }

        const useTargetHit =
          targetHit !== null && (!worldHit || targetHit.distance <= worldHit.distance);

        if (useTargetHit && targetHit) {
          hits.push({
            projectileId: proj.id,
            entityId: targetHit.entityId,
            position: { ...targetHit.point },
            damage: proj.damage,
            bounced: false,
          });
          shouldDestroy = true;
        } else if (worldHit && worldHit.entityId !== proj.entityId) {
          if (proj.bouncesLeft > 0 && worldHit.layer === Layer.NON_MOVING) {
            // Rebote rúnico: v' = v - 2(v·n)n
            const vDotN =
              this.tempVel.x * worldHit.normal.x +
              this.tempVel.y * worldHit.normal.y +
              this.tempVel.z * worldHit.normal.z;
            const rx = this.tempVel.x - 2 * vDotN * worldHit.normal.x;
            const ry = this.tempVel.y - 2 * vDotN * worldHit.normal.y;
            const rz = this.tempVel.z - 2 * vDotN * worldHit.normal.z;
            physics.setLinearVelocity(proj.handle, { x: rx, y: ry, z: rz });
            proj.bouncesLeft -= 1;
            proj.damage = Math.round(proj.damage * 1.2);
            hits.push({
              projectileId: proj.id,
              entityId: worldHit.entityId,
              position: { ...worldHit.position },
              damage: proj.damage,
              bounced: true,
            });
          } else {
            hits.push({
              projectileId: proj.id,
              entityId: worldHit.entityId,
              position: { ...worldHit.position },
              damage: proj.damage,
              bounced: false,
            });
            shouldDestroy = true;
          }
        }
      }

      if (shouldDestroy) {
        physics.removeAndDestroyBody(proj.handle);
        this.projectiles.splice(i, 1);
      } else {
        proj.lastPos.x = this.tempPos.x;
        proj.lastPos.y = this.tempPos.y;
        proj.lastPos.z = this.tempPos.z;
        proj.velocity.x = this.tempVel.x;
        proj.velocity.y = this.tempVel.y;
        proj.velocity.z = this.tempVel.z;
        proj.rotation.x = this.tempQuat.x;
        proj.rotation.y = this.tempQuat.y;
        proj.rotation.z = this.tempQuat.z;
        proj.rotation.w = this.tempQuat.w;
      }
    }

    return hits;
  }

  /**
   * Ejecuta un ataque con el arma indicada (o el arma activa).
   */
  attack(
    physics: PhysicsWorld,
    survival: SurvivalSystem,
    origin: Vec3Like,
    direction: Vec3Like,
    options?: {
      weaponId?: WeaponId;
      ignoreBodyIndexAndSeq?: number;
      isCrit?: boolean;
      targets?: ReadonlyArray<TargetableEntity>;
    },
  ): WeaponAttackResult {
    const weaponId = options?.weaponId ?? this.activeWeapon;
    const def = WEAPON_FRAME_DATA[weaponId];
    const dir = normalizeVec(direction);
    const tierMult = this.getTierMultiplier(weaponId);
    const corruptionMult = survival.getPowerDamageMultiplier();

    if (weaponId === 'espada_runica') {
      if (!survival.spendStamina(def.staminaCost)) {
        return {
          executed: false,
          weaponId,
          phase: 'insufficient_resource',
          damageDealt: 0,
          hitEntityIds: [],
          hitstopDuration: 0,
          isCrit: false,
          noiseRadius: 0,
          reason: 'Aguante insuficiente para blandir la Espada Rúnica.',
        };
      }

      this.currentAttackWeapon = weaponId;
      this.attackFrameElapsed = 0;

      const hitEntityIds: number[] = [];
      const arcCos = Math.cos(((def.arcDeg * 0.5) * Math.PI) / 180);
      const isCrit = Boolean(options?.isCrit);
      const damage = Math.round(def.baseDamage * tierMult * (isCrit ? 1.75 : 1.0));

      // Consulta espacial real Jolt overlapSphere para cuerpos en el rango cuerpo a cuerpo
      const overlapped = physics.overlapSphere(
        {
          x: origin.x + dir.x * (def.range * 0.5),
          y: origin.y + 0.8,
          z: origin.z + dir.z * (def.range * 0.5),
        },
        def.range,
        [Layer.ENEMY, Layer.MOVING, Layer.VEHICLE],
      );

      const candidateSet = new Set<number>(overlapped);

      // Comprobar también lista explícita de targets cercanos si los pasa el juego (e.g. CharacterVirtuals)
      const deadTargetIds = new Set<number>();
      if (options?.targets) {
        for (const t of options.targets) {
          const eid = t.entityId >>> 0;
          if (t.hp !== undefined && t.hp <= 0) {
            deadTargetIds.add(eid);
            continue;
          }
          const d = Math.hypot(t.position.x - origin.x, t.position.z - origin.z);
          if (d <= def.range) {
            candidateSet.add(eid);
          }
        }
      }

      for (const eid of candidateSet) {
        if (deadTargetIds.has(eid)) continue;
        const handle = physics.getBodyHandleByEntityId(eid);
        let tPos: Vec3Like | null = null;
        if (handle) {
          physics.getBodyPose(handle, this.tempPos);
          tPos = this.tempPos;
        } else if (options?.targets) {
          const found = options.targets.find((t) => (t.entityId >>> 0) === eid);
          if (found) tPos = found.position;
        }
        if (!tPos) continue;

        const dx = tPos.x - origin.x;
        const dz = tPos.z - origin.z;
        const distXZ = Math.hypot(dx, dz);
        if (distXZ > def.range + 0.5) continue;

        const dot = distXZ > 0.01 ? (dx / distXZ) * dir.x + (dz / distXZ) * dir.z : 1;
        if (dot < arcCos && distXZ > 1.2) continue;

        hitEntityIds.push(eid);
        if (handle && handle.motionType === 'dynamic') {
          physics.applyImpulse(handle, {
            x: dir.x * def.knockbackImpulse,
            y: 3.0,
            z: dir.z * def.knockbackImpulse,
          });
        }
      }

      const hitstopDuration =
        hitEntityIds.length > 0
          ? isCrit
            ? def.hitstopCritSec
            : def.hitstopNormalSec
          : 0;

      return {
        executed: true,
        weaponId,
        phase: 'active',
        damageDealt: hitEntityIds.length > 0 ? damage : 0,
        hitEntityIds,
        hitstopDuration,
        isCrit,
        noiseRadius: 12,
      };
    }

    if (weaponId === 'baculo_astral') {
      if (!survival.spendEnergy(def.energyCost)) {
        return {
          executed: false,
          weaponId,
          phase: 'insufficient_resource',
          damageDealt: 0,
          hitEntityIds: [],
          hitstopDuration: 0,
          isCrit: false,
          noiseRadius: 0,
          reason: 'Energía insuficiente para el Báculo Astral.',
        };
      }

      this.currentAttackWeapon = weaponId;
      this.attackFrameElapsed = 0;

      const spawnPos: Vec3Like = {
        x: origin.x + dir.x * 1.1,
        y: origin.y + dir.y * 1.1,
        z: origin.z + dir.z * 1.1,
      };
      const speed = this.weaponTiers.baculo_astral >= 2 ? 45.6 : 38.0;
      const radius = 0.25;
      const entityId = this.nextProjectileEntityId++;

      // Cuerpo dinámico real de Jolt en Layer.PROJECTILE con CCD (linearCast: true)
      const handle = physics.createSphere(radius, {
        entityId,
        position: spawnPos,
        layer: Layer.PROJECTILE,
        motionType: 'dynamic',
        mass: 0.6,
        gravityFactor: 0.0,
        linearDamping: 0.0,
        linearCast: true,
        allowSleeping: false,
      });

      const velocity: Vec3Like = {
        x: dir.x * speed,
        y: dir.y * speed,
        z: dir.z * speed,
      };
      physics.setLinearVelocity(handle, velocity);

      const proj: ActiveProjectile = {
        id: this.nextProjectileId++,
        entityId,
        handle,
        radius,
        damage: Math.round(def.baseDamage * tierMult * corruptionMult),
        bouncesLeft: this.weaponTiers.baculo_astral,
        age: 0,
        maxAge: 2.2,
        lastPos: { ...spawnPos },
        velocity: { ...velocity },
        rotation: { x: 0, y: 0, z: 0, w: 1 },
      };
      this.projectiles.push(proj);

      return {
        executed: true,
        weaponId,
        phase: 'active',
        damageDealt: 0,
        hitEntityIds: [],
        hitstopDuration: def.hitstopNormalSec,
        isCrit: false,
        noiseRadius: 16,
        projectile: {
          id: proj.id,
          entityId: proj.entityId,
          position: { ...proj.lastPos },
          rotation: { ...proj.rotation },
          velocity: { ...proj.velocity },
          radius: proj.radius,
          bouncesLeft: proj.bouncesLeft,
          age: proj.age,
        },
      };
    }

    // blaster_xenon (hitscan real con physics.castRay)
    if (this.overheated) {
      return {
        executed: false,
        weaponId,
        phase: 'overheated',
        damageDealt: 0,
        hitEntityIds: [],
        hitstopDuration: 0,
        isCrit: false,
        noiseRadius: 0,
        reason: 'Blaster Xenón sobrecalentado. Espera al enfriamiento.',
      };
    }

    this.currentAttackWeapon = weaponId;
    this.attackFrameElapsed = 0;

    this.heatLevel = Math.min(100, this.heatLevel + def.heatCost);
    this.heatCoolDelay = 0.45;
    if (this.heatLevel >= 100) {
      this.overheated = true;
    }

    const worldHit = physics.castRay(
      origin,
      dir,
      def.range,
      options?.ignoreBodyIndexAndSeq,
      [Layer.NON_MOVING, Layer.MOVING, Layer.ENEMY, Layer.VEHICLE],
    );

    let targetHit: { entityId: number; distance: number; point: Vec3Like } | null = null;
    if (options?.targets && options.targets.length > 0) {
      const maxSearch = worldHit ? worldHit.distance : def.range;
      for (const t of options.targets) {
        if (t.hp !== undefined && t.hp <= 0) continue;
        const sphere = getTargetHitSphere(t);
        const isect = intersectRaySphere(origin, dir, maxSearch, sphere.center, sphere.radius);
        if (isect && (!targetHit || isect.distance < targetHit.distance)) {
          targetHit = {
            entityId: t.entityId >>> 0,
            distance: isect.distance,
            point: isect.point,
          };
        }
      }
    }

    const useTargetHit =
      targetHit !== null && (!worldHit || targetHit.distance <= worldHit.distance);
    const hasHit = useTargetHit || Boolean(worldHit);

    const hitPos: Vec3Like | null = useTargetHit && targetHit
      ? targetHit.point
      : worldHit
        ? worldHit.position
        : null;
    const hitDist = useTargetHit && targetHit
      ? targetHit.distance
      : worldHit
        ? worldHit.distance
        : def.range;
    const hitEntityId: number | null = useTargetHit && targetHit
      ? targetHit.entityId
      : worldHit
        ? worldHit.entityId
        : null;

    const end: Vec3Like = hitPos
      ? { ...hitPos }
      : {
          x: origin.x + dir.x * def.range,
          y: origin.y + dir.y * def.range,
          z: origin.z + dir.z * def.range,
        };

    const damage = Math.round(def.baseDamage * tierMult * corruptionMult);
    const hitEntityIds: number[] = [];

    if (hitEntityId !== null) {
      hitEntityIds.push(hitEntityId);
      const handle = physics.getBodyHandleByEntityId(hitEntityId);
      if (handle && handle.motionType === 'dynamic') {
        physics.applyImpulse(handle, {
          x: dir.x * def.knockbackImpulse,
          y: dir.y * def.knockbackImpulse + 1.0,
          z: dir.z * def.knockbackImpulse,
        });
      }
    }

    const beam: BlasterBeamEvent = {
      origin: { ...origin },
      end,
      hit: hasHit,
      distance: hitDist,
      entityId: hitEntityId,
      damage: hasHit ? damage : 0,
      heatLevel: this.heatLevel,
      overheated: this.overheated,
    };

    return {
      executed: true,
      weaponId,
      phase: 'active',
      damageDealt: hasHit ? damage : 0,
      hitEntityIds,
      hitstopDuration: hasHit ? def.hitstopNormalSec : 0,
      isCrit: false,
      noiseRadius: 28,
      beam,
    };
  }

  /**
   * Poses actuales de proyectiles activos para sincronizar mallas Three.js.
   */
  getProjectilePoses(): ProjectilePose[] {
    return this.projectiles.map((p) => ({
      id: p.id,
      entityId: p.entityId,
      position: { ...p.lastPos },
      rotation: { ...p.rotation },
      velocity: { ...p.velocity },
      radius: p.radius,
      bouncesLeft: p.bouncesLeft,
      age: p.age,
    }));
  }

  /**
   * Reinicia calor, sobrecalentamiento, timers de frame data y proyectiles activos.
   */
  reset(physics?: PhysicsWorld): void {
    if (physics) {
      this.dispose(physics);
    }
    this.activeWeapon = 'espada_runica';
    this.weaponTiers = {
      espada_runica: 1,
      baculo_astral: 1,
      blaster_xenon: 1,
    };
    this.heatLevel = 0;
    this.overheated = false;
    this.heatCoolDelay = 0;
    this.currentAttackWeapon = null;
    this.attackFrameElapsed = 0;
  }

  /**
   * Limpia todos los cuerpos proyectil de Jolt (RAII, cero leaks).
   */
  dispose(physics: PhysicsWorld): void {
    for (let i = 0; i < this.projectiles.length; i++) {
      if (physics.hasBody(this.projectiles[i].handle)) {
        physics.removeAndDestroyBody(this.projectiles[i].handle);
      }
    }
    this.projectiles.length = 0;
  }
}
