/**
 * Dragón-Espectro Estelar (*Valdrik*) — guardián mítico de `santuario_mitos`.
 * - Aleteo asimétrico: `sin(phi - 0.35 * cos(phi))` (bajada de potencia rápida, subida lenta).
 * - Plegado de punta de ala en subida: `fold = max(0, sin(phi))`.
 * - Banking aerodinámico proporcional a velocidad angular y rapidez: `roll = clamp(-omegaY * v * k, -0.7, 0.7)`.
 * - Cola articulada de 6 segmentos resuelta dinámicamente con `solveFABRIK` + onda viajera senoidal.
 */
import * as THREE from 'three';
import { clamp, solveFABRIK, type AnimVec3 } from '../animation';
import type { Vec3Like } from '../physics';
import { getTerrainHeight } from '../world';
import type { EntityAIState, EntityTargetable } from './types';

export class StarDragon {
  public readonly group = new THREE.Group();
  public readonly entity: EntityTargetable;

  private readonly bodyRoot = new THREE.Group();
  private readonly leftInnerWing = new THREE.Group();
  private readonly leftOuterWing = new THREE.Group();
  private readonly rightInnerWing = new THREE.Group();
  private readonly rightOuterWing = new THREE.Group();
  private readonly neckPivot = new THREE.Group();
  private readonly jawPivot = new THREE.Group();
  private readonly tailSegments: THREE.Mesh[] = [];
  private readonly tailNodes: AnimVec3[] = [];
  private readonly tailLengths = [1.55, 1.45, 1.32, 1.18, 1.05, 0.9];
  private readonly tailTarget: AnimVec3 = { x: 0, y: 0, z: 0 };

  private readonly geoms: THREE.BufferGeometry[] = [];
  private readonly mats: THREE.Material[] = [];

  private orbitParam = 0.4;
  private flapPhase = 0;
  private prevYaw = 0;
  private hasPrevYaw = false;
  private currentRoll = 0;
  private hitFlashTimer = 0;
  private readonly bodyMat: THREE.MeshStandardMaterial;

  // Scratch para orientar segmentos de cola
  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3(0, 0, 1);

