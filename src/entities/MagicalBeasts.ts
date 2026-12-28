/**
 * Bestias mágicas del ecosistema UMBRAL NEXUS:
 * 1. Lobos Rúnicos (`lobo_runico`): 4 individuos en `bosque_feerico` y `santuario_mitos`
 *    con gait cuadrúpedo por fases (`walk` [0,0.5,0.25,0.75] / `trot` / `gallop`),
 *    ondulación de columna/cuello y cola agitada (según §6.2 de la guía de animación).
 * 2. Arácnidos Cristalinos (`aracnido_cristalino`): 4 individuos en `anomalia_monolitos`
 *    y `hueco_duendes` con gait tetrápodo alternado de 8 patas `(L1,R2,L3,R4)` / `(R1,L2,R3,L4)`
 *    y arcos parabólicos de zancada `y(u) = lerp(y0,y1,u) + 4*h*u*(1-u)`.
 */
import * as THREE from 'three';
import { AnimLODScheduler, clamp } from '../animation';
import type { Vec3Like } from '../physics';
import { getTerrainHeight, getTerrainNormal } from '../world';
import type { EntityAIState, EntityTargetable } from './types';

export interface BeastEntity extends EntityTargetable {
  readonly kind: 'lobo_runico' | 'aracnido_cristalino';
  readonly faction: 'fauna_umbral';
  homePos: Vec3Like;
  patrolAngle: number;
  patrolRadius: number;
  gaitPhase: number;
  hitFlashTimer: number;
  knockOffset: Vec3Like;
  knockVel: Vec3Like;
}

interface WolfRig {
  entity: BeastEntity;
  root: THREE.Group;
  bodyPivot: THREE.Group;
  headPivot: THREE.Group;
  tailPivot: THREE.Group;
  tailTipPivot: THREE.Group;
  legPivots: [THREE.Group, THREE.Group, THREE.Group, THREE.Group]; // FL, FR, BL, BR
  kneePivots: [THREE.Group, THREE.Group, THREE.Group, THREE.Group];
  flashMat: THREE.MeshStandardMaterial;
  baseColor: number;
}

interface ArachnidLegRig {
  side: -1 | 1;
  index: number; // 0..3
  groupIndex: 0 | 1; // 0=(L1,R2,L3,R4), 1=(R1,L2,R3,L4)
  coxaPivot: THREE.Group;
  femurPivot: THREE.Group;
  tibiaPivot: THREE.Group;
  restAngleY: number;
}

interface ArachnidRig {
  entity: BeastEntity;
  root: THREE.Group;
  bodyPivot: THREE.Group;
  abdomen: THREE.Mesh;
  legs: ArachnidLegRig[];
  flashMat: THREE.MeshStandardMaterial;
  baseColor: number;
}

// Fases cuadrúpedas oficiales de la guía de animación (§6.2)
const WALK_PHASES = [0.0, 0.5, 0.25, 0.75] as const;
const TROT_PHASES = [0.0, 0.5, 0.5, 0.0] as const;
const GALLOP_PHASES = [0.0, 0.1, 0.5, 0.6] as const;

export class MagicalBeasts {
  public readonly group = new THREE.Group();
  public readonly beasts: BeastEntity[] = [];

  private readonly wolves: WolfRig[] = [];
  private readonly arachnids: ArachnidRig[] = [];
  private readonly geoms: THREE.BufferGeometry[] = [];
  private readonly mats: THREE.Material[] = [];

