/**
 * Horda de Duendes renderizada mediante `THREE.InstancedMesh` (draw calls mínimos en SwiftShader).
 * - 20 duendes totales: 14 en el campamento `hueco_duendes` + 6 exploradores cerca de `bosque_feerico`.
 * - Variantes visuales y tintado por instancia: `saqueador`, `alquimista`, `chaman`.
 * - Controlados por `AnimLODScheduler` (LOD0..LOD3) con rebote nervioso, squash-and-stretch
 *   conservador de volumen, posturas (`false_surrender`, `flee`, `attack`, `stunned`, `dead`),
 *   hit flash y retroceso amortiguado.
 * - Cero allocaciones por frame en `update()`.
 */
import * as THREE from 'three';
import { AnimLODScheduler, clamp } from '../animation';
import type { Vec3Like } from '../physics';
import { getTerrainHeight } from '../world';
import type { EntityAIState, EntityTargetable, GoblinVariant } from './types';

export interface GoblinEntity extends EntityTargetable {
  readonly kind: 'goblin';
  readonly faction: 'colmillo_cobre';
  readonly variant: GoblinVariant;
  homePos: Vec3Like;
  patrolAngle: number;
  patrolRadius: number;
  gaitPhase: number;
  hitFlashTimer: number;
  knockOffset: Vec3Like;
  knockVel: Vec3Like;
  scaleFactor: number;
}

const VARIANT_BODY_COLORS: Record<GoblinVariant, number> = {
  saqueador: 0x4b7f36,
  alquimista: 0x3b6e58,
  chaman: 0x5c4278,
};

const VARIANT_HAT_COLORS: Record<GoblinVariant, number> = {
  saqueador: 0x8b5a2b,
  alquimista: 0x38d86b,
  chaman: 0xd4a441,
};

const VARIANT_HP: Record<GoblinVariant, number> = {
  saqueador: 55,
  alquimista: 45,
  chaman: 70,
};

