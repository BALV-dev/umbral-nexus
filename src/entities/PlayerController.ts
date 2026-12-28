/**
 * Controlador de jugador basado en `Jolt.CharacterVirtual` + `ExtendedUpdate`.
 * CERO dependencias de DOM ni Three.js: ejecutable de forma determinista en Vitest (Node.js)
 * y en el navegador.
 *
 * Guardrails empíricos aplicados (jolt-physics@1.1.2):
 *  - `RotatedTranslatedShapeSettings` recibe `CapsuleShapeSettings`, NUNCA `CapsuleShape`.
 *  - `ExtendedUpdate` NO integra gravedad ni velocidad de suelo automáticamente: se llama
 *    `UpdateGroundVelocity()`, se integra gravedad manualmente, `SetLinearVelocity()`, y luego `ExtendedUpdate()`.
 *  - Todos los vectores scratch Jolt se pre-alocan fuera del bucle 60 Hz y se destruyen en `dispose()`.
 *  - Llamar `playerController.dispose()` ANTES de `physics.dispose()`.
 */
import type JoltTypes from 'jolt-physics';
import { DEFAULT_GRAVITY, Layer, type PhysicsWorld, type Vec3Like } from '../physics';
import { clamp, shortestAngleDelta, wrapAngle } from '../animation';
import type { FootIKTargets, PlayerInputState } from './types';

export interface PlayerControllerConfig {
  position?: Vec3Like;
  yaw?: number;
  /** Mitad de altura cilíndrica de la cápsula (default 0.45 m). */
  capsuleHalfHeight?: number;
  /** Radio de la cápsula (default 0.35 m). Altura total = 2 * (0.45 + 0.35) = 1.60 m. */
  capsuleRadius?: number;
  walkSpeed?: number;
  sprintSpeed?: number;
  crouchSpeed?: number;
  dodgeSpeed?: number;
  dodgeDuration?: number;
  dodgeCooldown?: number;
  jumpSpeed?: number;
  maxSlopeAngleDeg?: number;
  mass?: number;
  maxStrength?: number;
  gravity?: number;
}

export class PlayerController {
  public readonly capsuleHalfHeight: number;
  public readonly capsuleRadius: number;
  public readonly standingHeight: number;
  public readonly walkSpeed: number;
  public readonly sprintSpeed: number;
  public readonly crouchSpeed: number;
  public readonly dodgeSpeed: number;
  public readonly dodgeDuration: number;
  public readonly dodgeCooldown: number;
  public readonly jumpSpeed: number;
  public readonly baseGravity: number;

  private readonly physics: PhysicsWorld;
  private readonly Jolt: typeof JoltTypes;
  private readonly character: JoltTypes.CharacterVirtual;
  private readonly characterSettings: JoltTypes.CharacterVirtualSettings;
  private readonly extendedSettings: JoltTypes.ExtendedUpdateSettings;
  private readonly supportingPlane: JoltTypes.Plane;
  private readonly bpFilter: JoltTypes.BroadPhaseLayerFilter;
  private readonly objFilter: JoltTypes.ObjectLayerFilter;
  private readonly bodyFilter: JoltTypes.BodyFilter;
  private readonly shapeFilter: JoltTypes.ShapeFilter;
  private readonly tempAllocator: JoltTypes.TempAllocator;

  // Scratch pre-alocados (cero allocaciones por frame)
  private readonly scratchVec: JoltTypes.Vec3;
  private readonly scratchGravity: JoltTypes.Vec3;
  private readonly scratchRVec: JoltTypes.RVec3;
  private readonly scratchQuat: JoltTypes.Quat;
  private readonly rayOriginScratch: Vec3Like = { x: 0, y: 0, z: 0 };
  private readonly rayDirDown: Vec3Like = { x: 0, y: -1, z: 0 };
  private readonly groundRayLayers = [Layer.NON_MOVING, Layer.MOVING];

