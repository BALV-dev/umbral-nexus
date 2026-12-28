/**
 * Rig procedimental articulado 3D para el protagonista ("El Portador del Umbral").
 * - Silueta estilizada blindada con visor astral brillante, hombreras, núcleo rúnico y armas intercambiables
 *   (`espada_runica`, `baculo_astral`, `blaster_xenon`).
 * - Locomoción procedimental impulsada por velocidad (`In-Place Velocity-Driven`), squash-and-stretch en aterrizajes.
 * - Two-Bone Foot IK real usando raycasts de `PlayerController.getFootIKTargets()` (toggleable vía `footIK`).
 * - Capa simulada con `VerletSpringBone` (malla dinámica de múltiples segmentos con colisionador de torso).
 * - Cinta de estela (`slash ribbon`) para ataques y aura astral/sigilo (`Velo de Ilusión`).
 * - Cero allocaciones por frame en `update()`.
 */
import * as THREE from 'three';
import {
  CombatFrameMachine,
  VerletSpringBone,
  clamp,
  criticalSpringExact,
  solveTwoBoneIK,
  stepCriticalSpring,
  type AnimVec3,
  type AttackFrameData,
  type VerletColliderSphere,
} from '../animation';
import type { FootIKTargets, WeaponVisualId } from './types';

export interface PlayerVisualState {
  position: { x: number; y: number; z: number };
  velocity: { x: number; y: number; z: number };
  yaw: number;
  grounded: boolean;
  crouching: boolean;
  dodging: boolean;
  sprinting: boolean;
  zeroG: boolean;
  landingImpact: number;
  footIKTargets: FootIKTargets;
  footIKEnabled: boolean;
  hitstopEnabled: boolean;
}

const UPPER_LEG_LEN = 0.42;
const LOWER_LEG_LEN = 0.40;
const HIP_BASE_Y = 0.84;
const FOOT_OFFSET_X = 0.16;

export class PlayerVisual {
  public readonly root = new THREE.Group();
  public readonly combat = new CombatFrameMachine();

  private readonly bodyPivot = new THREE.Group();
  private readonly torsoPivot = new THREE.Group();
  private readonly headGroup = new THREE.Group();
  private readonly leftArmPivot = new THREE.Group();
  private readonly leftForearmPivot = new THREE.Group();
  private readonly rightArmPivot = new THREE.Group();
  private readonly rightForearmPivot = new THREE.Group();
  private readonly leftHipPivot = new THREE.Group();
  private readonly leftKneePivot = new THREE.Group();
  private readonly leftFootPivot = new THREE.Group();
  private readonly rightHipPivot = new THREE.Group();
  private readonly rightKneePivot = new THREE.Group();
  private readonly rightFootPivot = new THREE.Group();
  private readonly weaponMount = new THREE.Group();

  // Armas intercambiables
  private readonly weapons: Record<WeaponVisualId, THREE.Group>;
  private activeWeapon: WeaponVisualId = 'espada_runica';

  // VFX: cinta de estela y aura de sigilo/escudo
  private readonly slashRibbon: THREE.Mesh;
  private readonly slashMaterial: THREE.MeshBasicMaterial;
  private readonly auraMesh: THREE.Mesh;
  private readonly auraMaterial: THREE.MeshBasicMaterial;

  // Capa Verlet (6 nodos × 2 lados = 12 vértices de tira)
  private readonly capeSpring: VerletSpringBone;
  private readonly capeNodeCount = 6;
  private readonly capeGeom: THREE.BufferGeometry;
  private readonly capeMesh: THREE.Mesh;
  private readonly capePositionsAttr: THREE.BufferAttribute;
  private readonly capeNodesScratch: AnimVec3[];
  private readonly capeColliders: VerletColliderSphere[];
  private readonly capeAnchor: AnimVec3 = { x: 0, y: 0, z: 0 };
  private readonly capeCenter: AnimVec3 = { x: 0, y: 0, z: 0 };
  private readonly capeAccel: AnimVec3 = { x: 0, y: -9.81, z: 0 };

  // Estado suavizado con resortes críticos
  private gaitPhase = 0;
  private readonly squashState = { x: 1, v: 0 };
  private readonly hipOffsetState = { x: 0, v: 0 };
  private readonly crouchState = { x: 0, v: 0 };
  private readonly leanPitchState = { x: 0, v: 0 };
  private readonly leanRollState = { x: 0, v: 0 };
  private readonly auraAlphaState = { x: 0.08, v: 0 };
  private stealthActive = false;
  private hitstopJitterPhase = 0;

  // Recursos para limpieza
  private readonly geoms: THREE.BufferGeometry[] = [];
  private readonly mats: THREE.Material[] = [];
  private readonly stealthFadeMats: THREE.MeshStandardMaterial[] = [];

