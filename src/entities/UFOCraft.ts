/**
 * Flota de OVNIs Alienígenas Xenón (`crater_ovni`, patrulla central-NE y `anomalia_monolitos`):
 * - Controlador PID real de sustentación (`PIDController` con anti-windup) usando `physics.castRay`
 *   para medir la altura real sobre el terreno cuando `ufoPID = true` (cae a bobbing ingenuo si OFF
 *   para comparación visual en el Laboratorio 3D).
 * - Banking dinámico acoplado a la aceleración horizontal (`pitch` y `roll`).
 * - Anillo inferior giratorio con luces pulsantes.
 * - Rayo tractor translúcido aditivo que levanta y arremolina cuerpos dinámicos Jolt REALES
 *   dentro del cono mediante `physics.applyForce()`.
 * - `empStun(duration)`: interrumpe temporalmente el PID (efecto de *Pulso Rúnico*).
 */
import * as THREE from 'three';
import { clamp } from '../animation';
import { Layer, type PhysicsWorld, type Vec3Like } from '../physics';
import { getTerrainHeight } from '../world';
import { PIDController } from './PIDHover';
import type { DynamicPropRefLike, EntityAIState, EntityTargetable } from './types';

export interface UFOUnit {
  entity: EntityTargetable;
  root: THREE.Group;
  tiltPivot: THREE.Group;
  ringGroup: THREE.Group;
  beamMesh: THREE.Mesh;
  beamMat: THREE.MeshBasicMaterial;
  hullMat: THREE.MeshStandardMaterial;
  lightMat: THREE.MeshStandardMaterial;
  pid: PIDController;
  orbitCenterX: number;
  orbitCenterZ: number;
  orbitRadiusX: number;
  orbitRadiusZ: number;
  orbitSpeed: number;
  orbitPhase: number;
  initialPhase: number;
  initialBeamActive: boolean;
  targetHoverHeight: number;
  prevVx: number;
  prevVz: number;
  empTimer: number;
  hitFlashTimer: number;
  beamActive: boolean;
  beamRadius: number;
}

export class UFOFleet {
  public readonly group = new THREE.Group();
  public readonly units: UFOUnit[] = [];
  public readonly entities: EntityTargetable[] = [];

  private readonly physics: PhysicsWorld;
  private dynamicProps: DynamicPropRefLike[] = [];
  private readonly geoms: THREE.BufferGeometry[] = [];
  private readonly mats: THREE.Material[] = [];

  // Vectores scratch cero-GC
  private readonly rayOrigin: Vec3Like = { x: 0, y: 0, z: 0 };
  private readonly rayDown: Vec3Like = { x: 0, y: -1, z: 0 };
  private readonly rayLayers = [Layer.NON_MOVING];
  private readonly propPos: Vec3Like = { x: 0, y: 0, z: 0 };
  private readonly propVel: Vec3Like = { x: 0, y: 0, z: 0 };
  private readonly tractorForce: Vec3Like = { x: 0, y: 0, z: 0 };