function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class GoblinHorde {
  public readonly group = new THREE.Group();
  public readonly goblins: GoblinEntity[] = [];

  private readonly bodyMesh: THREE.InstancedMesh;
  private readonly headMesh: THREE.InstancedMesh;
  private readonly earLMesh: THREE.InstancedMesh;
  private readonly earRMesh: THREE.InstancedMesh;
  private readonly eyesMesh: THREE.InstancedMesh;
  private readonly hatMesh: THREE.InstancedMesh;
  private readonly weaponMesh: THREE.InstancedMesh;
  private readonly shieldMesh: THREE.InstancedMesh;

  private readonly geoms: THREE.BufferGeometry[] = [];
  private readonly mats: THREE.Material[] = [];

  // Scratch cero-GC
  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpEuler = new THREE.Euler();
  private readonly tmpColor = new THREE.Color();
  private readonly flashColor = new THREE.Color(0xfff1a8);
  private readonly deadColor = new THREE.Color(0x3a322d);

  // Matriz local auxiliar para subpiezas relativas al cuerpo del duende
  private readonly rootMat = new THREE.Matrix4();
  private readonly localMat = new THREE.Matrix4();
  private readonly partPos = new THREE.Vector3();
  private readonly partQuat = new THREE.Quaternion();
  private readonly partScale = new THREE.Vector3();
  private readonly partEuler = new THREE.Euler();

  constructor(startEntityId = 3000) {
    this.group.name = 'goblin_horde_instanced';
    const rng = createRng(42019);

    // 14 duendes en hueco_duendes (-110, y, 100) + 6 exploradores cerca de bosque_feerico
    const spawns: Array<{ x: number; z: number; variant: GoblinVariant; radius: number }> = [];

    for (let i = 0; i < 14; i++) {
      const ang = (i / 14) * Math.PI * 2 + rng() * 0.25;
      const dist = 5 + rng() * 19;
      const variant: GoblinVariant =
        i % 6 === 0 ? 'chaman' : i % 3 === 1 ? 'alquimista' : 'saqueador';
      spawns.push({ x: -110 + Math.cos(ang) * dist, z: 100 + Math.sin(ang) * dist, variant, radius: 5 + rng() * 6 });
    }

    // Banda exploradora visible desde el claro inicial (Bosque Feérico)
    const scoutCoords: Array<[number, number, GoblinVariant]> = [
      [-18, 16, 'saqueador'],
      [-23, 19, 'saqueador'],
      [-15, 22, 'alquimista'],
      [21, 18, 'saqueador'],
      [25, 14, 'chaman'],
      [18, -22, 'saqueador'],
    ];
    for (const [sx, sz, variant] of scoutCoords) {
      spawns.push({ x: sx, z: sz, variant, radius: 5 + rng() * 4 });
    }

    const count = spawns.length;

    for (let i = 0; i < count; i++) {
      const sp = spawns[i];
      const y = getTerrainHeight(sp.x, sp.z);
      const maxHp = VARIANT_HP[sp.variant];
      const goblin: GoblinEntity = {
        id: `goblin_${sp.variant}_${i}`,
        entityId: startEntityId + i,
        kind: 'goblin',
        faction: 'colmillo_cobre',
        variant: sp.variant,
        position: { x: sp.x, y, z: sp.z },
        homePos: { x: sp.x, y, z: sp.z },
        velocity: { x: 0, y: 0, z: 0 },
        yaw: rng() * Math.PI * 2,
        hp: maxHp,
        maxHp,
        aiState: 'patrol' as EntityAIState,
        alive: true,
        alertLevel: 0,
        radius: 0.48,
        height: 1.12,
        patrolAngle: rng() * Math.PI * 2,
        patrolRadius: sp.radius,
        gaitPhase: rng() * Math.PI * 2,
        hitFlashTimer: 0,
        knockOffset: { x: 0, y: 0, z: 0 },
        knockVel: { x: 0, y: 0, z: 0 },
        scaleFactor: 0.9 + rng() * 0.22,
        applyDamage: (amount: number, impulseDir?: Vec3Like) => {
          if (!goblin.alive) return;
          goblin.hp = Math.max(0, goblin.hp - amount);
          goblin.hitFlashTimer = 0.14;
          goblin.alertLevel = 1;
          if (impulseDir) {
            goblin.applyKnockback(impulseDir, 5.5);
          }
          if (goblin.hp <= 0) {
            goblin.alive = false;
            goblin.aiState = 'dead';
          }
        },
        applyKnockback: (dir: Vec3Like, strength: number) => {
          const len = Math.hypot(dir.x, dir.y, dir.z) || 1;
          goblin.knockVel.x += (dir.x / len) * strength;
          goblin.knockVel.y += Math.max(0.25, dir.y / len) * strength * 0.45;
          goblin.knockVel.z += (dir.z / len) * strength;
        },
      };
      this.goblins.push(goblin);
    }

    // Materiales compartidos (usando vertex/instance color sin multiplicar draw calls)
    const bodyMat = this.trackMat(new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0.12 }));
    const skinMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x6ea84c, roughness: 0.76, metalness: 0.05 }));
    const eyeMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffee58,
        emissive: 0xffb300,
        emissiveIntensity: 1.9,
        roughness: 0.2,
      }),
    );
    const hatMat = this.trackMat(new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.25 }));
    const weaponMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xc27b48, metalness: 0.65, roughness: 0.35 }));
    const shieldMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x6e4f32, roughness: 0.85, metalness: 0.1 }));

    // 8 InstancedMesh = solo 8 draw calls para toda la horda de 20 duendes!
    this.bodyMesh = this.makeInstanced(this.trackGeom(new THREE.CapsuleGeometry(0.24, 0.34, 4, 8)), bodyMat, count, true);
    this.headMesh = this.makeInstanced(this.trackGeom(new THREE.SphereGeometry(0.23, 8, 7)), skinMat, count, true);
    const earGeom = this.trackGeom(new THREE.ConeGeometry(0.065, 0.32, 5));
    this.earLMesh = this.makeInstanced(earGeom, skinMat, count, false);
    this.earRMesh = this.makeInstanced(earGeom, skinMat, count, false);
    this.eyesMesh = this.makeInstanced(this.trackGeom(new THREE.BoxGeometry(0.22, 0.06, 0.08)), eyeMat, count, false);
    this.hatMesh = this.makeInstanced(this.trackGeom(new THREE.ConeGeometry(0.24, 0.34, 6)), hatMat, count, true);
    this.weaponMesh = this.makeInstanced(this.trackGeom(new THREE.BoxGeometry(0.065, 0.62, 0.08)), weaponMat, count, false);
    this.shieldMesh = this.makeInstanced(this.trackGeom(new THREE.CylinderGeometry(0.24, 0.24, 0.05, 8)), shieldMat, count, false);

    // Colores iniciales por variante
    for (let i = 0; i < count; i++) {
      const g = this.goblins[i];
      this.tmpColor.setHex(VARIANT_BODY_COLORS[g.variant]);
      this.bodyMesh.setColorAt(i, this.tmpColor);
      this.tmpColor.setHex(VARIANT_HAT_COLORS[g.variant]);
      this.hatMesh.setColorAt(i, this.tmpColor);
    }
    if (this.bodyMesh.instanceColor) this.bodyMesh.instanceColor.needsUpdate = true;
    if (this.hatMesh.instanceColor) this.hatMesh.instanceColor.needsUpdate = true;

    this.group.add(
      this.bodyMesh,
      this.headMesh,
      this.earLMesh,
      this.earRMesh,
      this.eyesMesh,
      this.hatMesh,
      this.weaponMesh,
      this.shieldMesh,
    );
  }

  private makeInstanced(
    geom: THREE.BufferGeometry,
    mat: THREE.Material,
    count: number,
    castShadow: boolean,
  ): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geom, mat, count);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false; // La horda se extiende por varios biomas
    return mesh;
  }

  /**
   * Actualiza patrulla suave (si M4 no sobrescribe `aiState`) y animación LOD + instanciada.
   */
  update(
    dt: number,
    time: number,
    cameraPos: THREE.Vector3,
    lodScheduler: AnimLODScheduler,
    lodEnabled: boolean,
  ): void {
    const safeDt = clamp(dt, 0, 0.05);
    let bodyColorDirty = false;

    for (let i = 0; i < this.goblins.length; i++) {
      const g = this.goblins[i];

      // Decaer knockback físico visual
      const kd = Math.exp(-8.5 * safeDt);
      g.knockOffset.x += g.knockVel.x * safeDt;
      g.knockOffset.y += g.knockVel.y * safeDt;
      g.knockOffset.z += g.knockVel.z * safeDt;
      g.knockVel.x *= kd;
      g.knockVel.y = Math.max(-6, g.knockVel.y - 16 * safeDt);
      g.knockVel.z *= kd;
      g.knockOffset.x *= Math.exp(-4.5 * safeDt);
      g.knockOffset.z *= Math.exp(-4.5 * safeDt);
      if (g.knockOffset.y < 0) {
        g.knockOffset.y = 0;
        g.knockVel.y = 0;
      }

      if (g.hitFlashTimer > 0) {
        g.hitFlashTimer = Math.max(0, g.hitFlashTimer - safeDt);
        bodyColorDirty = true;
      }

      // Movimiento autónomo de patrulla cuando el duende sigue en 'patrol' (M4 puede tomar el control)
      if (g.alive && g.aiState === 'patrol') {
        g.patrolAngle += safeDt * 0.42;
        const tx = g.homePos.x + Math.cos(g.patrolAngle) * g.patrolRadius;
        const tz = g.homePos.z + Math.sin(g.patrolAngle) * g.patrolRadius;
        const dx = tx - g.position.x;
        const dz = tz - g.position.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.1) {
          const speed = 2.4;
          g.velocity.x = (dx / dist) * speed;
          g.velocity.z = (dz / dist) * speed;
          g.position.x += g.velocity.x * safeDt;
          g.position.z += g.velocity.z * safeDt;
          g.yaw = Math.atan2(-g.velocity.x, -g.velocity.z);
        }
        g.position.y = getTerrainHeight(g.position.x, g.position.z);
      } else if (!g.alive) {
        g.velocity.x = 0;
        g.velocity.z = 0;
      }

      // Evaluar Animation LOD por distancia a cámara
      const camDist = Math.hypot(
        g.position.x - cameraPos.x,
        g.position.y - cameraPos.y,
        g.position.z - cameraPos.z,
      );
      const decision = lodScheduler.evaluate(i, camDist, true, lodEnabled);
      if (!decision.update && g.hitFlashTimer <= 0 && g.alive && time > 0.05) {
        continue;
      }

      const effDt = safeDt * Math.max(1, decision.dtScale);
      const speed = Math.hypot(g.velocity.x, g.velocity.z);

      // Cadencia nerviosa (1.35× más rápida que humanoide)
      if (g.alive) {
        g.gaitPhase += effDt * (g.aiState === 'flee' ? 14.5 : 8.5 + speed * 1.4);
      }

      const hop = g.alive ? Math.abs(Math.sin(g.gaitPhase)) * (speed > 0.2 ? 0.14 : 0.03) : 0;
      const stretch = g.alive ? 1 + (Math.sin(g.gaitPhase * 2) * 0.1 * clamp(speed / 3, 0.15, 1)) : 0.55;
      const squashXZ = 1 / Math.sqrt(Math.max(0.4, stretch));

      // Postura según estado IA
      let pitch = clamp(speed * 0.08, 0, 0.35);
      let roll = Math.sin(g.gaitPhase) * 0.09;
      let earFlop = Math.sin(g.gaitPhase * 2) * 0.16;
      let weaponLift = 0.25 + Math.sin(g.gaitPhase) * 0.22;
      let shieldLift = 0.0;
      let scaleDead = 1.0;

      if (g.aiState === 'false_surrender') {
        pitch = 0.28;
        roll = Math.sin(time * 9 + i) * 0.12;
        weaponLift = -0.85; // Manos arriba fingiendo rendición
        shieldLift = 0.45;
      } else if (g.aiState === 'flee') {
        pitch = -0.35;
        weaponLift = -0.6;
      } else if (g.aiState === 'attack') {
        pitch = -0.3;
        weaponLift = 1.15 * Math.sin(time * 16 + i);
      } else if (g.aiState === 'stunned') {
        pitch = Math.sin(time * 12 + i) * 0.22;
        roll = Math.cos(time * 10 + i) * 0.28;
      } else if (!g.alive) {
        pitch = Math.PI * 0.48;
        roll = 0.15;
        scaleDead = 0.85;
      }

      const s = g.scaleFactor * scaleDead;
      this.tmpPos.set(
        g.position.x + g.knockOffset.x,
        g.position.y + g.knockOffset.y + hop + (g.alive ? 0 : 0.18),
        g.position.z + g.knockOffset.z,
      );
      this.tmpEuler.set(pitch, g.yaw, roll, 'YXZ');
      this.tmpQuat.setFromEuler(this.tmpEuler);
      this.tmpScale.set(s * squashXZ, s * stretch, s * squashXZ);
      this.rootMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);

      // Cuerpo
      this.writeSubPart(this.bodyMesh, i, 0, 0.42, 0, 0, 0, 0, 1, 1, 1);
      // Cabeza
      this.writeSubPart(this.headMesh, i, 0, 0.84, -0.02, -pitch * 0.35, 0, 0, 1, 1, 1);
      // Orejas puntiagudas animadas
      this.writeSubPart(this.earLMesh, i, -0.27, 0.88, 0.02, 0, 0, 1.15 + earFlop, 1, 1, 1);
      this.writeSubPart(this.earRMesh, i, 0.27, 0.88, 0.02, 0, 0, -1.15 - earFlop, 1, 1, 1);
      // Ojos brillantes
      this.writeSubPart(this.eyesMesh, i, 0, 0.87, -0.2, 0, 0, 0, 1, 1, 1);
      // Gorro/casco según variante
      this.writeSubPart(
        this.hatMesh,
        i,
        0,
        1.14,
        0.02,
        0.15,
        0,
        0,
        g.variant === 'chaman' ? 1.25 : 0.95,
        g.variant === 'chaman' ? 1.35 : 0.85,
        g.variant === 'chaman' ? 1.25 : 0.95,
      );
      // Arma (báculo chamán más alto, frasco alquimista compacto)
      this.writeSubPart(
        this.weaponMesh,
        i,
        0.32,
        0.56 + Math.max(0, weaponLift) * 0.15,
        -0.18,
        weaponLift,
        0,
        -0.18,
        g.variant === 'alquimista' ? 1.9 : 1.0,
        g.variant === 'chaman' ? 1.75 : g.variant === 'alquimista' ? 0.55 : 1.0,
        g.variant === 'alquimista' ? 1.9 : 1.0,
      );
      // Escudo / alforja
      this.writeSubPart(
        this.shieldMesh,
        i,
        -0.31,
        0.48 + shieldLift * 0.25,
        -0.08,
        Math.PI * 0.5,
        0,
        0.2,
        g.variant === 'chaman' ? 0.001 : 1.0,
        1.0,
        g.variant === 'chaman' ? 0.001 : 1.0,
      );

      // Flash de daño / muerte en instancia
      if (!g.alive) {
        this.bodyMesh.setColorAt(i, this.deadColor);
        bodyColorDirty = true;
      } else if (g.hitFlashTimer > 0) {
        this.bodyMesh.setColorAt(i, this.flashColor);
        bodyColorDirty = true;
      } else {
        this.tmpColor.setHex(VARIANT_BODY_COLORS[g.variant]);
        this.bodyMesh.setColorAt(i, this.tmpColor);
      }
    }

    this.bodyMesh.instanceMatrix.needsUpdate = true;
    this.headMesh.instanceMatrix.needsUpdate = true;
    this.earLMesh.instanceMatrix.needsUpdate = true;
    this.earRMesh.instanceMatrix.needsUpdate = true;
    this.eyesMesh.instanceMatrix.needsUpdate = true;
    this.hatMesh.instanceMatrix.needsUpdate = true;
    this.weaponMesh.instanceMatrix.needsUpdate = true;
    this.shieldMesh.instanceMatrix.needsUpdate = true;
    if (bodyColorDirty && this.bodyMesh.instanceColor) {
      this.bodyMesh.instanceColor.needsUpdate = true;
    }
  }

  private writeSubPart(
    mesh: THREE.InstancedMesh,
    index: number,
    px: number,
    py: number,
    pz: number,
    rx: number,
    ry: number,
    rz: number,
    sx: number,
    sy: number,
    sz: number,
  ): void {
    this.partPos.set(px, py, pz);
    this.partEuler.set(rx, ry, rz);
    this.partQuat.setFromEuler(this.partEuler);
    this.partScale.set(sx, sy, sz);
    this.localMat.compose(this.partPos, this.partQuat, this.partScale);
    this.tmpMat.multiplyMatrices(this.rootMat, this.localMat);
    mesh.setMatrixAt(index, this.tmpMat);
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
    for (let i = 0; i < this.goblins.length; i++) {
      const g = this.goblins[i];
      g.hp = g.maxHp;
      g.alive = true;
      g.aiState = 'patrol';
      g.alertLevel = 0;
      g.isStunned = false;
      g.position.x = g.homePos.x;
      g.position.y = g.homePos.y;
      g.position.z = g.homePos.z;
      g.velocity.x = 0;
      g.velocity.y = 0;
      g.velocity.z = 0;
      g.hitFlashTimer = 0;
      g.knockOffset.x = 0;
      g.knockOffset.y = 0;
      g.knockOffset.z = 0;
      g.knockVel.x = 0;
      g.knockVel.y = 0;
      g.knockVel.z = 0;
      this.tmpColor.setHex(VARIANT_BODY_COLORS[g.variant]);
      this.bodyMesh.setColorAt(i, this.tmpColor);
    }
    if (this.bodyMesh.instanceColor) {
      this.bodyMesh.instanceColor.needsUpdate = true;
    }
  }

  dispose(): void {
    for (let i = 0; i < this.geoms.length; i++) this.geoms[i].dispose();
    for (let i = 0; i < this.mats.length; i++) this.mats[i].dispose();
    this.geoms.length = 0;
    this.mats.length = 0;
  }
}