  constructor(startEntityId = 4000) {
    this.group.name = 'magical_beasts_group';

    // Geometrías y materiales compartidos de Lobos Rúnicos
    const wolfFurMatBase = new THREE.Color(0x3a465c).getHex();
    const wolfRuneMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x62f5ff,
        emissive: 0x18c8e8,
        emissiveIntensity: 1.8,
        roughness: 0.25,
      }),
    );
    const wolfDarkMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x1d2533, roughness: 0.85, metalness: 0.1 }),
    );
    const wolfBodyGeom = this.trackGeom(new THREE.BoxGeometry(0.56, 0.52, 1.38));
    const wolfHeadGeom = this.trackGeom(new THREE.BoxGeometry(0.38, 0.34, 0.46));
    const wolfSnoutGeom = this.trackGeom(new THREE.BoxGeometry(0.2, 0.18, 0.36));
    const wolfEarGeom = this.trackGeom(new THREE.ConeGeometry(0.08, 0.22, 4));
    const wolfRuneGeom = this.trackGeom(new THREE.OctahedronGeometry(0.11, 0));
    const wolfLegUpperGeom = this.trackGeom(new THREE.BoxGeometry(0.14, 0.44, 0.16));
    const wolfLegLowerGeom = this.trackGeom(new THREE.BoxGeometry(0.11, 0.42, 0.12));
    const wolfTailGeom = this.trackGeom(new THREE.ConeGeometry(0.11, 0.55, 5));

    const wolfSpawns: Array<{ x: number; z: number; radius: number }> = [
      { x: -32, z: -18, radius: 14 },
      { x: 28, z: -26, radius: 13 },
      { x: -82, z: -78, radius: 14 },
      { x: -128, z: -86, radius: 12 },
    ];

    let nextId = startEntityId;

    for (let i = 0; i < wolfSpawns.length; i++) {
      const sp = wolfSpawns[i];
      const y = getTerrainHeight(sp.x, sp.z);
      const flashMat = this.trackMat(
        new THREE.MeshStandardMaterial({ color: wolfFurMatBase, roughness: 0.72, metalness: 0.1 }),
      );

      const entity = this.makeBeastEntity(
        `lobo_runico_${i}`,
        nextId++,
        'lobo_runico',
        sp.x,
        y,
        sp.z,
        sp.radius,
        95,
        0.78,
        1.15,
        i * 1.6,
      );
      this.beasts.push(entity);

      const root = new THREE.Group();
      const bodyPivot = new THREE.Group();
      bodyPivot.position.set(0, 0.88, 0);
      root.add(bodyPivot);

      const torso = this.shadowMesh(wolfBodyGeom, flashMat);
      bodyPivot.add(torso);

      // Crestas rúnicas dorsales bioluminiscentes
      for (let r = 0; r < 3; r++) {
        const crest = new THREE.Mesh(wolfRuneGeom, wolfRuneMat);
        crest.position.set(0, 0.32, -0.35 + r * 0.38);
        crest.scale.set(0.55, 1.3 - r * 0.18, 0.8);
        bodyPivot.add(crest);
      }

      const headPivot = new THREE.Group();
      headPivot.position.set(0, 0.22, -0.78);
      const head = this.shadowMesh(wolfHeadGeom, flashMat);
      const snout = this.shadowMesh(wolfSnoutGeom, wolfDarkMat);
      snout.position.set(0, -0.05, -0.34);
      const earL = this.shadowMesh(wolfEarGeom, flashMat);
      earL.position.set(-0.14, 0.24, 0.04);
      const earR = this.shadowMesh(wolfEarGeom, flashMat);
      earR.position.set(0.14, 0.24, 0.04);
      const eyeL = new THREE.Mesh(this.trackGeom(new THREE.BoxGeometry(0.08, 0.05, 0.05)), wolfRuneMat);
      eyeL.position.set(-0.12, 0.06, -0.22);
      const eyeR = new THREE.Mesh(eyeL.geometry, wolfRuneMat);
      eyeR.position.set(0.12, 0.06, -0.22);
      headPivot.add(head, snout, earL, earR, eyeL, eyeR);
      bodyPivot.add(headPivot);

      // Cola segmentada
      const tailPivot = new THREE.Group();
      tailPivot.position.set(0, 0.14, 0.68);
      const tailBase = this.shadowMesh(wolfTailGeom, flashMat);
      tailBase.rotation.x = Math.PI * 0.6;
      tailBase.position.set(0, -0.06, 0.24);
      const tailTipPivot = new THREE.Group();
      tailTipPivot.position.set(0, -0.1, 0.48);
      const tailTip = new THREE.Mesh(wolfRuneGeom, wolfRuneMat);
      tailTip.scale.set(0.7, 1.5, 0.7);
      tailTipPivot.add(tailTip);
      tailPivot.add(tailBase, tailTipPivot);
      bodyPivot.add(tailPivot);

      // 4 patas articuladas [FL, FR, BL, BR]
      const legOffsets: Array<[number, number, number]> = [
        [-0.24, -0.08, -0.48],
        [0.24, -0.08, -0.48],
        [-0.24, -0.08, 0.48],
        [0.24, -0.08, 0.48],
      ];
      const legPivots: THREE.Group[] = [];
      const kneePivots: THREE.Group[] = [];
      for (const [lx, ly, lz] of legOffsets) {
        const hip = new THREE.Group();
        hip.position.set(lx, ly, lz);
        const upper = this.shadowMesh(wolfLegUpperGeom, flashMat);
        upper.position.set(0, -0.2, 0);
        const knee = new THREE.Group();
        knee.position.set(0, -0.4, 0);
        const lower = this.shadowMesh(wolfLegLowerGeom, wolfDarkMat);
        lower.position.set(0, -0.2, 0);
        knee.add(lower);
        hip.add(upper, knee);
        bodyPivot.add(hip);
        legPivots.push(hip);
        kneePivots.push(knee);
      }

      root.position.set(sp.x, y, sp.z);
      this.group.add(root);
      this.wolves.push({
        entity,
        root,
        bodyPivot,
        headPivot,
        tailPivot,
        tailTipPivot,
        legPivots: legPivots as [THREE.Group, THREE.Group, THREE.Group, THREE.Group],
        kneePivots: kneePivots as [THREE.Group, THREE.Group, THREE.Group, THREE.Group],
        flashMat,
        baseColor: wolfFurMatBase,
      });
    }

    // --- Arácnidos Cristalinos (8 patas con tetrapod gait alternado) ---
    const arachBaseColor = 0x2f254f;
    const crystalMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xc26eff,
        emissive: 0x8f3dff,
        emissiveIntensity: 1.5,
        roughness: 0.18,
        metalness: 0.45,
        transparent: true,
        opacity: 0.88,
      }),
    );
    const arachLegMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x231b38, roughness: 0.55, metalness: 0.4 }),
    );
    const cephaloGeom = this.trackGeom(new THREE.OctahedronGeometry(0.62, 1));
    const abdomenGeom = this.trackGeom(new THREE.DodecahedronGeometry(0.76, 0));
    const femurGeom = this.trackGeom(new THREE.BoxGeometry(0.92, 0.11, 0.11));
    const tibiaGeom = this.trackGeom(new THREE.BoxGeometry(1.12, 0.085, 0.085));

    const arachSpawns: Array<{ x: number; z: number; radius: number }> = [
      { x: 96, z: 96, radius: 13 },
      { x: 126, z: 118, radius: 14 },
      { x: -86, z: 86, radius: 12 },
      { x: -124, z: 122, radius: 11 },
    ];

    for (let i = 0; i < arachSpawns.length; i++) {
      const sp = arachSpawns[i];
      const y = getTerrainHeight(sp.x, sp.z);
      const flashMat = this.trackMat(
        new THREE.MeshStandardMaterial({ color: arachBaseColor, roughness: 0.42, metalness: 0.55 }),
      );

      const entity = this.makeBeastEntity(
        `aracnido_cristalino_${i}`,
        nextId++,
        'aracnido_cristalino',
        sp.x,
        y,
        sp.z,
        sp.radius,
        125,
        1.15,
        1.25,
        i * 1.4,
      );
      this.beasts.push(entity);

      const root = new THREE.Group();
      const bodyPivot = new THREE.Group();
      bodyPivot.position.set(0, 0.92, 0);
      root.add(bodyPivot);

      const cephalo = this.shadowMesh(cephaloGeom, flashMat);
      cephalo.scale.set(1.0, 0.65, 1.15);
      cephalo.position.set(0, 0, -0.32);
      bodyPivot.add(cephalo);

      const abdomen = this.shadowMesh(abdomenGeom, crystalMat);
      abdomen.position.set(0, 0.16, 0.85);
      abdomen.scale.set(0.95, 0.78, 1.25);
      bodyPivot.add(abdomen);

      // Ojos múltiples brillantes
      const eyeGeom = this.trackGeom(new THREE.SphereGeometry(0.065, 6, 5));
      for (let e = -1; e <= 1; e++) {
        const eye = new THREE.Mesh(eyeGeom, crystalMat);
        eye.position.set(e * 0.18, 0.08, -0.88);
        bodyPivot.add(eye);
      }

      // 8 patas organizadas en 2 grupos tetrápodos alternados: (L0,R1,L2,R3) y (R0,L1,R2,L3)
      const legs: ArachnidLegRig[] = [];
      for (let side of [-1, 1] as const) {
        for (let idx = 0; idx < 4; idx++) {
          const coxaPivot = new THREE.Group();
          const zOff = -0.58 + idx * 0.34;
          const restAngleY = side * (-0.52 + idx * 0.36);
          coxaPivot.position.set(side * 0.52, -0.05, zOff);
          coxaPivot.rotation.y = restAngleY;

          const femurPivot = new THREE.Group();
          const femur = this.shadowMesh(femurGeom, flashMat);
          femur.position.set(side * 0.45, 0, 0);
          femurPivot.add(femur);

          const tibiaPivot = new THREE.Group();
          tibiaPivot.position.set(side * 0.9, 0, 0);
          const tibia = this.shadowMesh(tibiaGeom, arachLegMat);
          tibia.position.set(side * 0.55, 0, 0);
          tibiaPivot.add(tibia);

          femurPivot.add(tibiaPivot);
          coxaPivot.add(femurPivot);
          bodyPivot.add(coxaPivot);

          const groupIndex: 0 | 1 = ((side === -1 ? 0 : 1) + idx) % 2 === 0 ? 0 : 1;
          legs.push({ side, index: idx, groupIndex, coxaPivot, femurPivot, tibiaPivot, restAngleY });
        }
      }

      root.position.set(sp.x, y, sp.z);
      this.group.add(root);
      this.arachnids.push({
        entity,
        root,
        bodyPivot,
        abdomen,
        legs,
        flashMat,
        baseColor: arachBaseColor,
      });
    }
  }

  private makeBeastEntity(
    id: string,
    entityId: number,
    kind: 'lobo_runico' | 'aracnido_cristalino',
    x: number,
    y: number,
    z: number,
    patrolRadius: number,
    maxHp: number,
    radius: number,
    height: number,
    phase: number,
  ): BeastEntity {
    const entity: BeastEntity = {
      id,
      entityId,
      kind,
      faction: 'fauna_umbral',
      position: { x, y, z },
      homePos: { x, y, z },
      velocity: { x: 0, y: 0, z: 0 },
      yaw: phase,
      hp: maxHp,
      maxHp,
      aiState: 'patrol' as EntityAIState,
      alive: true,
      alertLevel: 0,
      radius,
      height,
      patrolAngle: phase,
      patrolRadius,
      gaitPhase: phase,
      hitFlashTimer: 0,
      knockOffset: { x: 0, y: 0, z: 0 },
      knockVel: { x: 0, y: 0, z: 0 },
      applyDamage: (amount: number, impulseDir?: Vec3Like) => {
        if (!entity.alive) return;
        entity.hp = Math.max(0, entity.hp - amount);
        entity.hitFlashTimer = 0.14;
        entity.alertLevel = 1;
        if (impulseDir) entity.applyKnockback(impulseDir, 4.0);
        if (entity.hp <= 0) {
          entity.alive = false;
          entity.aiState = 'dead';
        }
      },
      applyKnockback: (dir: Vec3Like, strength: number) => {
        const len = Math.hypot(dir.x, dir.y, dir.z) || 1;
        entity.knockVel.x += (dir.x / len) * strength;
        entity.knockVel.z += (dir.z / len) * strength;
      },
    };
    return entity;
  }

  update(
    dt: number,
    time: number,
    cameraPos: THREE.Vector3,
    lodScheduler: AnimLODScheduler,
    lodEnabled: boolean,
  ): void {
    const safeDt = clamp(dt, 0, 0.05);

    // --- Actualizar Lobos Rúnicos ---
    for (let i = 0; i < this.wolves.length; i++) {
      const rig = this.wolves[i];
      const e = rig.entity;
      this.stepBeastMotion(e, safeDt, 4.2, 0.34);

      rig.root.position.set(e.position.x + e.knockOffset.x, e.position.y, e.position.z + e.knockOffset.z);
      rig.root.rotation.set(0, e.yaw, 0);

      if (!e.alive) {
        rig.bodyPivot.rotation.set(0, 0, Math.PI * 0.48);
        rig.bodyPivot.position.y = 0.34;
        rig.flashMat.color.setHex(0x28262e);
        continue;
      }

      const camDist = Math.hypot(e.position.x - cameraPos.x, e.position.y - cameraPos.y, e.position.z - cameraPos.z);
      const decision = lodScheduler.evaluate(100 + i, camDist, true, lodEnabled);
      if (!decision.update && e.hitFlashTimer <= 0) continue;

      const effDt = safeDt * Math.max(1, decision.dtScale);
      const speed = Math.hypot(e.velocity.x, e.velocity.z);
      const phases = speed > 6.5 ? GALLOP_PHASES : speed > 3.2 ? TROT_PHASES : WALK_PHASES;
      e.gaitPhase += effDt * (speed > 6.5 ? 2.4 : speed > 3.2 ? 1.8 : 1.15);

      const n = getTerrainNormal(e.position.x, e.position.z);
      const slopePitch = clamp(n.z * 0.55, -0.35, 0.35);
      const spineWave = Math.sin(e.gaitPhase * Math.PI * 2) * (speed > 6.5 ? 0.14 : 0.045);

      rig.bodyPivot.position.y = 0.88 + Math.abs(Math.sin(e.gaitPhase * Math.PI * 2)) * (speed > 6.5 ? 0.16 : 0.06);
      rig.bodyPivot.rotation.set(slopePitch + spineWave, 0, Math.sin(e.gaitPhase * Math.PI * 2) * 0.03);

      // Cuello/cabeza y cola en contrafase
      rig.headPivot.rotation.set(-spineWave * 0.9, Math.sin(time * 1.4 + i) * 0.12, 0);
      rig.tailPivot.rotation.set(0.25 + spineWave * 1.1, Math.sin(time * 6.5 + i) * 0.38, 0);
      rig.tailTipPivot.rotation.y = Math.sin(time * 6.5 - 0.8 + i) * 0.42;

      for (let l = 0; l < 4; l++) {
        const p = (e.gaitPhase + phases[l]) % 1;
        const swing = Math.sin(p * Math.PI * 2) * (speed > 6.5 ? 0.78 : 0.52);
        const lift = Math.max(0, Math.cos(p * Math.PI * 2)) * 0.65;
        rig.legPivots[l].rotation.x = swing;
        rig.kneePivots[l].rotation.x = -lift;
      }

      rig.flashMat.color.setHex(e.hitFlashTimer > 0 ? 0xfff1a8 : rig.baseColor);
    }

    // --- Actualizar Arácnidos Cristalinos ---
    for (let i = 0; i < this.arachnids.length; i++) {
      const rig = this.arachnids[i];
      const e = rig.entity;
      this.stepBeastMotion(e, safeDt, 2.6, 0.25);

      rig.root.position.set(e.position.x + e.knockOffset.x, e.position.y, e.position.z + e.knockOffset.z);
      rig.root.rotation.set(0, e.yaw, 0);

      if (!e.alive) {
        rig.bodyPivot.position.y = 0.32;
        rig.bodyPivot.rotation.z = Math.PI * 0.92;
        rig.flashMat.color.setHex(0x1f1929);
        continue;
      }

      const camDist = Math.hypot(e.position.x - cameraPos.x, e.position.y - cameraPos.y, e.position.z - cameraPos.z);
      const decision = lodScheduler.evaluate(140 + i, camDist, true, lodEnabled);
      if (!decision.update && e.hitFlashTimer <= 0) continue;

      const effDt = safeDt * Math.max(1, decision.dtScale);
      const speed = Math.hypot(e.velocity.x, e.velocity.z);
      e.gaitPhase += effDt * (speed > 0.2 ? 2.4 : 0.6);

      const n = getTerrainNormal(e.position.x, e.position.z);
      rig.bodyPivot.position.y = 0.92 + Math.sin(e.gaitPhase * Math.PI * 2) * 0.08;
      rig.bodyPivot.rotation.set(clamp(n.z * 0.55, -0.45, 0.45), 0, clamp(-n.x * 0.55, -0.45, 0.45));
      rig.abdomen.rotation.x = Math.sin(time * 2.2 + i) * 0.09;

      // Gait tetrápodo alternado con arco parabólico y(u) = 4*h*u*(1-u)
      for (let l = 0; l < rig.legs.length; l++) {
        const leg = rig.legs[l];
        const phaseOffset = leg.groupIndex === 0 ? 0.0 : 0.5;
        const cycle = (e.gaitPhase + phaseOffset) % 1;
        const isSwing = cycle < 0.5;
        const u = isSwing ? cycle * 2 : (cycle - 0.5) * 2;
        const arc = isSwing ? 4 * 0.42 * u * (1 - u) : 0; // arco parabólico exacto
        const sweep = (isSwing ? u - 0.5 : 0.5 - u) * (speed > 0.2 ? 0.42 : 0.05);

        leg.coxaPivot.rotation.y = leg.restAngleY + leg.side * sweep;
        leg.femurPivot.rotation.z = leg.side * (0.48 + arc * 0.95);
        leg.tibiaPivot.rotation.z = -leg.side * (1.28 - arc * 0.35);
      }

      rig.flashMat.color.setHex(e.hitFlashTimer > 0 ? 0xffe4ff : rig.baseColor);
    }
  }

  private stepBeastMotion(e: BeastEntity, dt: number, patrolSpeed: number, angRate: number): void {
    const kd = Math.exp(-8 * dt);
    e.knockOffset.x += e.knockVel.x * dt;
    e.knockOffset.z += e.knockVel.z * dt;
    e.knockVel.x *= kd;
    e.knockVel.z *= kd;
    e.knockOffset.x *= Math.exp(-4.5 * dt);
    e.knockOffset.z *= Math.exp(-4.5 * dt);

    if (e.hitFlashTimer > 0) e.hitFlashTimer = Math.max(0, e.hitFlashTimer - dt);

    if (e.alive && e.aiState === 'patrol') {
      e.patrolAngle += dt * angRate;
      const tx = e.homePos.x + Math.cos(e.patrolAngle) * e.patrolRadius;
      const tz = e.homePos.z + Math.sin(e.patrolAngle * 1.15) * e.patrolRadius;
      const dx = tx - e.position.x;
      const dz = tz - e.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.1) {
        e.velocity.x = (dx / dist) * patrolSpeed;
        e.velocity.z = (dz / dist) * patrolSpeed;
        e.position.x += e.velocity.x * dt;
        e.position.z += e.velocity.z * dt;
        e.yaw = Math.atan2(-e.velocity.x, -e.velocity.z);
      }
      e.position.y = getTerrainHeight(e.position.x, e.position.z);
    } else if (!e.alive) {
      e.velocity.x = 0;
      e.velocity.z = 0;
    }
  }

  private shadowMesh(geom: THREE.BufferGeometry, mat: THREE.Material): THREE.Mesh {
    const m = new THREE.Mesh(geom, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  }

  private trackGeom<T extends THREE.BufferGeometry>(g: T): T {
    this.geoms.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.mats.push(m);
    return m;
  }

  /**
   * Aplica steering horizontal dictado por la IA (caza/carga/huida) manteniendo altura sobre el terreno.
   */
  steerBeast(entity: EntityTargetable, desiredVel: Vec3Like, dt: number): void {
    if (!entity.alive || !Number.isFinite(dt) || dt <= 0) return;
    if (!Number.isFinite(desiredVel.x) || !Number.isFinite(desiredVel.z)) return;
    const speed = Math.hypot(desiredVel.x, desiredVel.z);
    if (speed <= 0.15) return;

    const clampedX = clamp(entity.position.x + desiredVel.x * dt, -250, 250);
    const clampedZ = clamp(entity.position.z + desiredVel.z * dt, -250, 250);
    entity.position.x = clampedX;
    entity.position.z = clampedZ;
    entity.position.y = getTerrainHeight(clampedX, clampedZ);
    entity.velocity.x = desiredVel.x;
    entity.velocity.z = desiredVel.z;
    entity.yaw = Math.atan2(-desiredVel.x, -desiredVel.z);
  }

  reset(): void {
    for (const rig of this.wolves) {
      const e = rig.entity;
      e.hp = e.maxHp;
      e.alive = true;
      e.aiState = 'patrol';
      e.alertLevel = 0;
      e.isStunned = false;
      e.position.x = e.homePos.x;
      e.position.y = e.homePos.y;
      e.position.z = e.homePos.z;
      e.velocity.x = 0;
      e.velocity.y = 0;
      e.velocity.z = 0;
      e.hitFlashTimer = 0;
      e.knockOffset.x = 0;
      e.knockOffset.y = 0;
      e.knockOffset.z = 0;
      e.knockVel.x = 0;
      e.knockVel.y = 0;
      e.knockVel.z = 0;
      rig.root.position.set(e.position.x, e.position.y, e.position.z);
      rig.bodyPivot.rotation.set(0, 0, 0);
      rig.bodyPivot.position.y = 0.88;
      rig.flashMat.color.setHex(rig.baseColor);
    }
    for (const rig of this.arachnids) {
      const e = rig.entity;
      e.hp = e.maxHp;
      e.alive = true;
      e.aiState = 'patrol';
      e.alertLevel = 0;
      e.isStunned = false;
      e.position.x = e.homePos.x;
      e.position.y = e.homePos.y;
      e.position.z = e.homePos.z;
      e.velocity.x = 0;
      e.velocity.y = 0;
      e.velocity.z = 0;
      e.hitFlashTimer = 0;
      e.knockOffset.x = 0;
      e.knockOffset.y = 0;
      e.knockOffset.z = 0;
      e.knockVel.x = 0;
      e.knockVel.y = 0;
      e.knockVel.z = 0;
      rig.root.position.set(e.position.x, e.position.y, e.position.z);
      rig.bodyPivot.rotation.set(0, 0, 0);
      rig.bodyPivot.position.y = 0.92;
      rig.flashMat.color.setHex(rig.baseColor);
    }
  }

  dispose(): void {
    for (let i = 0; i < this.geoms.length; i++) this.geoms[i].dispose();
    for (let i = 0; i < this.mats.length; i++) this.mats[i].dispose();
    this.geoms.length = 0;
    this.mats.length = 0;
  }
}