  constructor(entityId = 5000) {
    this.group.name = 'star_dragon_valdrik';
    const startX = -75;
    const startZ = -75;
    const startY = getTerrainHeight(startX, startZ) + 26;

    this.entity = {
      id: 'dragon_estelar_valdrik',
      entityId,
      kind: 'dragon_estelar',
      faction: 'centinelas_santuario',
      position: { x: startX, y: startY, z: startZ },
      velocity: { x: 0, y: 0, z: 0 },
      yaw: 0,
      hp: 650,
      maxHp: 650,
      aiState: 'soar' as EntityAIState,
      alive: true,
      alertLevel: 0.3,
      radius: 3.4,
      height: 3.8,
      applyDamage: (amount: number) => {
        if (!this.entity.alive) return;
        this.entity.hp = Math.max(0, this.entity.hp - amount);
        this.hitFlashTimer = 0.16;
        this.entity.alertLevel = 1;
        if (this.entity.hp <= 0) {
          this.entity.alive = false;
          this.entity.aiState = 'dead';
        }
      },
      applyKnockback: () => {
        // Dragón mítico pesado: ignora empujes menores
      },
    };

    // Paleta mitad física obsidiana/oro, mitad espectral turquesa
    this.bodyMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x262945,
        metalness: 0.55,
        roughness: 0.36,
      }),
    );
    const goldMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf4c95d,
        emissive: 0x6b4b08,
        emissiveIntensity: 0.4,
        metalness: 0.85,
        roughness: 0.25,
      }),
    );
    const spectralMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x4df6ff,
        emissive: 0x22d3ee,
        emissiveIntensity: 1.4,
        roughness: 0.2,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
      }),
    );

    this.group.add(this.bodyRoot);

    // Torso acorazado y núcleo astral
    const torso = new THREE.Mesh(this.trackGeom(new THREE.CapsuleGeometry(1.15, 3.6, 6, 10)), this.bodyMat);
    torso.rotation.x = Math.PI * 0.5;
    torso.castShadow = true;
    this.bodyRoot.add(torso);

    const chestCore = new THREE.Mesh(this.trackGeom(new THREE.OctahedronGeometry(0.85, 0)), spectralMat);
    chestCore.position.set(0, -0.35, -1.6);
    this.bodyRoot.add(chestCore);

    // Cresta dorsal luminosa
    const spineFinGeom = this.trackGeom(new THREE.ConeGeometry(0.28, 1.15, 4));
    for (let i = 0; i < 4; i++) {
      const fin = new THREE.Mesh(spineFinGeom, goldMat);
      fin.position.set(0, 1.25, -1.6 + i * 1.15);
      fin.rotation.x = -0.38;
      this.bodyRoot.add(fin);
    }

    // Cuello y cabeza cornuda
    this.neckPivot.position.set(0, 0.35, -2.5);
    const neckMesh = new THREE.Mesh(this.trackGeom(new THREE.CylinderGeometry(0.55, 0.78, 2.2, 8)), this.bodyMat);
    neckMesh.rotation.x = Math.PI * 0.42;
    neckMesh.position.set(0, 0.35, -1.0);
    const head = new THREE.Mesh(this.trackGeom(new THREE.BoxGeometry(1.18, 0.86, 1.85)), this.bodyMat);
    head.position.set(0, 0.72, -2.35);
    const hornGeom = this.trackGeom(new THREE.ConeGeometry(0.16, 1.35, 5));
    const hornL = new THREE.Mesh(hornGeom, goldMat);
    hornL.position.set(-0.48, 1.28, -1.85);
    hornL.rotation.x = 0.85;
    const hornR = new THREE.Mesh(hornGeom, goldMat);
    hornR.position.set(0.48, 1.28, -1.85);
    hornR.rotation.x = 0.85;
    const eyeGeom = this.trackGeom(new THREE.SphereGeometry(0.16, 8, 6));
    const eyeL = new THREE.Mesh(eyeGeom, spectralMat);
    eyeL.position.set(-0.45, 0.84, -3.05);
    const eyeR = new THREE.Mesh(eyeGeom, spectralMat);
    eyeR.position.set(0.45, 0.84, -3.05);

    this.jawPivot.position.set(0, 0.32, -2.55);
    const jaw = new THREE.Mesh(this.trackGeom(new THREE.BoxGeometry(0.84, 0.24, 1.2)), this.bodyMat);
    jaw.position.set(0, -0.05, -0.4);
    this.jawPivot.add(jaw);

    this.neckPivot.add(neckMesh, head, hornL, hornR, eyeL, eyeR, this.jawPivot);
    this.bodyRoot.add(this.neckPivot);

    // Alas articuladas (brazo interior + punta plegable + membrana espectral)
    this.leftInnerWing.position.set(-1.0, 0.55, -0.9);
    this.rightInnerWing.position.set(1.0, 0.55, -0.9);

    const innerSparGeom = this.trackGeom(new THREE.BoxGeometry(4.4, 0.24, 0.38));
    const innerMemGeom = this.trackGeom(new THREE.PlaneGeometry(4.6, 3.2));
    const outerSparGeom = this.trackGeom(new THREE.BoxGeometry(4.6, 0.18, 0.26));
    const outerMemGeom = this.trackGeom(new THREE.PlaneGeometry(4.8, 2.7));

    // Ala izquierda (física + astral)
    const lInnerSpar = new THREE.Mesh(innerSparGeom, goldMat);
    lInnerSpar.position.set(-2.2, 0, 0);
    const lInnerMem = new THREE.Mesh(innerMemGeom, spectralMat);
    lInnerMem.rotation.x = -Math.PI * 0.5;
    lInnerMem.position.set(-2.2, -0.05, 1.5);
    this.leftOuterWing.position.set(-4.35, 0, 0);
    const lOuterSpar = new THREE.Mesh(outerSparGeom, goldMat);
    lOuterSpar.position.set(-2.3, 0, 0);
    const lOuterMem = new THREE.Mesh(outerMemGeom, spectralMat);
    lOuterMem.rotation.x = -Math.PI * 0.5;
    lOuterMem.position.set(-2.3, -0.04, 1.2);
    this.leftOuterWing.add(lOuterSpar, lOuterMem);
    this.leftInnerWing.add(lInnerSpar, lInnerMem, this.leftOuterWing);

    // Ala derecha
    const rInnerSpar = new THREE.Mesh(innerSparGeom, goldMat);
    rInnerSpar.position.set(2.2, 0, 0);
    const rInnerMem = new THREE.Mesh(innerMemGeom, spectralMat);
    rInnerMem.rotation.x = -Math.PI * 0.5;
    rInnerMem.position.set(2.2, -0.05, 1.5);
    this.rightOuterWing.position.set(4.35, 0, 0);
    const rOuterSpar = new THREE.Mesh(outerSparGeom, goldMat);
    rOuterSpar.position.set(2.3, 0, 0);
    const rOuterMem = new THREE.Mesh(outerMemGeom, spectralMat);
    rOuterMem.rotation.x = -Math.PI * 0.5;
    rOuterMem.position.set(2.3, -0.04, 1.2);
    this.rightOuterWing.add(rOuterSpar, rOuterMem);
    this.rightInnerWing.add(rInnerSpar, rInnerMem, this.rightOuterWing);

    this.bodyRoot.add(this.leftInnerWing, this.rightInnerWing);

    // Cola articulada de 6 segmentos resuelta con FABRIK en espacio local del dragón
    for (let i = 0; i <= this.tailLengths.length; i++) {
      this.tailNodes.push({ x: 0, y: 0, z: 2.5 + i * 1.2 });
    }
    for (let i = 0; i < this.tailLengths.length; i++) {
      const r = 0.58 * (1 - i * 0.12);
      const segGeom = this.trackGeom(new THREE.CylinderGeometry(r * 0.72, r, this.tailLengths[i], 6));
      segGeom.rotateX(Math.PI * 0.5);
      const seg = new THREE.Mesh(segGeom, i === this.tailLengths.length - 1 ? spectralMat : this.bodyMat);
      this.bodyRoot.add(seg);
      this.tailSegments.push(seg);
    }

    this.group.position.set(startX, startY, startZ);
  }

  update(dt: number, time: number): void {
    const safeDt = clamp(dt, 0, 0.05);
    if (this.hitFlashTimer > 0) {
      this.hitFlashTimer = Math.max(0, this.hitFlashTimer - safeDt);
      this.bodyMat.color.setHex(this.hitFlashTimer > 0 ? 0xfffae0 : 0x262945);
    }

    if (!this.entity.alive) {
      const groundY = getTerrainHeight(this.entity.position.x, this.entity.position.z) + 1.4;
      this.entity.position.y += (groundY - this.entity.position.y) * Math.min(1, safeDt * 2.5);
      this.group.position.set(this.entity.position.x, this.entity.position.y, this.entity.position.z);
      this.bodyRoot.rotation.set(0.15, 0, 0.65);
      return;
    }

    // Órbita en ocho majestuosa sobre Santuario de los Mitos que barre cerca del claro central
    this.orbitParam += safeDt * 0.19;
    const centerX = -68;
    const centerZ = -68;
    const targetX = centerX + Math.sin(this.orbitParam) * 58;
    const targetZ = centerZ + Math.sin(this.orbitParam * 2) * 34;
    const baseH = Math.max(getTerrainHeight(targetX, targetZ), 12);
    const targetY = baseH + 18 + Math.sin(this.orbitParam * 1.5) * 6.5;

    const dx = targetX - this.entity.position.x;
    const dy = targetY - this.entity.position.y;
    const dz = targetZ - this.entity.position.z;

    if (safeDt > 1e-4) {
      this.entity.velocity.x = dx / safeDt;
      this.entity.velocity.y = dy / safeDt;
      this.entity.velocity.z = dz / safeDt;
    }

    this.entity.position.x = targetX;
    this.entity.position.y = targetY;
    this.entity.position.z = targetZ;

    const speed = Math.hypot(this.entity.velocity.x, this.entity.velocity.z);
    const yaw = Math.atan2(-dx, -dz);
    let omegaY = 0;
    if (this.hasPrevYaw) {
      omegaY = yaw - this.prevYaw;
      while (omegaY > Math.PI) omegaY -= Math.PI * 2;
      while (omegaY < -Math.PI) omegaY += Math.PI * 2;
    } else {
      this.hasPrevYaw = true;
    }
    this.prevYaw = yaw;
    this.entity.yaw = yaw;

    // Banking aerodinámico proporcional a omegaY y velocidad
    const targetRoll = clamp(-(omegaY / Math.max(safeDt, 0.016)) * speed * 0.032, -0.7, 0.7);
    this.currentRoll += (targetRoll - this.currentRoll) * Math.min(1, safeDt * 4.5);
    const pitch = clamp(dy * 0.45, -0.4, 0.4);

    this.group.position.set(targetX, targetY, targetZ);
    this.group.rotation.set(0, yaw, 0);
    this.bodyRoot.rotation.set(pitch, 0, this.currentRoll);

    // Aleteo asimétrico: baja rápido de potencia, sube lento; planea en descenso
    const gliding = this.entity.velocity.y < -1.8;
    this.flapPhase += safeDt * (gliding ? 1.0 : 4.2);
    const asym = Math.sin(this.flapPhase - 0.35 * Math.cos(this.flapPhase));
    const wingAngle = gliding ? 0.14 + Math.sin(time * 2.1) * 0.06 : asym * 0.62;
    const fold = gliding ? 0.12 : Math.max(0, Math.sin(this.flapPhase)) * 0.55;

    // Leve desfase entre ala física y ala espectral (lore de Valdrik)
    const spectralAngle = gliding
      ? wingAngle - 0.04
      : Math.sin(this.flapPhase - 0.22 - 0.35 * Math.cos(this.flapPhase - 0.22)) * 0.62;

    this.leftInnerWing.rotation.z = -wingAngle;
    this.leftOuterWing.rotation.z = fold;
    this.rightInnerWing.rotation.z = spectralAngle;
    this.rightOuterWing.rotation.z = -fold;

    // Cuello y mandíbula viva
    this.neckPivot.rotation.x = Math.sin(this.flapPhase) * 0.07 - pitch * 0.35;
    this.neckPivot.rotation.y = Math.sin(time * 1.1) * 0.12;
    this.jawPivot.rotation.x = 0.08 + Math.max(0, Math.sin(time * 1.7)) * 0.18;

    // Cola resuelta con FABRIK real hacia objetivo con onda viajera lateral
    this.tailNodes[0].x = 0;
    this.tailNodes[0].y = -0.1;
    this.tailNodes[0].z = 2.45;
    this.tailTarget.x = Math.sin(time * 3.1) * 2.4 + this.currentRoll * 2.6;
    this.tailTarget.y = -0.35 + Math.cos(time * 2.2) * 0.9;
    this.tailTarget.z = 2.45 + 6.9;

    solveFABRIK(this.tailNodes, this.tailLengths, this.tailTarget, 6, 0.02);

    for (let i = 0; i < this.tailSegments.length; i++) {
      const a = this.tailNodes[i];
      const b = this.tailNodes[i + 1];
      const seg = this.tailSegments[i];
      seg.position.set((a.x + b.x) * 0.5, (a.y + b.y) * 0.5, (a.z + b.z) * 0.5);
      this.tmpDir.set(b.x - a.x, b.y - a.y, b.z - a.z).normalize();
      seg.quaternion.setFromUnitVectors(this.tmpUp, this.tmpDir);
    }
  }

  getPosition(out?: Vec3Like): Vec3Like {
    const res = out ?? { x: 0, y: 0, z: 0 };
    res.x = this.entity.position.x;
    res.y = this.entity.position.y;
    res.z = this.entity.position.z;
    return res;
  }

  private trackGeom<T extends THREE.BufferGeometry>(g: T): T {
    this.geoms.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.mats.push(m);
    return m;
  }

  reset(): void {
    const startX = -75;
    const startZ = -75;
    const startY = getTerrainHeight(startX, startZ) + 26;
    this.entity.position.x = startX;
    this.entity.position.y = startY;
    this.entity.position.z = startZ;
    this.entity.velocity.x = 0;
    this.entity.velocity.y = 0;
    this.entity.velocity.z = 0;
    this.entity.yaw = 0;
    this.entity.hp = this.entity.maxHp;
    this.entity.alive = true;
    this.entity.aiState = 'soar';
    this.entity.alertLevel = 0.3;
    this.orbitParam = 0.4;
    this.flapPhase = 0;
    this.prevYaw = 0;
    this.hasPrevYaw = false;
    this.currentRoll = 0;
    this.hitFlashTimer = 0;
    this.bodyMat.color.setHex(0x262945);
    this.bodyRoot.rotation.set(0, 0, 0);
    this.group.position.set(startX, startY, startZ);
  }

  dispose(): void {
    for (let i = 0; i < this.geoms.length; i++) this.geoms[i].dispose();
    for (let i = 0; i < this.mats.length; i++) this.mats[i].dispose();
    this.geoms.length = 0;
    this.mats.length = 0;
  }
}
