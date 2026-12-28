/**
 * Coordinador principal de entidades M3 para UMBRAL NEXUS.
 * Integra:
 * - `PlayerController` (Jolt `CharacterVirtual`) + `PlayerVisual` (rig articulado + Foot IK + capa Verlet)
 * - `GoblinHorde` (`THREE.InstancedMesh` + Animation LOD)
 * - `MagicalBeasts` (Lobos Rúnicos + Arácnidos Cristalinos)
 * - `StarDragon` (*Valdrik* — aleteo asimétrico + banking + cola FABRIK)
 * - `UFOFleet` (PID hover + banking + rayo tractor real sobre cuerpos Jolt)
 */
import * as THREE from 'three';
import { AnimLODScheduler, type AttackFrameData } from '../animation';
import type { PhysicsWorld, Vec3Like } from '../physics';
import { GoblinHorde } from './GoblinHorde';
import { MagicalBeasts } from './MagicalBeasts';
import { PlayerController, type PlayerControllerConfig } from './PlayerController';
import { PlayerVisual, type PlayerVisualState } from './PlayerVisual';
import { StarDragon } from './StarDragon';
import { UFOFleet } from './UFOCraft';
import type {
  DynamicPropRefLike,
  EntityCounts,
  EntityLabFlags,
  EntityTargetable,
  PlayerInputState,
  WeaponVisualId,
  ZeroGZoneInfo,
} from './types';

export interface EntityManagerOptions {
  playerConfig?: PlayerControllerConfig;
  labFlags?: Partial<EntityLabFlags>;
  dynamicProps?: DynamicPropRefLike[];
  zeroGZone?: ZeroGZoneInfo;
}

export class EntityManager {
  public readonly group = new THREE.Group();
  public readonly playerController: PlayerController;
  public readonly playerVisual: PlayerVisual;
  public readonly goblinHorde: GoblinHorde;
  public readonly magicalBeasts: MagicalBeasts;
  public readonly starDragon: StarDragon;
  public readonly ufoFleet: UFOFleet;
  public readonly lodScheduler = new AnimLODScheduler();

  private readonly physics: PhysicsWorld;
  private readonly zeroGZone: ZeroGZoneInfo | null;
  private readonly labFlags: EntityLabFlags;

  private readonly targetablesCache: EntityTargetable[] = [];
  private readonly playerPosScratch: Vec3Like = { x: 0, y: 0, z: 0 };
  private readonly playerVelScratch: Vec3Like = { x: 0, y: 0, z: 0 };
  private readonly visualStateScratch: PlayerVisualState;

  constructor(
    scene: THREE.Scene,
    physics: PhysicsWorld,
    options: EntityManagerOptions = {},
  ) {
    this.physics = physics;
    this.zeroGZone = options.zeroGZone ?? null;
    this.labFlags = {
      footIK: options.labFlags?.footIK ?? true,
      hitstop: options.labFlags?.hitstop ?? true,
      debugPhysics: options.labFlags?.debugPhysics ?? false,
      animLOD: options.labFlags?.animLOD ?? true,
      ufoPID: options.labFlags?.ufoPID ?? true,
    };

    this.group.name = 'umbral_entities';
    scene.add(this.group);

    this.playerController = new PlayerController(physics, options.playerConfig);
    this.playerVisual = new PlayerVisual();
    this.goblinHorde = new GoblinHorde(3000);
    this.magicalBeasts = new MagicalBeasts(4000);
    this.starDragon = new StarDragon(5000);
    this.ufoFleet = new UFOFleet(physics, 6000);

    if (options.dynamicProps) {
      this.ufoFleet.setDynamicProps(options.dynamicProps);
    }

    // Añadir rigs y capa Verlet (en espacio de mundo) al grupo
    this.group.add(
      this.playerVisual.root,
      this.playerVisual.getCapeMesh(),
      this.goblinHorde.group,
      this.magicalBeasts.group,
      this.starDragon.group,
      this.ufoFleet.group,
    );

    const startPos = this.playerController.getPosition(this.playerPosScratch);
    this.playerVisual.resetCape(startPos, this.playerController.getYaw());

    // Poblar caché uniforme de entidades objetivo para M4
    this.targetablesCache.push(
      ...this.goblinHorde.goblins,
      ...this.magicalBeasts.beasts,
      this.starDragon.entity,
      ...this.ufoFleet.entities,
    );

    this.visualStateScratch = {
      position: this.playerPosScratch,
      velocity: this.playerVelScratch,
      yaw: 0,
      grounded: true,
      crouching: false,
      dodging: false,
      sprinting: false,
      zeroG: false,
      landingImpact: 0,
      footIKTargets: this.playerController.getFootIKTargets(physics),
      footIKEnabled: this.labFlags.footIK,
      hitstopEnabled: this.labFlags.hitstop,
    };
  }

  registerDynamicProps(props: DynamicPropRefLike[]): void {
    this.ufoFleet.setDynamicProps(props);
  }

  setLabFlags(flags: Partial<EntityLabFlags>): void {
    if (flags.footIK !== undefined) this.labFlags.footIK = flags.footIK;
    if (flags.hitstop !== undefined) this.labFlags.hitstop = flags.hitstop;
    if (flags.debugPhysics !== undefined) this.labFlags.debugPhysics = flags.debugPhysics;
    if (flags.animLOD !== undefined) this.labFlags.animLOD = flags.animLOD;
    if (flags.ufoPID !== undefined) this.labFlags.ufoPID = flags.ufoPID;
  }