  // Vectores scratch para IK (cero GC)
  private readonly ikRoot: AnimVec3 = { x: 0, y: 0, z: 0 };
  private readonly ikMid: AnimVec3 = { x: 0, y: 0, z: 0 };
  private readonly ikEnd: AnimVec3 = { x: 0, y: 0, z: 0 };
  private readonly ikTarget: AnimVec3 = { x: 0, y: 0, z: 0 };
  private readonly ikPole: AnimVec3 = { x: 0, y: 0, z: -1 };
  private readonly ikOutMid: AnimVec3 = { x: 0, y: 0, z: 0 };
  private readonly ikOutEnd: AnimVec3 = { x: 0, y: 0, z: 0 };
  private readonly tmpV1 = new THREE.Vector3();
  private readonly tmpV2 = new THREE.Vector3();
  private readonly tmpV3 = new THREE.Vector3();

  constructor() {
    this.root.name = 'player_hero_rig';
    this.root.add(this.bodyPivot);

    // Paleta del Portador del Umbral
    const armorMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x263248,
        metalness: 0.65,
        roughness: 0.34,
        transparent: true,
        opacity: 1,
      }),
    );
    const trimMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xc9a24b,
        metalness: 0.8,
        roughness: 0.25,
        transparent: true,
        opacity: 1,
      }),
    );
    const clothMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x1b2738,
        roughness: 0.85,
        metalness: 0.1,
        transparent: true,
        opacity: 1,
      }),
    );
    const visorMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x4df6ff,
        emissive: 0x19d8ff,
        emissiveIntensity: 1.9,
        roughness: 0.2,
        transparent: true,
        opacity: 1,
      }),
    );
    const runeMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x8ef7d8,
        emissive: 0x22e3ad,
        emissiveIntensity: 1.6,
        roughness: 0.25,
        transparent: true,
        opacity: 1,
      }),
    );
    const capeMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x233863,
        emissive: 0x0b1630,
        emissiveIntensity: 0.4,
        roughness: 0.72,
        metalness: 0.15,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 1,
      }),
    );
    this.stealthFadeMats.push(armorMat, trimMat, clothMat, visorMat, runeMat, capeMat);

    // --- Pelvis / Torso ---
    this.torsoPivot.position.set(0, HIP_BASE_Y, 0);
    this.bodyPivot.add(this.torsoPivot);

    const pelvis = this.makeShadowMesh(this.trackGeom(new THREE.BoxGeometry(0.36, 0.18, 0.24)), clothMat);
    pelvis.position.set(0, 0.04, 0);
    this.torsoPivot.add(pelvis);

    const belt = this.makeShadowMesh(this.trackGeom(new THREE.BoxGeometry(0.4, 0.07, 0.27)), trimMat);
    belt.position.set(0, 0.09, 0);
    this.torsoPivot.add(belt);

    const chest = this.makeShadowMesh(this.trackGeom(new THREE.BoxGeometry(0.44, 0.42, 0.26)), armorMat);
    chest.position.set(0, 0.34, 0);
    this.torsoPivot.add(chest);

    const core = this.makeShadowMesh(this.trackGeom(new THREE.OctahedronGeometry(0.085, 0)), visorMat);
    core.position.set(0, 0.36, -0.145);
    core.scale.set(0.9, 1.25, 0.55);
    this.torsoPivot.add(core);

    // Hombreras estilizadas
    const pauldronGeom = this.trackGeom(new THREE.BoxGeometry(0.22, 0.14, 0.26));
    const pauldronL = this.makeShadowMesh(pauldronGeom, trimMat);
    pauldronL.position.set(-0.31, 0.5, 0);
    pauldronL.rotation.z = 0.28;
    const pauldronR = this.makeShadowMesh(pauldronGeom, trimMat);
    pauldronR.position.set(0.31, 0.5, 0);
    pauldronR.rotation.z = -0.28;
    this.torsoPivot.add(pauldronL, pauldronR);

    // --- Cabeza + visor astral ---
    this.headGroup.position.set(0, 0.62, 0);
    this.torsoPivot.add(this.headGroup);

    const helmet = this.makeShadowMesh(this.trackGeom(new THREE.BoxGeometry(0.28, 0.3, 0.3)), armorMat);
    helmet.position.set(0, 0.13, 0);
    this.headGroup.add(helmet);

    const crest = this.makeShadowMesh(this.trackGeom(new THREE.BoxGeometry(0.06, 0.14, 0.34)), trimMat);
    crest.position.set(0, 0.28, 0.02);
    crest.rotation.x = -0.15;
    this.headGroup.add(crest);

    const visor = this.makeShadowMesh(this.trackGeom(new THREE.BoxGeometry(0.25, 0.075, 0.06)), visorMat);
    visor.position.set(0, 0.15, -0.14);
    this.headGroup.add(visor);

    // --- Brazos articulados ---
    const upperArmGeom = this.trackGeom(new THREE.CapsuleGeometry(0.072, 0.22, 4, 8));
    const forearmGeom = this.trackGeom(new THREE.CapsuleGeometry(0.062, 0.2, 4, 8));
    const handGeom = this.trackGeom(new THREE.SphereGeometry(0.065, 8, 6));

    this.leftArmPivot.position.set(-0.3, 0.46, 0);
    const lUpperArm = this.makeShadowMesh(upperArmGeom, clothMat);
    lUpperArm.position.set(0, -0.14, 0);
    this.leftArmPivot.add(lUpperArm);
    this.leftForearmPivot.position.set(0, -0.28, 0);
    const lForearm = this.makeShadowMesh(forearmGeom, armorMat);
    lForearm.position.set(0, -0.13, 0);
    const lHand = this.makeShadowMesh(handGeom, trimMat);
    lHand.position.set(0, -0.27, 0);
    this.leftForearmPivot.add(lForearm, lHand);
    this.leftArmPivot.add(this.leftForearmPivot);
    this.torsoPivot.add(this.leftArmPivot);

    this.rightArmPivot.position.set(0.3, 0.46, 0);
    const rUpperArm = this.makeShadowMesh(upperArmGeom, clothMat);
    rUpperArm.position.set(0, -0.14, 0);
    this.rightArmPivot.add(rUpperArm);
    this.rightForearmPivot.position.set(0, -0.28, 0);
    const rForearm = this.makeShadowMesh(forearmGeom, armorMat);
    rForearm.position.set(0, -0.13, 0);
    const rHand = this.makeShadowMesh(handGeom, trimMat);
    rHand.position.set(0, -0.27, 0);
    this.weaponMount.position.set(0, -0.27, -0.04);
    this.rightForearmPivot.add(rForearm, rHand, this.weaponMount);
    this.rightArmPivot.add(this.rightForearmPivot);
    this.torsoPivot.add(this.rightArmPivot);

    // --- Piernas articuladas (para Two-Bone Foot IK real) ---
    const thighGeom = this.trackGeom(new THREE.CapsuleGeometry(0.085, 0.28, 4, 8));
    const shinGeom = this.trackGeom(new THREE.CapsuleGeometry(0.072, 0.26, 4, 8));
    const bootGeom = this.trackGeom(new THREE.BoxGeometry(0.14, 0.1, 0.26));

    this.leftHipPivot.position.set(-FOOT_OFFSET_X, HIP_BASE_Y, 0);
    const lThigh = this.makeShadowMesh(thighGeom, clothMat);
    lThigh.position.set(0, -UPPER_LEG_LEN * 0.5, 0);
    this.leftKneePivot.position.set(0, -UPPER_LEG_LEN, 0);
    const lShin = this.makeShadowMesh(shinGeom, armorMat);
    lShin.position.set(0, -LOWER_LEG_LEN * 0.5, 0);
    this.leftFootPivot.position.set(0, -LOWER_LEG_LEN, 0);
    const lBoot = this.makeShadowMesh(bootGeom, trimMat);
    lBoot.position.set(0, -0.01, -0.05);
    this.leftFootPivot.add(lBoot);
    this.leftKneePivot.add(lShin, this.leftFootPivot);
    this.leftHipPivot.add(lThigh, this.leftKneePivot);
    this.bodyPivot.add(this.leftHipPivot);

    this.rightHipPivot.position.set(FOOT_OFFSET_X, HIP_BASE_Y, 0);
    const rThigh = this.makeShadowMesh(thighGeom, clothMat);
    rThigh.position.set(0, -UPPER_LEG_LEN * 0.5, 0);
    this.rightKneePivot.position.set(0, -UPPER_LEG_LEN, 0);
    const rShin = this.makeShadowMesh(shinGeom, armorMat);
    rShin.position.set(0, -LOWER_LEG_LEN * 0.5, 0);
    this.rightFootPivot.position.set(0, -LOWER_LEG_LEN, 0);
    const rBoot = this.makeShadowMesh(bootGeom, trimMat);
    rBoot.position.set(0, -0.01, -0.05);
    this.rightFootPivot.add(rBoot);
    this.rightKneePivot.add(rShin, this.rightFootPivot);
    this.rightHipPivot.add(rThigh, this.rightKneePivot);
    this.bodyPivot.add(this.rightHipPivot);

    // --- Armas intercambiables ---
    this.weapons = {
      espada_runica: this.buildRunicSword(trimMat, visorMat, runeMat),
      baculo_astral: this.buildAstralStaff(trimMat, runeMat),
      blaster_xenon: this.buildXenonBlaster(armorMat, visorMat),
    };
    this.weaponMount.add(
      this.weapons.espada_runica,
      this.weapons.baculo_astral,
      this.weapons.blaster_xenon,
    );
    this.setWeapon('espada_runica');

    // --- Cinta de estela (slash ribbon) ---
    this.slashMaterial = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x5af8ff,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const slashGeom = this.trackGeom(new THREE.RingGeometry(0.95, 2.05, 16, 1, -0.9, 1.8));
    this.slashRibbon = new THREE.Mesh(slashGeom, this.slashMaterial);
    this.slashRibbon.rotation.x = Math.PI * 0.5;
    this.slashRibbon.position.set(0, 1.05, -0.35);
    this.slashRibbon.visible = false;
    this.root.add(this.slashRibbon);

    // --- Aura astral / Velo de Ilusión ---
    this.auraMaterial = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x59e6ff,
        transparent: true,
        opacity: 0.06,
        wireframe: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.auraMesh = new THREE.Mesh(
      this.trackGeom(new THREE.SphereGeometry(0.98, 12, 10)),
      this.auraMaterial,
    );
    this.auraMesh.position.set(0, 0.92, 0);
    this.auraMesh.scale.set(0.75, 1.05, 0.75);
    this.root.add(this.auraMesh);

    // --- Capa Verlet en espacio de mundo ---
    this.capeSpring = new VerletSpringBone({
      nodeCount: this.capeNodeCount,
      segmentLength: 0.21,
      restDirection: { x: 0, y: -0.9, z: 0.44 },
      drag: 0.1,
      stiffness: 1.5,
      iterations: 3,
      centerInertiaBlend: 0.42,
      maxTeleportDist: 4.0,
    });
    this.capeNodesScratch = new Array<AnimVec3>(this.capeNodeCount);
    for (let i = 0; i < this.capeNodeCount; i++) {
      this.capeNodesScratch[i] = { x: 0, y: 0, z: 0 };
    }
    this.capeColliders = [{ center: { x: 0, y: 0, z: 0 }, radius: 0.36 }];

    const capeVerts = new Float32Array(this.capeNodeCount * 2 * 3);
    const capeIndices: number[] = [];
    for (let i = 0; i < this.capeNodeCount - 1; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      capeIndices.push(a, b, c, b, d, c);
    }
    this.capeGeom = this.trackGeom(new THREE.BufferGeometry());
    this.capePositionsAttr = new THREE.BufferAttribute(capeVerts, 3);
    this.capePositionsAttr.setUsage(THREE.DynamicDrawUsage);
    this.capeGeom.setAttribute('position', this.capePositionsAttr);
    this.capeGeom.setIndex(capeIndices);
    this.capeMesh = new THREE.Mesh(this.capeGeom, capeMat);
    this.capeMesh.name = 'player_verlet_cape';
    this.capeMesh.frustumCulled = false;
    this.capeMesh.castShadow = true;
    // La capa se actualiza en coordenadas de mundo (añadida fuera del root en EntityManager o compensada)
  }

  /** Devuelve el mesh de capa para añadirlo en espacio de mundo al scene group. */
  getCapeMesh(): THREE.Mesh {
    return this.capeMesh;
  }

  private buildRunicSword(
    trimMat: THREE.Material,
    visorMat: THREE.Material,
    runeMat: THREE.Material,
  ): THREE.Group {
    const g = new THREE.Group();
    const hilt = this.makeShadowMesh(this.trackGeom(new THREE.CylinderGeometry(0.025, 0.028, 0.24, 6)), trimMat);
    hilt.rotation.x = Math.PI * 0.5;
    hilt.position.z = -0.02;
    const guard = this.makeShadowMesh(this.trackGeom(new THREE.BoxGeometry(0.28, 0.045, 0.055)), trimMat);
    guard.position.z = -0.14;
    const blade = this.makeShadowMesh(this.trackGeom(new THREE.BoxGeometry(0.075, 0.022, 1.05)), visorMat);
    blade.position.z = -0.68;
    const runeStrip = this.makeShadowMesh(this.trackGeom(new THREE.BoxGeometry(0.025, 0.03, 0.78)), runeMat);
    runeStrip.position.z = -0.64;
    g.add(hilt, guard, blade, runeStrip);
    return g;
  }

  private buildAstralStaff(trimMat: THREE.Material, runeMat: THREE.Material): THREE.Group {
    const g = new THREE.Group();
    const shaft = this.makeShadowMesh(this.trackGeom(new THREE.CylinderGeometry(0.024, 0.03, 1.55, 8)), trimMat);
    shaft.rotation.x = Math.PI * 0.5;
    shaft.position.z = -0.42;
    const ring = this.makeShadowMesh(this.trackGeom(new THREE.TorusGeometry(0.14, 0.02, 6, 16)), runeMat);
    ring.position.z = -1.24;
    const orb = this.makeShadowMesh(this.trackGeom(new THREE.OctahedronGeometry(0.075, 0)), runeMat);
    orb.position.z = -1.24;
    g.add(shaft, ring, orb);
    return g;
  }

  private buildXenonBlaster(armorMat: THREE.Material, visorMat: THREE.Material): THREE.Group {
    const g = new THREE.Group();
    const body = this.makeShadowMesh(this.trackGeom(new THREE.BoxGeometry(0.09, 0.14, 0.46)), armorMat);
    body.position.set(0, 0.03, -0.2);
    const barrel = this.makeShadowMesh(this.trackGeom(new THREE.CylinderGeometry(0.025, 0.032, 0.34, 8)), armorMat);
    barrel.rotation.x = Math.PI * 0.5;
    barrel.position.set(0, 0.055, -0.5);
    const muzzle = this.makeShadowMesh(this.trackGeom(new THREE.SphereGeometry(0.04, 8, 6)), visorMat);
    muzzle.position.set(0, 0.055, -0.67);
    g.add(body, barrel, muzzle);
    return g;
  }

  setWeapon(weapon: WeaponVisualId): void {
    this.activeWeapon = weapon;
    this.weapons.espada_runica.visible = weapon === 'espada_runica';
    this.weapons.baculo_astral.visible = weapon === 'baculo_astral';
    this.weapons.blaster_xenon.visible = weapon === 'blaster_xenon';
  }

  getWeapon(): WeaponVisualId {
    return this.activeWeapon;
  }

  setStealthActive(active: boolean): void {
    this.stealthActive = active;
  }

  triggerAttack(attack: AttackFrameData, force = false): boolean {
    return this.combat.start(attack, force);
  }

  triggerHitstop(duration: number): void {
    this.combat.triggerHitstop(duration);
  }

  resetCape(pos: { x: number; y: number; z: number }, yaw: number): void {
    const backX = Math.sin(yaw);
    const backZ = Math.cos(yaw);
    this.capeAnchor.x = pos.x + backX * 0.16;
    this.capeAnchor.y = pos.y + 1.32;
    this.capeAnchor.z = pos.z + backZ * 0.16;
    this.capeCenter.x = pos.x;
    this.capeCenter.y = pos.y + 0.9;
    this.capeCenter.z = pos.z;
    this.capeSpring.reset(
      this.capeAnchor,
      { x: backX * 0.45, y: -0.9, z: backZ * 0.45 },
      this.capeCenter,
    );
  }

  /**
   * Actualiza poses articuladas, Two-Bone Foot IK, combate, squash-and-stretch y capa Verlet.
   */
  update(dt: number, time: number, state: PlayerVisualState): void {
    const safeDt = clamp(dt, 0, 0.05);
    this.combat.update(safeDt, state.hitstopEnabled);
    const hitstop = state.hitstopEnabled && this.combat.isHitstopActive();

    // Vibración visual en hitstop (±2.5 cm solo en mesh, collider intacto)
    let jitterX = 0;
    let jitterZ = 0;
    if (hitstop) {
      this.hitstopJitterPhase += safeDt * 180;
      jitterX = Math.sin(this.hitstopJitterPhase) * 0.025;
      jitterZ = Math.cos(this.hitstopJitterPhase * 1.3) * 0.025;
    }

    this.root.position.set(
      state.position.x + jitterX,
      state.position.y,
      state.position.z + jitterZ,
    );
    this.root.rotation.set(0, state.yaw, 0);

    const hSpeed = Math.hypot(state.velocity.x, state.velocity.z);
    const speedRatio = clamp(hSpeed / 10.5, 0, 1.35);

    // Squash-and-stretch en aterrizaje (conserva volumen: sx = sz = 1 / sqrt(sy))
    if (state.landingImpact > 0.2) {
      this.squashState.x = clamp(1 - state.landingImpact * 0.026, 0.72, 0.95);
      this.squashState.v = -1.2;
    }
    stepCriticalSpring(this.squashState, state.dodging ? 0.84 : 1.0, 0.09, safeDt);
    const sy = clamp(this.squashState.x, 0.68, 1.25);
    const sxz = 1 / Math.sqrt(sy);
    this.bodyPivot.scale.set(sxz, sy, sxz);

    // Transición suave de agachado
    stepCriticalSpring(this.crouchState, state.crouching ? 1 : 0, 0.08, safeDt);
    const crouchOffset = -this.crouchState.x * 0.24;

    // Fase de zancada acoplada a velocidad física real (sin footskating grave)
    if (!hitstop) {
      const freq = state.sprinting ? 12.5 : state.crouching ? 6.5 : 9.2;
      this.gaitPhase += safeDt * freq * clamp(hSpeed / 5.5, 0.25, 1.45) * (hSpeed > 0.15 ? 1 : 0);
    }
    const stride = hSpeed > 0.15 ? clamp(speedRatio, 0.15, 1.15) : 0;

    // Inclinación frontal y lateral
    const targetLeanPitch = state.dodging
      ? -0.58
      : state.zeroG
        ? -clamp(speedRatio * 0.22, 0, 0.28)
        : -clamp(speedRatio * 0.2 + this.crouchState.x * 0.26, 0, 0.45);
    const targetLeanRoll = state.dodging ? Math.sin(time * 22) * 0.25 : Math.sin(this.gaitPhase) * 0.045 * stride;
    stepCriticalSpring(this.leanPitchState, targetLeanPitch, 0.08, safeDt);
    stepCriticalSpring(this.leanRollState, targetLeanRoll, 0.09, safeDt);

    // Respiración aditiva y rebote de locomoción
    const breath = Math.sin(time * 2.4) * 0.014;
    const bob = state.grounded ? Math.abs(Math.sin(this.gaitPhase)) * 0.055 * stride : 0;

    // --- Two-Bone Foot IK real usando raycasts de Jolt ---
    let hipDrop = 0;
    if (state.footIKEnabled && state.grounded && !state.dodging && hSpeed < 9.5) {
      const leftHit = state.footIKTargets.left;
      const rightHit = state.footIKTargets.right;
      const dl = leftHit.hit ? clamp(leftHit.groundY - state.position.y, -0.35, 0.35) : 0;
      const dr = rightHit.hit ? clamp(rightHit.groundY - state.position.y, -0.35, 0.35) : 0;
      const targetDrop = Math.min(dl, dr);
      stepCriticalSpring(this.hipOffsetState, targetDrop, 0.07, safeDt);
      hipDrop = this.hipOffsetState.x;

      this.applyLegTwoBoneIK(
        this.leftHipPivot,
        this.leftKneePivot,
        this.leftFootPivot,
        -FOOT_OFFSET_X,
        HIP_BASE_Y + hipDrop + crouchOffset,
        dl,
        leftHit.normal,
        this.gaitPhase,
        stride,
      );
      this.applyLegTwoBoneIK(
        this.rightHipPivot,
        this.rightKneePivot,
        this.rightFootPivot,
        FOOT_OFFSET_X,
        HIP_BASE_Y + hipDrop + crouchOffset,
        dr,
        rightHit.normal,
        this.gaitPhase + Math.PI,
        stride,
      );
    } else {
      const [nextDrop, nextV] = criticalSpringExact(this.hipOffsetState.x, this.hipOffsetState.v, 0, 0.1, safeDt);
      this.hipOffsetState.x = nextDrop;
      this.hipOffsetState.v = nextV;
      hipDrop = nextDrop;

      const legSwing = Math.sin(this.gaitPhase) * 0.72 * stride;
      const airPose = !state.grounded ? 0.32 : 0;
      this.leftHipPivot.position.set(-FOOT_OFFSET_X, HIP_BASE_Y + crouchOffset + hipDrop, 0);
      this.leftHipPivot.rotation.set(legSwing + airPose, 0, 0);
      this.leftKneePivot.rotation.set(-Math.max(0, -Math.sin(this.gaitPhase - 0.5)) * 0.95 * stride - airPose * 1.1, 0, 0);
      this.leftFootPivot.rotation.set(0, 0, 0);

      this.rightHipPivot.position.set(FOOT_OFFSET_X, HIP_BASE_Y + crouchOffset + hipDrop, 0);
      this.rightHipPivot.rotation.set(-legSwing - airPose * 0.3, 0, 0);
      this.rightKneePivot.rotation.set(-Math.max(0, Math.sin(this.gaitPhase - 0.5)) * 0.95 * stride - airPose * 0.7, 0, 0);
      this.rightFootPivot.rotation.set(0, 0, 0);
    }

    // Posición y rotación del torso
    this.torsoPivot.position.set(0, HIP_BASE_Y + bob + breath + crouchOffset + hipDrop, 0);
    this.torsoPivot.rotation.set(this.leanPitchState.x, 0, this.leanRollState.x);

    // Cabeza con contrapeso sutil
    this.headGroup.rotation.set(-this.leanPitchState.x * 0.55, Math.sin(time * 0.9) * 0.04, 0);

    // Brazos y postura de combate (3 fases: startup -> active -> recovery)
    const phase = this.combat.getPhase();
    const prog = this.combat.getPhaseProgress();
    const armSwing = Math.sin(this.gaitPhase) * 0.65 * stride;

    this.leftArmPivot.rotation.set(-armSwing + 0.08, 0, 0.14);
    this.leftForearmPivot.rotation.set(0.32 + Math.abs(armSwing) * 0.3, 0, 0);

    if (phase === 'startup') {
      this.rightArmPivot.rotation.set(0.85 * prog, -0.95 * prog, -0.35 * prog);
      this.rightForearmPivot.rotation.set(0.45, 0, 0);
      this.torsoPivot.rotation.y = -0.38 * prog;
      this.slashRibbon.visible = false;
    } else if (phase === 'active') {
      this.rightArmPivot.rotation.set(0.85 - 1.55 * prog, -0.95 + 2.1 * prog, -0.35 + 0.55 * prog);
      this.rightForearmPivot.rotation.set(0.18, 0, 0);
      this.torsoPivot.rotation.y = -0.38 + 0.95 * prog;
      this.slashRibbon.visible = this.activeWeapon === 'espada_runica';
      this.slashRibbon.rotation.z = -0.8 + prog * 1.9;
      this.slashMaterial.opacity = Math.sin(prog * Math.PI) * 0.85;
    } else if (phase === 'recovery') {
      const k = 1 - prog;
      this.rightArmPivot.rotation.set(-0.7 * k + armSwing * prog, 1.15 * k, 0.2 * k - 0.14);
      this.rightForearmPivot.rotation.set(0.28, 0, 0);
      this.torsoPivot.rotation.y = 0.57 * k;
      this.slashRibbon.visible = this.activeWeapon === 'espada_runica' && k > 0.4;
      this.slashMaterial.opacity = Math.max(0, (k - 0.4) * 0.5);
    } else {
      this.torsoPivot.rotation.y = -Math.sin(this.gaitPhase) * 0.08 * stride;
      this.rightArmPivot.rotation.set(armSwing + 0.18, 0, -0.14);
      this.rightForearmPivot.rotation.set(
        this.activeWeapon === 'blaster_xenon' ? 0.95 : 0.42 + Math.abs(armSwing) * 0.2,
        0,
        0,
      );
      this.slashRibbon.visible = false;
    }

    // Aura de sigilo / escudo astral
    const targetAura = this.stealthActive ? 0.38 : 0.05 + Math.sin(time * 2.2) * 0.02;
    stepCriticalSpring(this.auraAlphaState, targetAura, 0.12, safeDt);
    this.auraMaterial.opacity = clamp(this.auraAlphaState.x, 0, 0.55);
    this.auraMaterial.color.setHex(this.stealthActive ? 0x9b72ff : 0x4df6ff);
    this.auraMesh.rotation.y = time * (this.stealthActive ? 1.8 : 0.35);

    const targetMatOpacity = this.stealthActive ? 0.36 : 1.0;
    for (let i = 0; i < this.stealthFadeMats.length; i++) {
      this.stealthFadeMats[i].opacity = targetMatOpacity;
      this.stealthFadeMats[i].depthWrite = !this.stealthActive;
    }

    // --- Actualizar capa Verlet en espacio de mundo ---
    this.updateVerletCape(safeDt, time, state);
  }

  private applyLegTwoBoneIK(
    hipPivot: THREE.Group,
    kneePivot: THREE.Group,
    footPivot: THREE.Group,
    localX: number,
    hipLocalY: number,
    groundDeltaY: number,
    groundNormal: { x: number; y: number; z: number },
    phase: number,
    stride: number,
  ): void {
    hipPivot.position.set(localX, hipLocalY, 0);

    const strideZ = -Math.sin(phase) * 0.28 * stride;
    const liftY = Math.max(0, Math.cos(phase)) * 0.16 * stride;

    this.ikRoot.x = localX;
    this.ikRoot.y = hipLocalY;
    this.ikRoot.z = 0;

    this.ikMid.x = localX;
    this.ikMid.y = hipLocalY - UPPER_LEG_LEN;
    this.ikMid.z = -0.05;

    this.ikEnd.x = localX;
    this.ikEnd.y = hipLocalY - UPPER_LEG_LEN - LOWER_LEG_LEN;
    this.ikEnd.z = 0;

    this.ikTarget.x = localX;
    this.ikTarget.y = Math.max(groundDeltaY, 0) + liftY + 0.04;
    if (groundDeltaY < 0 && liftY < 0.01) {
      this.ikTarget.y = groundDeltaY + 0.04;
    }
    this.ikTarget.z = strideZ;

    this.ikPole.x = 0;
    this.ikPole.y = 0.05;
    this.ikPole.z = -1; // rodilla apunta hacia delante (-Z)

    solveTwoBoneIK(
      this.ikRoot,
      this.ikMid,
      this.ikEnd,
      this.ikTarget,
      this.ikPole,
      this.ikOutMid,
      this.ikOutEnd,
    );

    // Convertir posiciones de rodilla y pie a ángulos X (pitch) en el plano sagital
    const d1y = this.ikOutMid.y - this.ikRoot.y;
    const d1z = this.ikOutMid.z - this.ikRoot.z;
    const thighPitch = Math.atan2(-d1z, -d1y);

    const d2y = this.ikOutEnd.y - this.ikOutMid.y;
    const d2z = this.ikOutEnd.z - this.ikOutMid.z;
    const shinWorldPitch = Math.atan2(-d2z, -d2y);
    const kneePitch = shinWorldPitch - thighPitch;

    hipPivot.rotation.set(clamp(thighPitch, -1.25, 1.25), 0, 0);
    kneePivot.rotation.set(clamp(kneePitch, -1.65, 0.08), 0, 0);

    // Inclinación sutil del pie acorde a la normal del terreno
    const normalPitch = clamp(groundNormal.z * 0.45, -0.35, 0.35);
    footPivot.rotation.set(-thighPitch - kneePitch + normalPitch, 0, clamp(-groundNormal.x * 0.35, -0.25, 0.25));
  }

  private updateVerletCape(dt: number, time: number, state: PlayerVisualState): void {
    const backX = Math.sin(state.yaw);
    const backZ = Math.cos(state.yaw);
    const rightX = Math.cos(state.yaw);
    const rightZ = -Math.sin(state.yaw);

    this.capeAnchor.x = state.position.x + backX * 0.16;
    this.capeAnchor.y = state.position.y + 1.32 - this.crouchState.x * 0.22;
    this.capeAnchor.z = state.position.z + backZ * 0.16;

    this.capeCenter.x = state.position.x;
    this.capeCenter.y = state.position.y + 0.9;
    this.capeCenter.z = state.position.z;

    this.capeSpring.setRestDirection(backX * 0.42, -0.9, backZ * 0.42);

    // Viento sutil + inercia contraria a la velocidad del jugador
    const windX = Math.sin(time * 2.3) * 1.4 + backX * 1.8 - state.velocity.x * 0.45;
    const windZ = Math.cos(time * 1.9) * 1.4 + backZ * 1.8 - state.velocity.z * 0.45;
    this.capeAccel.x = windX;
    this.capeAccel.y = state.zeroG ? 1.2 + Math.sin(time * 2.0) * 1.4 : -9.81;
    this.capeAccel.z = windZ;

    // Esfera colisionadora en torso para impedir clipping de la capa
    this.capeColliders[0].center.x = state.position.x - backX * 0.04;
    this.capeColliders[0].center.y = state.position.y + 0.92 - this.crouchState.x * 0.18;
    this.capeColliders[0].center.z = state.position.z - backZ * 0.04;

    this.capeSpring.step(
      this.capeAnchor,
      dt,
      this.capeAccel,
      this.capeCenter,
      this.capeColliders,
      this.capeNodesScratch,
    );

    const arr = this.capePositionsAttr.array as Float32Array;
    for (let i = 0; i < this.capeNodeCount; i++) {
      const node = this.capeNodesScratch[i];
      const halfWidth = 0.24 + (i / (this.capeNodeCount - 1)) * 0.22;
      const base = i * 6;
      arr[base] = node.x - rightX * halfWidth;
      arr[base + 1] = node.y;
      arr[base + 2] = node.z - rightZ * halfWidth;

      arr[base + 3] = node.x + rightX * halfWidth;
      arr[base + 4] = node.y;
      arr[base + 5] = node.z + rightZ * halfWidth;
    }
    this.capePositionsAttr.needsUpdate = true;
    this.capeGeom.computeVertexNormals();
  }

  /** Helper para que el exterior obtenga la punta de la hoja/arma para VFX. */
  getWeaponTipWorldPos(out = new THREE.Vector3()): THREE.Vector3 {
    this.tmpV1.set(0, 0, -1.1);
    this.weaponMount.localToWorld(this.tmpV1);
    return out.copy(this.tmpV1);
  }

  /** Helper opcional para leer dirección frontal de la vista del héroe. */
  getForward(out = this.tmpV2): THREE.Vector3 {
    out.set(-Math.sin(this.root.rotation.y), 0, -Math.cos(this.root.rotation.y));
    return out;
  }

  getUp(out = this.tmpV3): THREE.Vector3 {
    return out.set(0, 1, 0);
  }

  private makeShadowMesh(geom: THREE.BufferGeometry, mat: THREE.Material): THREE.Mesh {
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

  dispose(): void {
    for (let i = 0; i < this.geoms.length; i++) this.geoms[i].dispose();
    for (let i = 0; i < this.mats.length; i++) this.mats[i].dispose();
    this.geoms.length = 0;
    this.mats.length = 0;
  }
}