  // Estado cinemático JS cacheado
  private readonly prevPos: Vec3Like = { x: 0, y: 0, z: 0 };
  private readonly currPos: Vec3Like = { x: 0, y: 0, z: 0 };
  private readonly currVel: Vec3Like = { x: 0, y: 0, z: 0 };
  private readonly knockbackQueue: Vec3Like = { x: 0, y: 0, z: 0 };
  private readonly footIKScratch: FootIKTargets = {
    left: { hit: false, position: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 1, z: 0 }, groundY: 0 },
    right: { hit: false, position: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 1, z: 0 }, groundY: 0 },
  };

  private yaw = 0;
  private gravityFactor = 1.0;
  private zeroGActive = false;
  private crouching = false;
  private sprinting = false;
  private dodgeTimer = 0;
  private dodgeCooldownTimer = 0;
  private dodgeDirX = 0;
  private dodgeDirZ = -1;
  private coyoteTimer = 0;
  private groundState = 0;
  private wasGrounded = false;
  private landingImpactSpeed = 0;
  private disposed = false;

  constructor(physics: PhysicsWorld, config: PlayerControllerConfig = {}) {
    this.physics = physics;
    const helpers = physics.exposeCharacterHelpers();
    const Jolt = helpers.jolt as typeof JoltTypes;
    this.Jolt = Jolt;

    this.capsuleHalfHeight = config.capsuleHalfHeight ?? 0.45;
    this.capsuleRadius = config.capsuleRadius ?? 0.35;
    this.standingHeight = 2 * (this.capsuleHalfHeight + this.capsuleRadius);
    this.walkSpeed = config.walkSpeed ?? 7.0;
    this.sprintSpeed = config.sprintSpeed ?? 11.8;
    this.crouchSpeed = config.crouchSpeed ?? 3.8;
    this.dodgeSpeed = config.dodgeSpeed ?? 15.5;
    this.dodgeDuration = config.dodgeDuration ?? 0.28;
    this.dodgeCooldown = config.dodgeCooldown ?? 0.65;
    this.jumpSpeed = config.jumpSpeed ?? 7.8;
    this.baseGravity = config.gravity ?? DEFAULT_GRAVITY;
    this.yaw = config.yaw ?? 0;

    const startPos = config.position ?? { x: 0, y: 6, z: 0 };

    // Filtros prestados (propiedad de PhysicsWorld)
    this.bpFilter = helpers.broadPhaseLayerFilter(Layer.PLAYER) as JoltTypes.BroadPhaseLayerFilter;
    this.objFilter = helpers.objectLayerFilter(Layer.PLAYER) as JoltTypes.ObjectLayerFilter;
    this.bodyFilter = helpers.bodyFilter as JoltTypes.BodyFilter;
    this.shapeFilter = helpers.shapeFilter as JoltTypes.ShapeFilter;
    this.tempAllocator = helpers.tempAllocator as JoltTypes.TempAllocator;
    const physicsSystem = helpers.physicsSystem as JoltTypes.PhysicsSystem;

    // Cápsula desplazada para que la base de los pies esté exactamente en position.y
    const capsuleSettings = new Jolt.CapsuleShapeSettings(this.capsuleHalfHeight, this.capsuleRadius);
    const offsetY = this.capsuleHalfHeight + this.capsuleRadius;
    const offsetVec = new Jolt.Vec3(0, offsetY, 0);
    const identityQuat = new Jolt.Quat(0, 0, 0, 1);

    // GUARDRAIL: RotatedTranslatedShapeSettings exige ShapeSettings (NO Shape!)
    const rtSettings = new Jolt.RotatedTranslatedShapeSettings(offsetVec, identityQuat, capsuleSettings);
    const shapeResult = rtSettings.Create();
    if (shapeResult.HasError()) {
      const msg = shapeResult.GetError().c_str();
      Jolt.destroy(rtSettings);
      Jolt.destroy(offsetVec);
      Jolt.destroy(identityQuat);
      throw new Error(`Error creando shape de CharacterVirtual: ${msg}`);
    }
    const shape = shapeResult.Get();

    const settings = new Jolt.CharacterVirtualSettings();
    const upVec = new Jolt.Vec3(0, 1, 0);
    settings.mUp = upVec;
    this.supportingPlane = new Jolt.Plane(upVec, -this.capsuleRadius);
    settings.mSupportingVolume = this.supportingPlane;
    settings.mMaxSlopeAngle = ((config.maxSlopeAngleDeg ?? 50) * Math.PI) / 180;
    settings.mMass = config.mass ?? 75;
    settings.mMaxStrength = config.maxStrength ?? 140;
    settings.mShape = shape;
    settings.mCharacterPadding = 0.02;
    settings.mPredictiveContactDistance = 0.1;
    settings.mPenetrationRecoverySpeed = 1.0;

    this.characterSettings = settings;

    this.scratchRVec = new Jolt.RVec3(startPos.x, startPos.y, startPos.z);
    this.scratchQuat = new Jolt.Quat(0, 0, 0, 1);
    this.scratchVec = new Jolt.Vec3(0, 0, 0);
    this.scratchGravity = new Jolt.Vec3(0, this.baseGravity, 0);

    this.character = new Jolt.CharacterVirtual(
      settings,
      this.scratchRVec,
      this.scratchQuat,
      physicsSystem,
    );

    // Configurar ExtendedUpdate (stick-to-floor y escalones)
    this.extendedSettings = new Jolt.ExtendedUpdateSettings();
    const stepDown = new Jolt.Vec3(0, -0.45, 0);
    const stepUp = new Jolt.Vec3(0, 0.42, 0);
    const stepDownExtra = new Jolt.Vec3(0, 0, 0);
    this.extendedSettings.mStickToFloorStepDown = stepDown;
    this.extendedSettings.mWalkStairsStepUp = stepUp;
    this.extendedSettings.mWalkStairsStepDownExtra = stepDownExtra;
    this.extendedSettings.mWalkStairsMinStepForward = 0.04;
    this.extendedSettings.mWalkStairsStepForwardTest = 0.18;

    // Limpiar temporarios de construcción (el shape permanece ref-counted dentro de CharacterVirtual)
    Jolt.destroy(stepDown);
    Jolt.destroy(stepUp);
    Jolt.destroy(stepDownExtra);
    Jolt.destroy(upVec);
    Jolt.destroy(rtSettings);
    Jolt.destroy(offsetVec);
    Jolt.destroy(identityQuat);

    this.syncFromJolt();
    this.snapshotPrevPose();
    this.groundState = this.character.GetGroundState();
    this.wasGrounded = this.groundState === Jolt.EGroundState_OnGround;
  }

  private assertNotDisposed(): void {
    if (this.disposed) {
      throw new Error('PlayerController ya fue destruido (dispose).');
    }
  }

  private syncFromJolt(): void {
    const p = this.character.GetPosition();
    this.currPos.x = p.GetX();
    this.currPos.y = p.GetY();
    this.currPos.z = p.GetZ();

    const v = this.character.GetLinearVelocity();
    this.currVel.x = v.GetX();
    this.currVel.y = v.GetY();
    this.currVel.z = v.GetZ();

    this.groundState = this.character.GetGroundState();
  }

  /** Guarda la posición anterior para interpolación visual `alpha` entre pasos fijos. */
  snapshotPrevPose(): void {
    this.prevPos.x = this.currPos.x;
    this.prevPos.y = this.currPos.y;
    this.prevPos.z = this.currPos.z;
  }

  /** Avanza el CharacterVirtual con integración manual de gravedad, plataformas y ExtendedUpdate. */
  update(fixedDt: number, input: PlayerInputState): void {
    this.assertNotDisposed();
    const Jolt = this.Jolt;
    const dt = Math.max(0, fixedDt);

    // Actualizar timers de dodge y coyote
    if (this.dodgeCooldownTimer > 0) this.dodgeCooldownTimer = Math.max(0, this.dodgeCooldownTimer - dt);
    if (this.dodgeTimer > 0) this.dodgeTimer = Math.max(0, this.dodgeTimer - dt);

    // 1. Actualizar velocidad del suelo (necesario para plataformas/OVNIs móviles)
    this.character.UpdateGroundVelocity();

    const rawGroundState = this.character.GetGroundState();
    const isOnGround = rawGroundState === Jolt.EGroundState_OnGround;
    const curVel = this.character.GetLinearVelocity();
    let vx = curVel.GetX();
    let vy = curVel.GetY();
    let vz = curVel.GetZ();

    const gVel = this.character.GetGroundVelocity();
    const gvx = gVel.GetX();
    const gvy = gVel.GetY();
    const gvz = gVel.GetZ();

    if (isOnGround) {
      if (!this.wasGrounded && vy < -2.2) {
        this.landingImpactSpeed = Math.min(18, -vy);
      }
      this.coyoteTimer = 0.12;
    } else if (this.coyoteTimer > 0) {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
    }

    // Vector de dirección deseado en mundo a partir de cameraYaw
    const rawMx = input.moveX;
    const rawMz = input.moveZ;
    const moveMag = Math.hypot(rawMx, rawMz);
    const normMx = moveMag > 1e-4 ? rawMx / Math.max(1, moveMag) : 0;
    const normMz = moveMag > 1e-4 ? rawMz / Math.max(1, moveMag) : 0;

    const sinCam = Math.sin(input.cameraYaw);
    const cosCam = Math.cos(input.cameraYaw);
    // Forward en convención Three.js: (-sin(yaw), 0, -cos(yaw)); Right: (cos(yaw), 0, -sin(yaw))
    const wishX = normMx * cosCam - normMz * sinCam;
    const wishZ = -normMx * sinCam - normMz * cosCam;
    const hasMove = Math.hypot(wishX, wishZ) > 1e-4;

    this.crouching = Boolean(input.crouch) && !this.zeroGActive;
    this.sprinting = Boolean(input.sprint) && hasMove && !this.crouching && this.dodgeTimer <= 0;

    // Disparar voltereta / esquiva
    if (input.dodge && this.dodgeCooldownTimer <= 0 && this.dodgeTimer <= 0) {
      this.dodgeTimer = this.dodgeDuration;
      this.dodgeCooldownTimer = this.dodgeCooldown;
      if (hasMove) {
        const wLen = Math.hypot(wishX, wishZ) || 1;
        this.dodgeDirX = wishX / wLen;
        this.dodgeDirZ = wishZ / wLen;
      } else {
        this.dodgeDirX = -Math.sin(this.yaw);
        this.dodgeDirZ = -Math.cos(this.yaw);
      }
      this.yaw = Math.atan2(-this.dodgeDirX, -this.dodgeDirZ);
    }

    // Velocidad horizontal objetivo
    let targetSpeed = this.walkSpeed;
    if (this.dodgeTimer > 0) targetSpeed = this.dodgeSpeed;
    else if (this.crouching) targetSpeed = this.crouchSpeed;
    else if (this.sprinting) targetSpeed = this.sprintSpeed;

    const desiredVx = this.dodgeTimer > 0 ? this.dodgeDirX * targetSpeed : wishX * targetSpeed;
    const desiredVz = this.dodgeTimer > 0 ? this.dodgeDirZ * targetSpeed : wishZ * targetSpeed;

    // Orientación suave hacia la dirección de movimiento
    if (hasMove && this.dodgeTimer <= 0) {
      const targetYaw = Math.atan2(-wishX, -wishZ);
      const deltaYaw = shortestAngleDelta(this.yaw, targetYaw);
      const turnRate = Math.min(1, dt * 12);
      this.yaw = wrapAngle(this.yaw + deltaYaw * turnRate);
    }

    // 2. Integración manual de velocidad horizontal + gravedad
    const effectiveGravity = this.baseGravity * this.gravityFactor;

    if (this.zeroGActive) {
      // Flotación suave en zona 0G/baja-G
      const thrust = clamp(input.verticalThrust ?? 0, -1, 1);
      const damp = Math.exp(-1.8 * dt);
      vx = vx * damp + desiredVx * (1 - damp) * 0.9;
      vz = vz * damp + desiredVz * (1 - damp) * 0.9;
      vy += effectiveGravity * dt;
      if (Math.abs(thrust) > 0.01) {
        vy += thrust * 9.5 * dt;
      }
      if (input.jump) {
        vy = Math.max(vy, 4.2);
      }
      vy *= Math.exp(-0.9 * dt);
      vy = clamp(vy, -12, 12);
    } else if (isOnGround && vy <= Math.max(0.5, gvy + 0.5)) {
      const accelBlend = this.dodgeTimer > 0 ? 1.0 : Math.min(1, dt * (hasMove ? 14 : 16));
      vx = vx + (gvx + desiredVx - vx) * accelBlend;
      vz = vz + (gvz + desiredVz - vz) * accelBlend;
      vy = Math.min(gvy, 0);
    } else {
      // En el aire: conservar momento horizontal con ligero control aéreo e integrar gravedad
      const airControl = this.dodgeTimer > 0 ? 0.14 : 0.08;
      if (hasMove || this.dodgeTimer > 0) {
        vx = vx + (desiredVx - vx) * Math.min(1, airControl * dt * 60);
        vz = vz + (desiredVz - vz) * Math.min(1, airControl * dt * 60);
      } else {
        vx *= Math.exp(-0.6 * dt);
        vz *= Math.exp(-0.6 * dt);
      }
      vy += effectiveGravity * dt;
      vy = Math.max(vy, -42);
    }

    // Salto con coyote time
    if (input.jump && !this.zeroGActive && (isOnGround || this.coyoteTimer > 0) && this.dodgeTimer <= 0) {
      vy = this.jumpSpeed;
      this.coyoteTimer = 0;
    }

    // Aplicar impulsos de knockback encolados (con límite vertical seguro)
    if (
      this.knockbackQueue.x !== 0 ||
      this.knockbackQueue.y !== 0 ||
      this.knockbackQueue.z !== 0
    ) {
      vx = clamp(vx + this.knockbackQueue.x, -45, 45);
      vy = clamp(vy + this.knockbackQueue.y, -42, 28);
      vz = clamp(vz + this.knockbackQueue.z, -45, 45);
      this.knockbackQueue.x = 0;
      this.knockbackQueue.y = 0;
      this.knockbackQueue.z = 0;
    }

    // 3. Enviar velocidad y gravedad efectiva a Jolt
    this.scratchVec.Set(vx, vy, vz);
    this.character.SetLinearVelocity(this.scratchVec);
    this.scratchGravity.Set(0, effectiveGravity, 0);

    // 4. Resolver colisiones, pendientes y escalones
    this.character.ExtendedUpdate(
      dt,
      this.scratchGravity,
      this.extendedSettings,
      this.bpFilter,
      this.objFilter,
      this.bodyFilter,
      this.shapeFilter,
      this.tempAllocator,
    );

    this.wasGrounded = isOnGround;
    this.syncFromJolt();
  }

  /** Consume la velocidad de impacto del último aterrizaje (para squash-and-stretch). */
  consumeLandingImpact(): number {
    const v = this.landingImpactSpeed;
    this.landingImpactSpeed = 0;
    return v;
  }

  /** Aplica un impulso de retroceso inmediato en el siguiente paso físico. */
  applyKnockback(dir: Vec3Like, strength: number): void {
    if (
      !Number.isFinite(dir.x) ||
      !Number.isFinite(dir.y) ||
      !Number.isFinite(dir.z) ||
      !Number.isFinite(strength) ||
      strength <= 0
    ) {
      return;
    }
    const len = Math.hypot(dir.x, dir.y, dir.z);
    if (len <= 1e-6) return;
    this.knockbackQueue.x += (dir.x / len) * strength;
    this.knockbackQueue.y = Math.min(28, this.knockbackQueue.y + (dir.y / len) * strength);
    this.knockbackQueue.z += (dir.z / len) * strength;
  }

  /** Ajusta el multiplicador de gravedad (ej. 0.0–0.2 en `anomalia_monolitos`, 1.0 normal). */
  setGravityFactor(factor: number): void {
    if (!Number.isFinite(factor)) return;
    this.gravityFactor = clamp(factor, -1, 3);
  }

  getGravityFactor(): number {
    return this.gravityFactor;
  }

  setZeroGActive(active: boolean, factor = 0.08): void {
    this.zeroGActive = active;
    this.gravityFactor = active ? (Number.isFinite(factor) ? clamp(factor, -1, 3) : 0.08) : 1.0;
  }

  isZeroGActive(): boolean {
    return this.zeroGActive;
  }

  teleport(pos: Vec3Like, resetVelocity = true): void {
    this.assertNotDisposed();
    this.scratchRVec.Set(pos.x, pos.y, pos.z);
    this.character.SetPosition(this.scratchRVec);
    if (resetVelocity) {
      this.scratchVec.Set(0, 0, 0);
      this.character.SetLinearVelocity(this.scratchVec);
      this.knockbackQueue.x = 0;
      this.knockbackQueue.y = 0;
      this.knockbackQueue.z = 0;
    }
    this.syncFromJolt();
    this.snapshotPrevPose();
  }

  /** Estado de suelo Jolt (`0=OnGround, 1=OnSteepGround, 2=NotSupported, 3=InAir`). */
  getGroundState(): number {
    return this.groundState;
  }

  isGrounded(): boolean {
    return this.groundState === this.Jolt.EGroundState_OnGround;
  }

  isCrouching(): boolean {
    return this.crouching;
  }

  isSprinting(): boolean {
    return this.sprinting;
  }

  isDodging(): boolean {
    return this.dodgeTimer > 0;
  }

  getYaw(): number {
    return this.yaw;
  }

  setYaw(yaw: number): void {
    this.yaw = wrapAngle(yaw);
  }

  getPosition(out?: Vec3Like): Vec3Like {
    const res = out ?? { x: 0, y: 0, z: 0 };
    res.x = this.currPos.x;
    res.y = this.currPos.y;
    res.z = this.currPos.z;
    return res;
  }

  getInterpolatedPosition(alpha: number, out?: Vec3Like): Vec3Like {
    const t = clamp(alpha, 0, 1);
    const res = out ?? { x: 0, y: 0, z: 0 };
    res.x = this.prevPos.x + (this.currPos.x - this.prevPos.x) * t;
    res.y = this.prevPos.y + (this.currPos.y - this.prevPos.y) * t;
    res.z = this.prevPos.z + (this.currPos.z - this.prevPos.z) * t;
    return res;
  }

  getVelocity(out?: Vec3Like): Vec3Like {
    const res = out ?? { x: 0, y: 0, z: 0 };
    res.x = this.currVel.x;
    res.y = this.currVel.y;
    res.z = this.currVel.z;
    return res;
  }

  getHorizontalSpeed(): number {
    return Math.hypot(this.currVel.x, this.currVel.z);
  }

  /**
   * Lanza 2 raycasts reales en Jolt (`castRay`) bajo el pie izquierdo y derecho
   * para alimentar el solver de Two-Bone Foot IK sin trampas ni aproximaciones.
   */
  getFootIKTargets(physics: PhysicsWorld = this.physics, footSpacing = 0.2): FootIKTargets {
    const out = this.footIKScratch;
    if (this.disposed) {
      out.left.hit = false;
      out.right.hit = false;
      return out;
    }

    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);
    const originY = this.currPos.y + 0.65;
    const maxDist = 1.65; // +0.65 arriba -> -1.00 abajo

    // Pie izquierdo (-right)
    this.rayOriginScratch.x = this.currPos.x - rightX * footSpacing;
    this.rayOriginScratch.y = originY;
    this.rayOriginScratch.z = this.currPos.z - rightZ * footSpacing;
    const hitL = physics.castRay(this.rayOriginScratch, this.rayDirDown, maxDist, undefined, this.groundRayLayers);
    if (hitL) {
      out.left.hit = true;
      out.left.position.x = hitL.position.x;
      out.left.position.y = hitL.position.y;
      out.left.position.z = hitL.position.z;
      out.left.normal.x = hitL.normal.x;
      out.left.normal.y = hitL.normal.y;
      out.left.normal.z = hitL.normal.z;
      out.left.groundY = hitL.position.y;
    } else {
      out.left.hit = false;
      out.left.position.x = this.rayOriginScratch.x;
      out.left.position.y = this.currPos.y;
      out.left.position.z = this.rayOriginScratch.z;
      out.left.normal.x = 0;
      out.left.normal.y = 1;
      out.left.normal.z = 0;
      out.left.groundY = this.currPos.y;
    }

    // Pie derecho (+right)
    this.rayOriginScratch.x = this.currPos.x + rightX * footSpacing;
    this.rayOriginScratch.y = originY;
    this.rayOriginScratch.z = this.currPos.z + rightZ * footSpacing;
    const hitR = physics.castRay(this.rayOriginScratch, this.rayDirDown, maxDist, undefined, this.groundRayLayers);
    if (hitR) {
      out.right.hit = true;
      out.right.position.x = hitR.position.x;
      out.right.position.y = hitR.position.y;
      out.right.position.z = hitR.position.z;
      out.right.normal.x = hitR.normal.x;
      out.right.normal.y = hitR.normal.y;
      out.right.normal.z = hitR.normal.z;
      out.right.groundY = hitR.position.y;
    } else {
      out.right.hit = false;
      out.right.position.x = this.rayOriginScratch.x;
      out.right.position.y = this.currPos.y;
      out.right.position.z = this.rayOriginScratch.z;
      out.right.normal.x = 0;
      out.right.normal.y = 1;
      out.right.normal.z = 0;
      out.right.groundY = this.currPos.y;
    }

    return out;
  }

  /**
   * Destruye CharacterVirtual y sus settings/filtros propios ANTES de `physics.dispose()`.
   */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const Jolt = this.Jolt;

    Jolt.destroy(this.character);
    Jolt.destroy(this.extendedSettings);
    Jolt.destroy(this.characterSettings);
    Jolt.destroy(this.supportingPlane);
    Jolt.destroy(this.scratchGravity);
    Jolt.destroy(this.scratchVec);
    Jolt.destroy(this.scratchQuat);
    Jolt.destroy(this.scratchRVec);
  }
}