  getLabFlags(): EntityLabFlags {
    return { ...this.labFlags };
  }

  setHitstop(duration: number): void {
    this.playerVisual.triggerHitstop(duration);
  }

  setWeapon(weapon: WeaponVisualId): void {
    this.playerVisual.setWeapon(weapon);
  }

  setStealthActive(active: boolean): void {
    this.playerVisual.setStealthActive(active);
  }

  triggerAttack(attack: AttackFrameData, force = false): boolean {
    return this.playerVisual.triggerAttack(attack, force);
  }

  getEntityCounts(): EntityCounts {
    let aliveGoblins = 0;
    for (let i = 0; i < this.goblinHorde.goblins.length; i++) {
      if (this.goblinHorde.goblins[i].alive) aliveGoblins++;
    }
    let aliveBeasts = 0;
    for (let i = 0; i < this.magicalBeasts.beasts.length; i++) {
      if (this.magicalBeasts.beasts[i].alive) aliveBeasts++;
    }
    let aliveUfos = 0;
    for (let i = 0; i < this.ufoFleet.entities.length; i++) {
      if (this.ufoFleet.entities[i].alive) aliveUfos++;
    }
    return {
      goblins: aliveGoblins,
      beasts: aliveBeasts,
      ufos: aliveUfos,
      dragons: this.starDragon.entity.alive ? 1 : 0,
    };
  }

  /** Devuelve el listado uniforme de todas las entidades percibibles/atacables para M4. */
  getTargetables(): EntityTargetable[] {
    return this.targetablesCache;
  }

  /** Guarda la pose previa del jugador antes del paso físico fijo. */
  snapshotPrevPoses(): void {
    this.playerController.snapshotPrevPose();
  }

  /** Paso de física fija (llamar dentro del acumulador FIXED_DT = 1/60). */
  stepPhysics(fixedDt: number, input: PlayerInputState): void {
    // Detectar si el jugador está dentro del volumen de gravedad cero / baja-G
    if (this.zeroGZone) {
      this.playerController.getPosition(this.playerPosScratch);
      const dx = this.playerPosScratch.x - this.zeroGZone.center.x;
      const dy = this.playerPosScratch.y - this.zeroGZone.center.y;
      const dz = this.playerPosScratch.z - this.zeroGZone.center.z;
      const inZeroG =
        dx * dx + dy * dy + dz * dz <= this.zeroGZone.radius * this.zeroGZone.radius;
      this.playerController.setZeroGActive(inZeroG, this.zeroGZone.gravityFactor);
    }

    this.playerController.update(fixedDt, input);
    this.ufoFleet.stepTractorBeams();
  }

  /** Actualización visual interpolada (llamar una vez por frame de render). */
  updateVisuals(visualDt: number, alpha: number, time: number, cameraPos: THREE.Vector3): void {
    this.lodScheduler.beginFrame();

    // Actualizar jugador con posición interpolada y raycasts reales para Foot IK
    this.playerController.getInterpolatedPosition(alpha, this.playerPosScratch);
    this.playerController.getVelocity(this.playerVelScratch);

    const vs = this.visualStateScratch;
    vs.yaw = this.playerController.getYaw();
    vs.grounded = this.playerController.isGrounded();
    vs.crouching = this.playerController.isCrouching();
    vs.dodging = this.playerController.isDodging();
    vs.sprinting = this.playerController.isSprinting();
    vs.zeroG = this.playerController.isZeroGActive();
    vs.landingImpact = this.playerController.consumeLandingImpact();
    vs.footIKEnabled = this.labFlags.footIK;
    vs.hitstopEnabled = this.labFlags.hitstop;
    vs.footIKTargets = this.playerController.getFootIKTargets(this.physics);

    this.playerVisual.update(visualDt, time, vs);

    // Actualizar fauna, horda, dragón y flota OVNI
    this.goblinHorde.update(visualDt, time, cameraPos, this.lodScheduler, this.labFlags.animLOD);
    this.magicalBeasts.update(visualDt, time, cameraPos, this.lodScheduler, this.labFlags.animLOD);
    this.starDragon.update(visualDt, time);
    this.ufoFleet.update(visualDt, time, this.labFlags.ufoPID);
  }

  /** Conveniencia combinada para loops simples o pruebas. */
  update(
    fixedDt: number,
    visualDt: number,
    time: number,
    cameraPos: THREE.Vector3,
    input: PlayerInputState,
  ): void {
    this.snapshotPrevPoses();
    this.stepPhysics(fixedDt, input);
    this.updateVisuals(visualDt, 1.0, time, cameraPos);
  }

  reset(): void {
    this.goblinHorde.reset();
    this.magicalBeasts.reset();
    this.starDragon.reset();
    this.ufoFleet.reset();
    this.playerVisual.setStealthActive(false);
    this.playerVisual.setWeapon('espada_runica');
    this.lodScheduler.beginFrame();
  }

  /**
   * Limpieza estricta: llamar SIEMPRE ANTES de `physics.dispose()`.
   */
  dispose(): void {
    this.playerController.dispose();
    this.playerVisual.dispose();
    this.goblinHorde.dispose();
    this.magicalBeasts.dispose();
    this.starDragon.dispose();
    this.ufoFleet.dispose();
    this.group.removeFromParent();
  }
}