  constructor(physics: PhysicsWorld, startEntityId = 6000) {
    this.physics = physics;
    this.group.name = 'ufo_xenon_fleet';

    const configs = [
      {
        id: 'ovni_cosechador_crater',
        cx: 110,
        cz: -110,
        rx: 20,
        rz: 18,
        speed: 0.28,
        phase: 0,
        hoverH: 13.5,
        beamActive: true,
        beamRadius: 7.5,
      },
      {
        id: 'ovni_patrulla_central',
        cx: 38,
        cz: -42,
        rx: 34,
        rz: 26,
        speed: 0.22,
        phase: 1.9,
        hoverH: 15.0,
        beamActive: true,
        beamRadius: 6.2,
      },
      {
        id: 'ovni_vigia_monolitos',
        cx: 96,
        cz: 92,
        rx: 24,
        rz: 22,
        speed: 0.26,
        phase: 3.7,
        hoverH: 17.5,
        beamActive: false,
        beamRadius: 5.5,
      },
    ];

    const saucerGeom = this.trackGeom(new THREE.CylinderGeometry(2.1, 4.4, 0.95, 20));
    const underGeom = this.trackGeom(new THREE.CylinderGeometry(4.3, 1.8, 0.72, 20));
    const domeGeom = this.trackGeom(new THREE.SphereGeometry(1.75, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.5));
    const lightPodGeom = this.trackGeom(new THREE.SphereGeometry(0.28, 8, 6));
    const beamGeom = this.trackGeom(new THREE.ConeGeometry(4.8, 15.0, 18, 1, true));
    beamGeom.translate(0, -7.5, 0);

    const glassMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x3ae8ff,
        emissive: 0x0ea5e9,
        emissiveIntensity: 0.9,
        roughness: 0.12,
        metalness: 0.35,
        transparent: true,
        opacity: 0.78,
      }),
    );

    for (let i = 0; i < configs.length; i++) {
      const cfg = configs[i];
      const startX = cfg.cx + Math.cos(cfg.phase) * cfg.rx;
      const startZ = cfg.cz + Math.sin(cfg.phase) * cfg.rz;
      const startY = getTerrainHeight(startX, startZ) + cfg.hoverH;

      const hullMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0x6b7c93,
          metalness: 0.82,
          roughness: 0.28,
        }),
      );
      const lightMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0x4ef6ff,
          emissive: 0x22d3ee,
          emissiveIntensity: 2.2,
          roughness: 0.2,
        }),
      );
      const beamMat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0x35e6ff,
          transparent: true,
          opacity: cfg.beamActive ? 0.22 : 0.0,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );

      const unit: UFOUnit = {
        entity: null as unknown as EntityTargetable,
        root: new THREE.Group(),
        tiltPivot: new THREE.Group(),
        ringGroup: new THREE.Group(),
        beamMesh: new THREE.Mesh(beamGeom, beamMat),
        beamMat,
        hullMat,
        lightMat,
        pid: new PIDController({ kp: 14.0, ki: 2.2, kd: 6.2, integralLimit: 8, outputLimit: 38 }),
        orbitCenterX: cfg.cx,
        orbitCenterZ: cfg.cz,
        orbitRadiusX: cfg.rx,
        orbitRadiusZ: cfg.rz,
        orbitSpeed: cfg.speed,
        orbitPhase: cfg.phase,
        initialPhase: cfg.phase,
        initialBeamActive: cfg.beamActive,
        targetHoverHeight: cfg.hoverH,
        prevVx: 0,
        prevVz: 0,
        empTimer: 0,
        hitFlashTimer: 0,
        beamActive: cfg.beamActive,
        beamRadius: cfg.beamRadius,
      };

      const entity: EntityTargetable = {
        id: cfg.id,
        entityId: startEntityId + i,
        kind: 'ovni_cosechador',
        faction: 'cohorte_xenon',
        position: { x: startX, y: startY, z: startZ },
        velocity: { x: 0, y: 0, z: 0 },
        yaw: 0,
        hp: 260,
        maxHp: 260,
        aiState: (cfg.beamActive ? 'abduct' : 'patrol') as EntityAIState,
        alive: true,
        alertLevel: 0.4,
        isStunned: false,
        radius: 4.4,
        height: 2.4,
        applyDamage: (amount: number) => {
          if (!entity.alive) return;
          entity.hp = Math.max(0, entity.hp - amount);
          unit.hitFlashTimer = 0.16;
          entity.alertLevel = 1;
          if (entity.hp <= 0) {
            entity.alive = false;
            entity.aiState = 'dead';
            unit.beamActive = false;
            unit.beamMesh.visible = false;
          }
        },
        applyKnockback: () => {
          // Empuje menor perturbando sustentación
          entity.velocity.y += 2.2;
        },
        empStun: (duration: number) => {
          unit.empTimer = Math.max(unit.empTimer, duration);
          entity.isStunned = true;
          entity.aiState = 'stunned';
          unit.pid.reset();
        },
      };
      unit.entity = entity;
      this.entities.push(entity);

      const upper = new THREE.Mesh(saucerGeom, hullMat);
      upper.position.y = 0.4;
      upper.castShadow = true;
      const lower = new THREE.Mesh(underGeom, hullMat);
      lower.position.y = -0.35;
      const dome = new THREE.Mesh(domeGeom, glassMat);
      dome.position.y = 0.8;

      // Anillo giratorio con 8 luces alienígenas pulsantes
      for (let l = 0; l < 8; l++) {
        const ang = (l / 8) * Math.PI * 2;
        const pod = new THREE.Mesh(lightPodGeom, lightMat);
        pod.position.set(Math.cos(ang) * 3.85, -0.05, Math.sin(ang) * 3.85);
        unit.ringGroup.add(pod);
      }

      unit.beamMesh.visible = cfg.beamActive;
      unit.beamMesh.position.y = -0.6;

      unit.tiltPivot.add(upper, lower, dome, unit.ringGroup);
      unit.root.add(unit.tiltPivot, unit.beamMesh);
      unit.root.position.set(startX, startY, startZ);

      this.group.add(unit.root);
      this.units.push(unit);
    }
  }

  /** Registra cuerpos dinámicos reales de Jolt para que el rayo tractor los levante con `applyForce`. */
  setDynamicProps(props: DynamicPropRefLike[]): void {
    this.dynamicProps = props;
  }

  update(dt: number, time: number, pidEnabled: boolean): void {
    const safeDt = clamp(dt, 0, 0.05);

    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      const e = u.entity;

      if (u.hitFlashTimer > 0) {
        u.hitFlashTimer = Math.max(0, u.hitFlashTimer - safeDt);
      }

      if (!e.alive) {
        const groundY = getTerrainHeight(e.position.x, e.position.z) + 0.9;
        e.position.y += (groundY - e.position.y) * Math.min(1, safeDt * 3.2);
        u.root.position.set(e.position.x, e.position.y, e.position.z);
        u.tiltPivot.rotation.set(0.28, 0, 0.42);
        u.hullMat.color.setHex(0x2a2f3a);
        u.lightMat.emissiveIntensity = 0.1;
        continue;
      }

      // Actualizar estado de EMP stun (Pulso Rúnico)
      if (u.empTimer > 0) {
        u.empTimer = Math.max(0, u.empTimer - safeDt);
        e.isStunned = u.empTimer > 0;
        if (!e.isStunned) {
          e.aiState = u.beamActive ? 'abduct' : 'patrol';
        }
      }

      // Trayectoria orbital horizontal
      if (!e.isStunned) {
        u.orbitPhase += safeDt * u.orbitSpeed;
      }
      const targetX = u.orbitCenterX + Math.cos(u.orbitPhase) * u.orbitRadiusX;
      const targetZ = u.orbitCenterZ + Math.sin(u.orbitPhase) * u.orbitRadiusZ;

      const desiredVx = (targetX - e.position.x) * 2.2;
      const desiredVz = (targetZ - e.position.z) * 2.2;
      const vx = e.velocity.x + (desiredVx - e.velocity.x) * Math.min(1, safeDt * 3.0);
      const vz = e.velocity.z + (desiredVz - e.velocity.z) * Math.min(1, safeDt * 3.0);

      // Aceleración horizontal para banking dinámico
      const ax = safeDt > 1e-4 ? (vx - u.prevVx) / safeDt : 0;
      const az = safeDt > 1e-4 ? (vz - u.prevVz) / safeDt : 0;
      u.prevVx = vx;
      u.prevVz = vz;

      e.position.x += vx * safeDt;
      e.position.z += vz * safeDt;
      e.velocity.x = vx;
      e.velocity.z = vz;

      // Medir altura real sobre el terreno con raycast Jolt
      this.rayOrigin.x = e.position.x;
      this.rayOrigin.y = e.position.y + 0.5;
      this.rayOrigin.z = e.position.z;
      const hit = this.physics.castRay(this.rayOrigin, this.rayDown, 80, undefined, this.rayLayers);
      const terrainY = hit ? hit.position.y : getTerrainHeight(e.position.x, e.position.z);
      const measuredHeight = e.position.y - terrainY;

      // Sustentación vertical: PID real vs bobbing ingenuo (para comparación en Anim Lab)
      if (e.isStunned) {
        // Perturbación fuerte durante Pulso Rúnico
        e.velocity.y += (-9.81 * 0.55 + Math.sin(time * 18 + i) * 6.0) * safeDt;
        e.position.y = Math.max(terrainY + 3.2, e.position.y + e.velocity.y * safeDt);
      } else if (pidEnabled) {
        const accelY = u.pid.step(u.targetHoverHeight, measuredHeight, safeDt);
        e.velocity.y += accelY * safeDt;
        e.velocity.y *= Math.exp(-2.8 * safeDt);
        e.position.y = Math.max(terrainY + 3.0, e.position.y + e.velocity.y * safeDt);
      } else {
        // Fallback bobbing ingenuo (sin PID ni amortiguamiento sobre relieve)
        const naiveY = terrainY + u.targetHoverHeight + Math.sin(time * 2.4 + i) * 2.6;
        e.velocity.y = (naiveY - e.position.y) * 3.0;
        e.position.y += e.velocity.y * safeDt;
      }

      // Actualizar visual + banking
      const bankPitch = clamp(az * 0.045, -0.4, 0.4) + (e.isStunned ? Math.sin(time * 14) * 0.25 : 0);
      const bankRoll = clamp(-ax * 0.045, -0.4, 0.4) + (e.isStunned ? Math.cos(time * 16) * 0.25 : 0);

      u.root.position.set(e.position.x, e.position.y, e.position.z);
      u.tiltPivot.rotation.set(bankPitch, 0, bankRoll);
      u.ringGroup.rotation.y += safeDt * (e.isStunned ? 0.5 : 2.6);

      // Flash de daño / EMP
      u.hullMat.color.setHex(u.hitFlashTimer > 0 ? 0xffefc2 : 0x6b7c93);
      const pulse = 1.6 + Math.sin(time * 6.0 + i) * 0.7;
      u.lightMat.emissive.setHex(e.isStunned ? 0xff4d4d : 0x22d3ee);
      u.lightMat.emissiveIntensity = e.isStunned ? (Math.sin(time * 30) > 0 ? 2.6 : 0.3) : pulse;

      // Visual del cono de rayo tractor (las fuerzas Jolt reales se aplican a 60 Hz en stepTractorBeams)
      const beamOn = u.beamActive && !e.isStunned;
      u.beamMesh.visible = beamOn;
      if (beamOn) {
        const beamH = Math.max(4, measuredHeight);
        u.beamMesh.scale.set(1 + Math.sin(time * 4 + i) * 0.06, beamH / 15.0, 1 + Math.cos(time * 4 + i) * 0.06);
        u.beamMat.opacity = 0.16 + Math.sin(time * 5.2 + i) * 0.06;
      }
    }
  }

  /**
   * Aplica fuerzas físicas reales (en Newtons) en el paso fijo de Jolt para levantar
   * y arremolinar cuerpos dinámicos reales (`10–18 kg`) dentro del cono tractor.
   */
  stepTractorBeams(): void {
    if (this.dynamicProps.length === 0) return;

    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      const e = u.entity;
      if (!e.alive || !u.beamActive || e.isStunned) continue;

      const rSq = u.beamRadius * u.beamRadius;
      const targetY = e.position.y - 4.5;

      for (let p = 0; p < this.dynamicProps.length; p++) {
        const prop = this.dynamicProps[p];
        if (!this.physics.hasBody(prop.body)) continue;
        this.physics.getBodyPose(prop.body, this.propPos);
        const dx = e.position.x - this.propPos.x;
        const dz = e.position.z - this.propPos.z;
        const dSq = dx * dx + dz * dz;
        if (dSq > rSq) continue;
        if (this.propPos.y > e.position.y - 1.2 || this.propPos.y < e.position.y - 30.0) continue;

        this.physics.getLinearVelocity(prop.body, this.propVel);
        const pull = 1 - Math.sqrt(dSq) / u.beamRadius;
        // Masa típica de crates/cores en OpenWorld: 10–18 kg (~100–177 N de peso)
        const refMass = prop.kind === 'crate' ? 18 : prop.kind === 'plasma_core' ? 12 : 10;
        const hoverForceY = refMass * 9.81 * (1.28 + 0.35 * pull);
        const heightErr = targetY - this.propPos.y;
        const liftY = hoverForceY + heightErr * (refMass * 2.2) - this.propVel.y * (refMass * 2.6);

        const swirlX = -dz * refMass * 1.4;
        const swirlZ = dx * refMass * 1.4;

        this.tractorForce.x = (dx * refMass * 3.8 + swirlX - this.propVel.x * refMass * 0.9) * (0.35 + 0.65 * pull);
        this.tractorForce.y = clamp(liftY, -80, refMass * 26);
        this.tractorForce.z = (dz * refMass * 3.8 + swirlZ - this.propVel.z * refMass * 0.9) * (0.35 + 0.65 * pull);

        this.physics.applyForce(prop.body, this.tractorForce);
      }
    }
  }

  reset(): void {
    for (const u of this.units) {
      const e = u.entity;
      u.orbitPhase = u.initialPhase;
      const sx = u.orbitCenterX + Math.cos(u.orbitPhase) * u.orbitRadiusX;
      const sz = u.orbitCenterZ + Math.sin(u.orbitPhase) * u.orbitRadiusZ;
      const sy = getTerrainHeight(sx, sz) + u.targetHoverHeight;
      e.position.x = sx;
      e.position.y = sy;
      e.position.z = sz;
      e.velocity.x = 0;
      e.velocity.y = 0;
      e.velocity.z = 0;
      e.yaw = 0;
      e.hp = e.maxHp;
      e.alive = true;
      e.alertLevel = 0.4;
      e.isStunned = false;
      e.aiState = (u.initialBeamActive ? 'abduct' : 'patrol') as EntityAIState;
      u.prevVx = 0;
      u.prevVz = 0;
      u.empTimer = 0;
      u.hitFlashTimer = 0;
      u.beamActive = u.initialBeamActive;
      u.beamMesh.visible = u.initialBeamActive;
      u.beamMat.opacity = u.initialBeamActive ? 0.22 : 0.0;
      u.pid.reset();
      u.hullMat.color.setHex(0x6b7c93);
      u.lightMat.emissive.setHex(0x22d3ee);
      u.lightMat.emissiveIntensity = 2.2;
      u.tiltPivot.rotation.set(0, 0, 0);
      u.root.position.set(sx, sy, sz);
    }
  }

  private trackGeom<T extends THREE.BufferGeometry>(g: T): T {
    this.geoms.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.mats.push(m);
    return m;
  }

  dispose(): void {
    for (let i = 0; i < this.geoms.length; i++) this.geoms[i].dispose();
    for (let i = 0; i < this.mats.length; i++) this.mats[i].dispose();
    this.geoms.length = 0;
    this.mats.length = 0;
  }
}
