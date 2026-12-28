/**
 * Wrapper RAII determinista sobre jolt-physics@1.1.2 (single-threaded).
 * CERO dependencias de DOM ni Three.js: funciona de forma idéntica en Node.js y navegador.
 *
 * Guardrails empíricos aplicados:
 *  1. Nunca retener BodyID/RVec3/Vec3/Quat devueltos por slots estáticos WebIDL:
 *     copiar indexAndSeq (uint32) y extraer componentes escalares inmediatamente.
 *  2. mUserData truncado a 32 bits: almacenar únicamente entityId entero denso (>>> 0).
 *  3. RotatedTranslatedShapeSettings / etc. reciben ShapeSettings, nunca Shape.
 *  4. SENSOR excluido de NON_MOVING para evitar contactos masivos contra terreno.
 *  5. Vectores y filtros scratch pre-alocados fuera del bucle de simulación 60 Hz.
 *  6. Orden estricto de destrucción: constraints -> bodies -> listeners/scratch -> JoltInterface -> JoltSettings.
 */
import type JoltTypes from 'jolt-physics';
import { loadJolt, type JoltModule } from './initJolt';
import {
  BROAD_PHASE_LAYER_COUNT,
  BroadPhaseLayer,
  DEFAULT_GRAVITY,
  LAYER_COUNT,
  Layer,
  type BodyCommonOptions,
  type CharacterHelpers,
  type ContactEvent,
  type HingeDoorHandle,
  type HingeDoorOptions,
  type MotionTypeOption,
  type PhysicsBodyHandle,
  type PhysicsWorldOptions,
  type QuatLike,
  type RayHit,
  type StaticMeshData,
  type Vec3Like,
} from './types';

interface BodyRecord {
  handle: PhysicsBodyHandle;
  bodyID: JoltTypes.BodyID;
  inWorld: boolean;
  isStaticMeshOrHF: boolean;
}

interface ConstraintRecord {
  ptr: number;
  constraint: JoltTypes.TwoBodyConstraint;
}

/** Matriz de colisión oficial para las 7 capas del juego. */
const COLLISION_PAIRS: ReadonlyArray<readonly [Layer, Layer]> = [
  // NON_MOVING: colisiona con todo salvo sí mismo y SENSOR
  [Layer.NON_MOVING, Layer.MOVING],
  [Layer.NON_MOVING, Layer.PLAYER],
  [Layer.NON_MOVING, Layer.ENEMY],
  [Layer.NON_MOVING, Layer.PROJECTILE],
  [Layer.NON_MOVING, Layer.VEHICLE],

  // MOVING: colisiona con dinámicos y sensores
  [Layer.MOVING, Layer.MOVING],
  [Layer.MOVING, Layer.PLAYER],
  [Layer.MOVING, Layer.ENEMY],
  [Layer.MOVING, Layer.PROJECTILE],
  [Layer.MOVING, Layer.VEHICLE],
  [Layer.MOVING, Layer.SENSOR],

  // PLAYER: colisiona con entorno, enemigos, vehículos y sensores (evita autohit proyectil jugador)
  [Layer.PLAYER, Layer.ENEMY],
  [Layer.PLAYER, Layer.VEHICLE],
  [Layer.PLAYER, Layer.SENSOR],

  // ENEMY: colisiona con todo
  [Layer.ENEMY, Layer.ENEMY],
  [Layer.ENEMY, Layer.PROJECTILE],
  [Layer.ENEMY, Layer.VEHICLE],
  [Layer.ENEMY, Layer.SENSOR],

  // PROJECTILE: colisiona con vehículos (además de NON_MOVING, MOVING, ENEMY)
  [Layer.PROJECTILE, Layer.VEHICLE],

  // VEHICLE: colisiona con sensores (y ya con todo lo anterior)
  [Layer.VEHICLE, Layer.SENSOR],
];

function createLayerTables(Jolt: JoltModule) {
  const bpInterface = new Jolt.BroadPhaseLayerInterfaceTable(LAYER_COUNT, BROAD_PHASE_LAYER_COUNT);
  const bpStatic = new Jolt.BroadPhaseLayer(BroadPhaseLayer.BP_STATIC);
  const bpDynamic = new Jolt.BroadPhaseLayer(BroadPhaseLayer.BP_DYNAMIC);

  bpInterface.MapObjectToBroadPhaseLayer(Layer.NON_MOVING, bpStatic);
  bpInterface.MapObjectToBroadPhaseLayer(Layer.MOVING, bpDynamic);
  bpInterface.MapObjectToBroadPhaseLayer(Layer.PLAYER, bpDynamic);
  bpInterface.MapObjectToBroadPhaseLayer(Layer.ENEMY, bpDynamic);
  bpInterface.MapObjectToBroadPhaseLayer(Layer.PROJECTILE, bpDynamic);
  bpInterface.MapObjectToBroadPhaseLayer(Layer.VEHICLE, bpDynamic);
  bpInterface.MapObjectToBroadPhaseLayer(Layer.SENSOR, bpDynamic);

  Jolt.destroy(bpStatic);
  Jolt.destroy(bpDynamic);

  const objectPairFilter = new Jolt.ObjectLayerPairFilterTable(LAYER_COUNT);
  for (const [a, b] of COLLISION_PAIRS) {
    objectPairFilter.EnableCollision(a, b);
  }

  const objectVsBPFilter = new Jolt.ObjectVsBroadPhaseLayerFilterTable(
    bpInterface,
    BROAD_PHASE_LAYER_COUNT,
    objectPairFilter,
    LAYER_COUNT,
  );

  return { bpInterface, objectPairFilter, objectVsBPFilter };
}

function toMotionType(Jolt: JoltModule, motion: MotionTypeOption): JoltTypes.EMotionType {
  switch (motion) {
    case 'static':
      return Jolt.EMotionType_Static;
    case 'kinematic':
      return Jolt.EMotionType_Kinematic;
    case 'dynamic':
      return Jolt.EMotionType_Dynamic;
  }
}

export class PhysicsWorld {
  public readonly Jolt: JoltModule;
  public readonly isDebug: boolean;

  private readonly joltInterface: JoltTypes.JoltInterface;
  private readonly joltSettings: JoltTypes.JoltSettings;
  private readonly physicsSystem: JoltTypes.PhysicsSystem;
  private readonly bodyInterface: JoltTypes.BodyInterface;
  private readonly bodyLockNoLock: JoltTypes.BodyLockInterfaceNoLock;
  private readonly narrowPhaseQuery: JoltTypes.NarrowPhaseQuery;
  private readonly broadPhaseQuery: JoltTypes.BroadPhaseQuery;
  private readonly tempAllocator: JoltTypes.TempAllocator;

  private readonly objectPairFilter: JoltTypes.ObjectLayerPairFilterTable;
  private readonly objectVsBPFilter: JoltTypes.ObjectVsBroadPhaseLayerFilterTable;

  // Seguimiento seguro de cuerpos y constraints
  private readonly bodiesByIndexSeq = new Map<number, BodyRecord>();
  private readonly bodiesById = new Map<number, BodyRecord>();
  private readonly constraints = new Map<number, ConstraintRecord>();
  private readonly heightFieldKeys = new Map<string, PhysicsBodyHandle>();
  private nextHandleId = 1;
  private disposed = false;

  // Objetos scratch reutilizables (cero allocaciones en bucle 60 Hz)
  private readonly scratchVec3: JoltTypes.Vec3;
  private readonly scratchVec3B: JoltTypes.Vec3;
  private readonly scratchVec3C: JoltTypes.Vec3;
  private readonly scratchRVec3: JoltTypes.RVec3;
  private readonly scratchQuat: JoltTypes.Quat;
  private readonly scratchRay: JoltTypes.RRayCast;
  private readonly scratchRaySettings: JoltTypes.RayCastSettings;
  private readonly scratchRayCollector: JoltTypes.CastRayClosestHitCollisionCollector;
  private readonly scratchBPFilterAll: JoltTypes.BroadPhaseLayerFilter;
  private readonly scratchObjFilterAll: JoltTypes.ObjectLayerFilter;
  private readonly scratchBodyFilterAll: JoltTypes.BodyFilter;
  private readonly scratchShapeFilterAll: JoltTypes.ShapeFilter;
  private readonly scratchGravityVec: JoltTypes.Vec3;

  // Filtros dinámicos cacheados para raycasts/overlaps
  private readonly customObjFilter: JoltTypes.ObjectLayerFilterJS;
  private activeLayerMask: number = 0xffffffff;
  private readonly customBodyFilter: JoltTypes.BodyFilterJS;
  private activeIgnoreBodyIndexSeq: number = -1;
  private readonly overlapCollector: JoltTypes.CollideShapeBodyCollectorJS;
  private overlapResults: number[] = [];

  // Cola de eventos de contacto (opcional)
  private contactListener: JoltTypes.ContactListenerJS | null = null;
  private readonly pendingContactEvents: ContactEvent[] = [];

  // Track de gravedad JS para boyancia y helpers
  private gravity: Vec3Like;

  // Helpers para CharacterVirtual (M3)
  private readonly charBPFilters = new Map<Layer, JoltTypes.DefaultBroadPhaseLayerFilter>();
  private readonly charObjFilters = new Map<Layer, JoltTypes.DefaultObjectLayerFilter>();

  private constructor(Jolt: JoltModule, isDebug: boolean, options: PhysicsWorldOptions) {
    this.Jolt = Jolt;
    this.isDebug = isDebug;
    this.gravity = options.gravity
      ? { x: options.gravity.x, y: options.gravity.y, z: options.gravity.z }
      : { x: 0, y: DEFAULT_GRAVITY, z: 0 };

    const { bpInterface, objectPairFilter, objectVsBPFilter } = createLayerTables(Jolt);
    this.objectPairFilter = objectPairFilter;
    this.objectVsBPFilter = objectVsBPFilter;

    this.joltSettings = new Jolt.JoltSettings();
    this.joltSettings.mMaxBodies = options.maxBodies ?? 8192;
    this.joltSettings.mMaxBodyPairs = options.maxBodyPairs ?? 8192;
    this.joltSettings.mMaxContactConstraints = options.maxContactConstraints ?? 4096;
    this.joltSettings.mBroadPhaseLayerInterface = bpInterface;
    this.joltSettings.mObjectVsBroadPhaseLayerFilter = objectVsBPFilter;
    this.joltSettings.mObjectLayerPairFilter = objectPairFilter;

    this.joltInterface = new Jolt.JoltInterface(this.joltSettings);
    this.physicsSystem = this.joltInterface.GetPhysicsSystem();
    this.bodyInterface = this.physicsSystem.GetBodyInterface();
    this.bodyLockNoLock = this.physicsSystem.GetBodyLockInterfaceNoLock();
    this.narrowPhaseQuery = this.physicsSystem.GetNarrowPhaseQuery();
    this.broadPhaseQuery = this.physicsSystem.GetBroadPhaseQuery();
    this.tempAllocator = this.joltInterface.GetTempAllocator();

    // Scratch allocations
    this.scratchVec3 = new Jolt.Vec3(0, 0, 0);
    this.scratchVec3B = new Jolt.Vec3(0, 0, 0);
    this.scratchVec3C = new Jolt.Vec3(0, 0, 0);
    this.scratchRVec3 = new Jolt.RVec3(0, 0, 0);
    this.scratchQuat = new Jolt.Quat(0, 0, 0, 1);
    this.scratchRay = new Jolt.RRayCast();
    this.scratchRaySettings = new Jolt.RayCastSettings();
    this.scratchRayCollector = new Jolt.CastRayClosestHitCollisionCollector();
    this.scratchBPFilterAll = new Jolt.BroadPhaseLayerFilter();
    this.scratchObjFilterAll = new Jolt.ObjectLayerFilter();
    this.scratchBodyFilterAll = new Jolt.BodyFilter();
    this.scratchShapeFilterAll = new Jolt.ShapeFilter();
    this.scratchGravityVec = new Jolt.Vec3(this.gravity.x, this.gravity.y, this.gravity.z);

    this.physicsSystem.SetGravity(this.scratchGravityVec);

    // Filtro dinámico de capas por máscara de bits
    this.customObjFilter = new Jolt.ObjectLayerFilterJS();
    this.customObjFilter.ShouldCollide = (inLayer: number): boolean => {
      return (this.activeLayerMask & (1 << inLayer)) !== 0;
    };

    // Filtro dinámico para ignorar un cuerpo específico (ej. jugador en raycasts)
    this.customBodyFilter = new Jolt.BodyFilterJS();
    this.customBodyFilter.ShouldCollide = (inBodyID: number): boolean => {
      if (this.activeIgnoreBodyIndexSeq < 0) return true;
      const bid = Jolt.wrapPointer(inBodyID, Jolt.BodyID);
      return bid.GetIndexAndSequenceNumber() !== this.activeIgnoreBodyIndexSeq;
    };
    this.customBodyFilter.ShouldCollideLocked = (): boolean => true;

    // Colector reutilizable para overlapSphere
    this.overlapCollector = new Jolt.CollideShapeBodyCollectorJS();
    this.overlapCollector.Reset = (): void => {
      // No-op: reiniciamos el array JS antes de cada consulta.
    };
    this.overlapCollector.AddHit = (inResult: number): void => {
      const bid = Jolt.wrapPointer(inResult, Jolt.BodyID);
      const indexAndSeq = bid.GetIndexAndSequenceNumber();
      const rec = this.bodiesByIndexSeq.get(indexAndSeq);
      if (rec) {
        this.overlapResults.push(rec.handle.entityId);
      }
    };

    if (options.enableContactEvents) {
      this.installContactListener();
    }
  }

  static async create(options: PhysicsWorldOptions = {}): Promise<PhysicsWorld> {
    const Jolt = await loadJolt({
      debug: options.debug,
      wasmBinary: options.wasmBinary,
    });
    return new PhysicsWorld(Jolt, Boolean(options.debug), options);
  }

  private assertNotDisposed(): void {
    if (this.disposed) {
      throw new Error('PhysicsWorld ya fue destruido (dispose).');
    }
  }

  private installContactListener(): void {
    const Jolt = this.Jolt;
    const listener = new Jolt.ContactListenerJS();
    listener.OnContactValidate = (): number => {
      return Jolt.ValidateResult_AcceptAllContactsForThisBodyPair;
    };
    listener.OnContactAdded = (inBody1: number, inBody2: number): void => {
      // NUNCA modificar cuerpos ni llamar AddForce/RemoveBody dentro de este callback.
      const b1 = Jolt.wrapPointer(inBody1, Jolt.Body);
      const b2 = Jolt.wrapPointer(inBody2, Jolt.Body);
      const seq1 = b1.GetID().GetIndexAndSequenceNumber();
      const seq2 = b2.GetID().GetIndexAndSequenceNumber();
      const rec1 = this.bodiesByIndexSeq.get(seq1);
      const rec2 = this.bodiesByIndexSeq.get(seq2);
      this.pendingContactEvents.push({
        type: 'added',
        entityIdA: rec1 ? rec1.handle.entityId : b1.GetUserData() >>> 0,
        entityIdB: rec2 ? rec2.handle.entityId : b2.GetUserData() >>> 0,
        bodyIndexAndSeqA: seq1,
        bodyIndexAndSeqB: seq2,
      });
    };
    listener.OnContactPersisted = (): void => {};
    listener.OnContactRemoved = (inSubShapePair: number): void => {
      const pair = Jolt.wrapPointer(inSubShapePair, Jolt.SubShapeIDPair);
      const seq1 = pair.GetBody1ID().GetIndexAndSequenceNumber();
      const seq2 = pair.GetBody2ID().GetIndexAndSequenceNumber();
      const rec1 = this.bodiesByIndexSeq.get(seq1);
      const rec2 = this.bodiesByIndexSeq.get(seq2);
      if (rec1 && rec2) {
        this.pendingContactEvents.push({
          type: 'removed',
          entityIdA: rec1.handle.entityId,
          entityIdB: rec2.handle.entityId,
          bodyIndexAndSeqA: seq1,
          bodyIndexAndSeqB: seq2,
        });
      }
    };
    this.physicsSystem.SetContactListener(listener);
    this.contactListener = listener;
  }

  /** Drena la cola segura de eventos de contacto acumulados durante step(). */
  drainContactEvents(): ContactEvent[] {
    if (this.pendingContactEvents.length === 0) return [];
    const copy = this.pendingContactEvents.slice();
    this.pendingContactEvents.length = 0;
    return copy;
  }

  private getOwnedBodyID(handle: PhysicsBodyHandle): JoltTypes.BodyID {
    const rec = this.bodiesByIndexSeq.get(handle.indexAndSeq);
    if (!rec) {
      throw new Error(`BodyID no registrado o ya destruido (entityId=${handle.entityId}).`);
    }
    return rec.bodyID;
  }

  private layerMaskToBits(layerMask?: number[]): number {
    if (!layerMask || layerMask.length === 0) return 0xffffffff;
    let bits = 0;
    for (let i = 0; i < layerMask.length; i++) {
      bits |= 1 << layerMask[i];
    }
    return bits;
  }

  private registerBody(
    indexAndSeq: number,
    entityId: number,
    layer: Layer,
    motionType: MotionTypeOption,
    isSensor: boolean,
    inWorld: boolean,
    isStaticMeshOrHF = false,
  ): PhysicsBodyHandle {
    const handle: PhysicsBodyHandle = {
      id: this.nextHandleId++,
      indexAndSeq: indexAndSeq >>> 0,
      entityId: entityId >>> 0,
      layer,
      motionType,
      isSensor,
    };
    const bodyID = new this.Jolt.BodyID(handle.indexAndSeq);
    const record: BodyRecord = { handle, bodyID, inWorld, isStaticMeshOrHF };
    this.bodiesByIndexSeq.set(handle.indexAndSeq, record);
    this.bodiesById.set(handle.id, record);
    return handle;
  }

  private createBodyFromShape(
    shape: JoltTypes.Shape,
    opts: BodyCommonOptions,
    defaultMotion: MotionTypeOption,
    defaultLayer: Layer,
    isStaticMeshOrHF = false,
  ): PhysicsBodyHandle {
    const Jolt = this.Jolt;
    const motionType = opts.motionType ?? defaultMotion;
    const layer = opts.layer ?? defaultLayer;
    const pos = opts.position ?? { x: 0, y: 0, z: 0 };
    const rot = opts.rotation ?? { x: 0, y: 0, z: 0, w: 1 };
    const isSensor = opts.isSensor ?? false;
    const entityId = opts.entityId >>> 0;
    const addToWorld = opts.addToWorld !== false;

    this.scratchRVec3.Set(pos.x, pos.y, pos.z);
    this.scratchQuat.Set(rot.x, rot.y, rot.z, rot.w);

    const bcs = new Jolt.BodyCreationSettings(
      shape,
      this.scratchRVec3,
      this.scratchQuat,
      toMotionType(Jolt, motionType),
      layer,
    );

    bcs.mUserData = entityId;
    bcs.mIsSensor = isSensor;
    if (opts.friction !== undefined) bcs.mFriction = opts.friction;
    if (opts.restitution !== undefined) bcs.mRestitution = opts.restitution;
    if (opts.linearDamping !== undefined) bcs.mLinearDamping = opts.linearDamping;
    if (opts.angularDamping !== undefined) bcs.mAngularDamping = opts.angularDamping;
    if (opts.gravityFactor !== undefined) bcs.mGravityFactor = opts.gravityFactor;
    if (opts.allowSleeping !== undefined) bcs.mAllowSleeping = opts.allowSleeping;
    if (opts.linearCast) bcs.mMotionQuality = Jolt.EMotionQuality_LinearCast;

    if (opts.mass !== undefined && motionType === 'dynamic') {
      bcs.mOverrideMassProperties = Jolt.EOverrideMassProperties_CalculateInertia;
      bcs.mMassPropertiesOverride.mMass = opts.mass;
    }

    let indexAndSeq: number;
    if (addToWorld) {
      const activation =
        motionType === 'static' ? Jolt.EActivation_DontActivate : Jolt.EActivation_Activate;
      // Copiar INMEDIATAMENTE el uint32 del slot estático devuelto por CreateAndAddBody.
      const tmpID = this.bodyInterface.CreateAndAddBody(bcs, activation);
      indexAndSeq = tmpID.GetIndexAndSequenceNumber() >>> 0;
    } else {
      const body = this.bodyInterface.CreateBody(bcs);
      if (Jolt.getPointer(body) === 0) {
        Jolt.destroy(bcs);
        throw new Error('Jolt CreateBody devolvió puntero nulo (¿maxBodies alcanzado?).');
      }
      indexAndSeq = body.GetID().GetIndexAndSequenceNumber() >>> 0;
    }

    Jolt.destroy(bcs);
    return this.registerBody(indexAndSeq, entityId, layer, motionType, isSensor, addToWorld, isStaticMeshOrHF);
  }

  private createBodyFromShapeSettings(
    shapeSettings: JoltTypes.ShapeSettings,
    opts: BodyCommonOptions,
    defaultMotion: MotionTypeOption,
    defaultLayer: Layer,
    isStaticMeshOrHF = false,
  ): PhysicsBodyHandle {
    const Jolt = this.Jolt;
    const shapeResult = shapeSettings.Create();
    if (shapeResult.HasError()) {
      const err = shapeResult.GetError().c_str();
      Jolt.destroy(shapeSettings);
      throw new Error(`Error al crear Shape de Jolt: ${err}`);
    }
    const shape = shapeResult.Get();
    const handle = this.createBodyFromShape(shape, opts, defaultMotion, defaultLayer, isStaticMeshOrHF);
    Jolt.destroy(shapeSettings);
    return handle;
  }

  // ---------------------------------------------------------------------------
  // Simulación
  // ---------------------------------------------------------------------------

  step(fixedDt: number, collisionSteps = 1): void {
    this.assertNotDisposed();
    this.joltInterface.Step(fixedDt, collisionSteps);
  }

  optimizeBroadPhase(): void {
    this.assertNotDisposed();
    this.physicsSystem.OptimizeBroadPhase();
  }

  setGravity(gravity: Vec3Like): void {
    this.assertNotDisposed();
    this.gravity = { x: gravity.x, y: gravity.y, z: gravity.z };
    this.scratchGravityVec.Set(gravity.x, gravity.y, gravity.z);
    this.physicsSystem.SetGravity(this.scratchGravityVec);
  }

  getGravity(): Vec3Like {
    return { x: this.gravity.x, y: this.gravity.y, z: this.gravity.z };
  }

  getBodyCount(): number {
    if (this.disposed) return 0;
    return this.physicsSystem.GetNumBodies();
  }

  getFreeMemory(): number {
    const JoltAny = this.Jolt.JoltInterface as unknown as {
      prototype: { sGetFreeMemory(): number };
    };
    return JoltAny.prototype.sGetFreeMemory();
  }

  getTrackedBodyCount(): number {
    return this.bodiesByIndexSeq.size;
  }

  getInWorldBodyCount(): number {
    let count = 0;
    for (const rec of this.bodiesByIndexSeq.values()) {
      if (rec.inWorld) count++;
    }
    return count;
  }

  hasBody(handle: PhysicsBodyHandle): boolean {
    if (this.disposed) return false;
    return this.bodiesByIndexSeq.has(handle.indexAndSeq);
  }

  private assertPositiveFinite(value: number, label: string): void {
    if (!Number.isFinite(value) || value <= 0) {
      throw new Error(`Parámetro físico inválido (${label}): debe ser finito y > 0.`);
    }
  }

  private assertFiniteVec3(v: Vec3Like, label: string): void {
    if (!Number.isFinite(v.x) || !Number.isFinite(v.y) || !Number.isFinite(v.z)) {
      throw new Error(`Vector físico inválido (${label}): todos los componentes deben ser finitos.`);
    }
  }

  private pruneHeightFieldKey(indexAndSeq: number): void {
    for (const [key, h] of this.heightFieldKeys.entries()) {
      if (h.indexAndSeq === indexAndSeq) {
        this.heightFieldKeys.delete(key);
        break;
      }
    }
  }

  getBodyHandleByEntityId(entityId: number): PhysicsBodyHandle | undefined {
    const target = entityId >>> 0;
    for (const rec of this.bodiesByIndexSeq.values()) {
      if (rec.handle.entityId === target) return rec.handle;
    }
    return undefined;
  }

  // ---------------------------------------------------------------------------
  // Creación de cuerpos y geometrías
  // ---------------------------------------------------------------------------

  createHeightField(
    chunkKey: string,
    samples: Float32Array,
    sampleCount: number,
    cellSize: number,
    offset: Vec3Like,
    entityId: number,
    addToWorld = true,
  ): PhysicsBodyHandle {
    this.assertNotDisposed();
    if (samples.length !== sampleCount * sampleCount) {
      throw new Error(
        `HeightField ${chunkKey}: se esperaban ${sampleCount * sampleCount} muestras, recibidas ${samples.length}.`,
      );
    }

    const Jolt = this.Jolt;
    const hfSettings = new Jolt.HeightFieldShapeSettings();
    hfSettings.mOffset.Set(offset.x, offset.y, offset.z);
    hfSettings.mScale.Set(cellSize, 1.0, cellSize);
    hfSettings.mSampleCount = sampleCount;
    hfSettings.mBlockSize = 2;

    const total = sampleCount * sampleCount;
    hfSettings.mHeightSamples.resize(total);
    // Copia directa a HEAPF32 sin overhead de push_back()
    const heapOffset = Jolt.getPointer(hfSettings.mHeightSamples.data()) >>> 2;
    Jolt.HEAPF32.set(samples, heapOffset);

    const handle = this.createBodyFromShapeSettings(
      hfSettings,
      {
        entityId,
        layer: Layer.NON_MOVING,
        motionType: 'static',
        friction: 0.78,
        restitution: 0.05,
        addToWorld,
      },
      'static',
      Layer.NON_MOVING,
      true,
    );
    this.heightFieldKeys.set(chunkKey, handle);
    return handle;
  }

  createBox(halfExtents: Vec3Like, opts: BodyCommonOptions): PhysicsBodyHandle {
    this.assertNotDisposed();
    this.assertPositiveFinite(halfExtents.x, 'box.x');
    this.assertPositiveFinite(halfExtents.y, 'box.y');
    this.assertPositiveFinite(halfExtents.z, 'box.z');
    const Jolt = this.Jolt;
    this.scratchVec3.Set(halfExtents.x, halfExtents.y, halfExtents.z);
    const settings = new Jolt.BoxShapeSettings(this.scratchVec3, 0.02);
    return this.createBodyFromShapeSettings(settings, opts, 'dynamic', Layer.MOVING);
  }

  createSphere(radius: number, opts: BodyCommonOptions): PhysicsBodyHandle {
    this.assertNotDisposed();
    this.assertPositiveFinite(radius, 'sphere.radius');
    const settings = new this.Jolt.SphereShapeSettings(radius);
    return this.createBodyFromShapeSettings(settings, opts, 'dynamic', Layer.MOVING);
  }

  createCapsule(halfHeight: number, radius: number, opts: BodyCommonOptions): PhysicsBodyHandle {
    this.assertNotDisposed();
    this.assertPositiveFinite(halfHeight, 'capsule.halfHeight');
    this.assertPositiveFinite(radius, 'capsule.radius');
    const settings = new this.Jolt.CapsuleShapeSettings(halfHeight, radius);
    return this.createBodyFromShapeSettings(settings, opts, 'dynamic', Layer.MOVING);
  }

  createCylinder(halfHeight: number, radius: number, opts: BodyCommonOptions): PhysicsBodyHandle {
    this.assertNotDisposed();
    this.assertPositiveFinite(halfHeight, 'cylinder.halfHeight');
    this.assertPositiveFinite(radius, 'cylinder.radius');
    const settings = new this.Jolt.CylinderShapeSettings(halfHeight, radius, 0.02);
    return this.createBodyFromShapeSettings(settings, opts, 'dynamic', Layer.MOVING);
  }

  createStaticMesh(data: StaticMeshData): PhysicsBodyHandle {
    this.assertNotDisposed();
    const Jolt = this.Jolt;
    const vertices = new Jolt.VertexList();
    const vertexCount = data.vertices.length / 3;
    vertices.reserve(vertexCount);
    const tmpF3 = new Jolt.Float3(0, 0, 0);
    for (let i = 0; i < data.vertices.length; i += 3) {
      tmpF3.x = data.vertices[i];
      tmpF3.y = data.vertices[i + 1];
      tmpF3.z = data.vertices[i + 2];
      vertices.push_back(tmpF3);
    }
    Jolt.destroy(tmpF3);

    const triangles = new Jolt.IndexedTriangleList();
    const triCount = data.indices.length / 3;
    triangles.reserve(triCount);
    const tmpTri = new Jolt.IndexedTriangle(0, 0, 0, 0);
    for (let i = 0; i < data.indices.length; i += 3) {
      tmpTri.set_mIdx(0, data.indices[i]);
      tmpTri.set_mIdx(1, data.indices[i + 1]);
      tmpTri.set_mIdx(2, data.indices[i + 2]);
      triangles.push_back(tmpTri);
    }
    Jolt.destroy(tmpTri);

    const materials = new Jolt.PhysicsMaterialList();
    const meshSettings = new Jolt.MeshShapeSettings(vertices, triangles, materials);
    meshSettings.Sanitize();

    const handle = this.createBodyFromShapeSettings(
      meshSettings,
      {
        entityId: data.entityId,
        layer: data.layer ?? Layer.NON_MOVING,
        motionType: 'static',
        position: data.position,
        rotation: data.rotation,
        friction: data.friction ?? 0.7,
        restitution: data.restitution ?? 0.05,
        addToWorld: data.addToWorld,
      },
      'static',
      Layer.NON_MOVING,
      true,
    );

    Jolt.destroy(vertices);
    Jolt.destroy(triangles);
    Jolt.destroy(materials);
    return handle;
  }

  /**
   * Crea un volumen sensor esférico (mIsSensor = true) en Layer.SENSOR.
   * Excluido de colisiones contra NON_MOVING para evitar contactos innecesarios con el terreno.
   */
  createSensorSphere(pos: Vec3Like, radius: number, entityId: number): PhysicsBodyHandle {
    this.assertNotDisposed();
    const settings = new this.Jolt.SphereShapeSettings(radius);
    return this.createBodyFromShapeSettings(
      settings,
      {
        entityId,
        position: pos,
        layer: Layer.SENSOR,
        motionType: 'static',
        isSensor: true,
        allowSleeping: false,
      },
      'static',
      Layer.SENSOR,
    );
  }

  /**
   * Crea una puerta articulada con bisagra física real (`HingeConstraintSettings`).
   * Anclada al cuerpo fijo mundial (`sGetFixedToWorldBody`) para máxima estabilidad.
   */
  createHingeDoor(options: HingeDoorOptions): HingeDoorHandle {
    this.assertNotDisposed();
    const Jolt = this.Jolt;
    const halfX = options.size.x * 0.5;
    const halfY = options.size.y * 0.5;
    const halfZ = options.size.z * 0.5;

    const body = this.createBox(
      { x: halfX, y: halfY, z: halfZ },
      {
        entityId: options.entityId,
        position: options.position,
        rotation: options.rotation,
        layer: options.layer ?? Layer.MOVING,
        motionType: 'dynamic',
        mass: options.mass ?? 40,
        friction: options.friction ?? 0.5,
        restitution: options.restitution ?? 0.05,
        allowSleeping: true,
      },
    );

    const pivot = options.pivot ?? {
      x: options.position.x - halfX,
      y: options.position.y,
      z: options.position.z,
    };

    const hingeSettings = new Jolt.HingeConstraintSettings();
    hingeSettings.mSpace = Jolt.EConstraintSpace_WorldSpace;
    hingeSettings.mPoint1.Set(pivot.x, pivot.y, pivot.z);
    hingeSettings.mPoint2.Set(pivot.x, pivot.y, pivot.z);
    hingeSettings.mHingeAxis1.Set(0, 1, 0);
    hingeSettings.mHingeAxis2.Set(0, 1, 0);
    hingeSettings.mNormalAxis1.Set(1, 0, 0);
    hingeSettings.mNormalAxis2.Set(1, 0, 0);
    hingeSettings.mLimitsMin = options.limitsMin ?? -Math.PI * 0.5;
    hingeSettings.mLimitsMax = options.limitsMax ?? Math.PI * 0.5;
    hingeSettings.mMaxFrictionTorque = options.maxFrictionTorque ?? 1.5;

    const fixedBodyID = Jolt.JoltInterface.prototype.sGetFixedToWorldBody().GetID();
    const doorID = new Jolt.BodyID(body.indexAndSeq);
    const constraint = this.bodyInterface.CreateConstraint(hingeSettings, fixedBodyID, doorID);
    const ptr = Jolt.getPointer(constraint);

    this.physicsSystem.AddConstraint(constraint);
    this.constraints.set(ptr, { ptr, constraint });

    Jolt.destroy(doorID);
    Jolt.destroy(hingeSettings);

    return { body, constraintPtr: ptr };
  }

  /** Devuelve el ángulo actual (radianes) de una puerta con bisagra. */
  getHingeAngle(constraintPtr: number): number {
    const rec = this.constraints.get(constraintPtr);
    if (!rec) return 0;
    const hinge = this.Jolt.castObject(rec.constraint, this.Jolt.HingeConstraint);
    return hinge.GetCurrentAngle();
  }

  removeConstraint(constraintPtr: number): void {
    const rec = this.constraints.get(constraintPtr);
    if (!rec) return;
    this.physicsSystem.RemoveConstraint(rec.constraint);
    this.constraints.delete(constraintPtr);
  }

  // ---------------------------------------------------------------------------
  // Streaming por lotes con ArrayBodyID
  // ---------------------------------------------------------------------------

  addBodiesBatch(handles: PhysicsBodyHandle[], activate = false): void {
    this.assertNotDisposed();
    if (handles.length === 0) return;

    const Jolt = this.Jolt;
    const arr = new Jolt.ArrayBodyID();
    const toAdd: BodyRecord[] = [];

    for (let i = 0; i < handles.length; i++) {
      const rec = this.bodiesByIndexSeq.get(handles[i].indexAndSeq);
      if (!rec || rec.inWorld) continue;
      arr.push_back(rec.bodyID);
      toAdd.push(rec);
    }

    if (toAdd.length > 0) {
      const addState = this.bodyInterface.AddBodiesPrepare(arr.data(), toAdd.length);
      this.bodyInterface.AddBodiesFinalize(
        arr.data(),
        toAdd.length,
        addState,
        activate ? Jolt.EActivation_Activate : Jolt.EActivation_DontActivate,
      );
      for (let i = 0; i < toAdd.length; i++) {
        toAdd[i].inWorld = true;
      }
    }

    Jolt.destroy(arr);
  }

  removeAndDestroyBodiesBatch(handles: PhysicsBodyHandle[]): void {
    if (this.disposed || handles.length === 0) return;

    const Jolt = this.Jolt;
    const removeArr = new Jolt.ArrayBodyID();
    const destroyArr = new Jolt.ArrayBodyID();
    const destroyedIDs: JoltTypes.BodyID[] = [];
    let removeCount = 0;
    let destroyCount = 0;

    for (let i = 0; i < handles.length; i++) {
      const rec = this.bodiesByIndexSeq.get(handles[i].indexAndSeq);
      if (!rec) continue;
      if (rec.inWorld) {
        removeArr.push_back(rec.bodyID);
        removeCount++;
      }
      destroyArr.push_back(rec.bodyID);
      destroyCount++;
      destroyedIDs.push(rec.bodyID);

      if (rec.isStaticMeshOrHF) {
        this.pruneHeightFieldKey(rec.handle.indexAndSeq);
      }
      this.bodiesByIndexSeq.delete(rec.handle.indexAndSeq);
      this.bodiesById.delete(rec.handle.id);
    }

    if (removeCount > 0) {
      this.bodyInterface.RemoveBodies(removeArr.data(), removeCount);
    }
    if (destroyCount > 0) {
      this.bodyInterface.DestroyBodies(destroyArr.data(), destroyCount);
    }

    for (let i = 0; i < destroyedIDs.length; i++) {
      Jolt.destroy(destroyedIDs[i]);
    }
    Jolt.destroy(removeArr);
    Jolt.destroy(destroyArr);
  }

  removeAndDestroyBody(handle: PhysicsBodyHandle): void {
    if (this.disposed) return;
    const rec = this.bodiesByIndexSeq.get(handle.indexAndSeq);
    if (!rec) return;

    if (rec.inWorld) {
      this.bodyInterface.RemoveBody(rec.bodyID);
    }
    this.bodyInterface.DestroyBody(rec.bodyID);
    this.Jolt.destroy(rec.bodyID);
    if (rec.isStaticMeshOrHF) {
      this.pruneHeightFieldKey(rec.handle.indexAndSeq);
    }
    this.bodiesByIndexSeq.delete(rec.handle.indexAndSeq);
    this.bodiesById.delete(rec.handle.id);
  }

  // ---------------------------------------------------------------------------
  // Consultas espaciales
  // ---------------------------------------------------------------------------

  /**
   * Raycast de impacto más cercano vía NarrowPhaseQuery.CastRay.
   * Devuelve `null` si no impacta nada.
   */
  castRay(
    origin: Vec3Like,
    direction: Vec3Like,
    maxDist: number,
    ignoreBodyIndexAndSeq?: number,
    layerMask?: number[],
  ): RayHit | null {
    this.assertNotDisposed();
    if (
      !Number.isFinite(origin.x) ||
      !Number.isFinite(origin.y) ||
      !Number.isFinite(origin.z) ||
      !Number.isFinite(direction.x) ||
      !Number.isFinite(direction.y) ||
      !Number.isFinite(direction.z) ||
      !Number.isFinite(maxDist)
    ) {
      return null;
    }
    const len = Math.hypot(direction.x, direction.y, direction.z);
    if (len <= 1e-8 || maxDist <= 0) return null;

    const nx = direction.x / len;
    const ny = direction.y / len;
    const nz = direction.z / len;

    this.scratchRay.mOrigin.Set(origin.x, origin.y, origin.z);
    this.scratchRay.mDirection.Set(nx * maxDist, ny * maxDist, nz * maxDist);

    this.scratchRayCollector.Reset();

    const useLayerMask = layerMask && layerMask.length > 0;
    const objFilter = useLayerMask ? this.customObjFilter : this.scratchObjFilterAll;
    if (useLayerMask) {
      this.activeLayerMask = this.layerMaskToBits(layerMask);
    }

    const useIgnore = ignoreBodyIndexAndSeq !== undefined;
    const bodyFilter = useIgnore ? this.customBodyFilter : this.scratchBodyFilterAll;
    this.activeIgnoreBodyIndexSeq = useIgnore ? ignoreBodyIndexAndSeq : -1;

    this.narrowPhaseQuery.CastRay(
      this.scratchRay,
      this.scratchRaySettings,
      this.scratchRayCollector,
      this.scratchBPFilterAll,
      objFilter,
      bodyFilter,
      this.scratchShapeFilterAll,
    );

    if (!this.scratchRayCollector.HadHit()) return null;

    const hit = this.scratchRayCollector.mHit;
    const hitSeq = hit.mBodyID.GetIndexAndSequenceNumber() >>> 0;
    const fraction = hit.mFraction;
    const distance = fraction * maxDist;
    const hx = origin.x + nx * distance;
    const hy = origin.y + ny * distance;
    const hz = origin.z + nz * distance;

    // Normal de superficie real obtenida del TransformedShape del cuerpo impactado.
    let normalX = 0;
    let normalY = 1;
    let normalZ = 0;
    const rec = this.bodiesByIndexSeq.get(hitSeq);
    if (rec) {
      const body = this.bodyLockNoLock.TryGetBody(rec.bodyID);
      if (this.Jolt.getPointer(body) !== 0) {
        this.scratchRVec3.Set(hx, hy, hz);
        const n = body.GetTransformedShape().GetWorldSpaceSurfaceNormal(hit.mSubShapeID2, this.scratchRVec3);
        normalX = n.GetX();
        normalY = n.GetY();
        normalZ = n.GetZ();
      }
    }

    return {
      bodyId: rec ? rec.handle.id : 0,
      indexAndSeq: hitSeq,
      entityId: rec ? rec.handle.entityId : 0,
      layer: rec ? rec.handle.layer : Layer.NON_MOVING,
      fraction,
      distance,
      position: { x: hx, y: hy, z: hz },
      normal: { x: normalX, y: normalY, z: normalZ },
    };
  }

  /** Devuelve los entityId de cuerpos cuyos bounds intersectan la esfera dada. */
  overlapSphere(center: Vec3Like, radius: number, layerMask?: number[]): number[] {
    this.assertNotDisposed();
    if (
      !Number.isFinite(center.x) ||
      !Number.isFinite(center.y) ||
      !Number.isFinite(center.z) ||
      !Number.isFinite(radius) ||
      radius <= 0
    ) {
      return [];
    }
    this.overlapResults = [];
    this.scratchVec3.Set(center.x, center.y, center.z);

    const useLayerMask = layerMask && layerMask.length > 0;
    const objFilter = useLayerMask ? this.customObjFilter : this.scratchObjFilterAll;
    if (useLayerMask) {
      this.activeLayerMask = this.layerMaskToBits(layerMask);
    }

    this.broadPhaseQuery.CollideSphere(
      this.scratchVec3,
      radius,
      this.overlapCollector,
      this.scratchBPFilterAll,
      objFilter,
    );

    return this.overlapResults.slice();
  }

  // ---------------------------------------------------------------------------
  // Lectura / escritura de estado y fuerzas (cero allocaciones)
  // ---------------------------------------------------------------------------

  getBodyPose(handle: PhysicsBodyHandle, outPos: Vec3Like, outQuat?: QuatLike): void {
    const id = this.getOwnedBodyID(handle);
    const p = this.bodyInterface.GetPosition(id);
    outPos.x = p.GetX();
    outPos.y = p.GetY();
    outPos.z = p.GetZ();
    if (outQuat) {
      const q = this.bodyInterface.GetRotation(id);
      outQuat.x = q.GetX();
      outQuat.y = q.GetY();
      outQuat.z = q.GetZ();
      outQuat.w = q.GetW();
    }
  }

  setBodyPose(handle: PhysicsBodyHandle, pos: Vec3Like, quat: QuatLike, activate = true): void {
    this.assertFiniteVec3(pos, 'setBodyPose.pos');
    const id = this.getOwnedBodyID(handle);
    this.scratchRVec3.Set(pos.x, pos.y, pos.z);
    this.scratchQuat.Set(quat.x, quat.y, quat.z, quat.w);
    this.bodyInterface.SetPositionAndRotation(
      id,
      this.scratchRVec3,
      this.scratchQuat,
      activate ? this.Jolt.EActivation_Activate : this.Jolt.EActivation_DontActivate,
    );
  }

  getLinearVelocity(handle: PhysicsBodyHandle, outVel: Vec3Like): void {
    const id = this.getOwnedBodyID(handle);
    const v = this.bodyInterface.GetLinearVelocity(id);
    outVel.x = v.GetX();
    outVel.y = v.GetY();
    outVel.z = v.GetZ();
  }

  setLinearVelocity(handle: PhysicsBodyHandle, vel: Vec3Like): void {
    this.assertFiniteVec3(vel, 'setLinearVelocity');
    const id = this.getOwnedBodyID(handle);
    this.scratchVec3.Set(vel.x, vel.y, vel.z);
    this.bodyInterface.SetLinearVelocity(id, this.scratchVec3);
  }

  applyImpulse(handle: PhysicsBodyHandle, impulse: Vec3Like, point?: Vec3Like): void {
    this.assertFiniteVec3(impulse, 'applyImpulse');
    if (point) this.assertFiniteVec3(point, 'applyImpulse.point');
    const id = this.getOwnedBodyID(handle);
    this.scratchVec3.Set(impulse.x, impulse.y, impulse.z);
    if (point) {
      this.scratchRVec3.Set(point.x, point.y, point.z);
      this.bodyInterface.AddImpulse(id, this.scratchVec3, this.scratchRVec3);
    } else {
      this.bodyInterface.AddImpulse(id, this.scratchVec3);
    }
  }

  applyForce(handle: PhysicsBodyHandle, force: Vec3Like, point?: Vec3Like): void {
    this.assertFiniteVec3(force, 'applyForce');
    if (point) this.assertFiniteVec3(point, 'applyForce.point');
    const id = this.getOwnedBodyID(handle);
    this.scratchVec3.Set(force.x, force.y, force.z);
    if (point) {
      this.scratchRVec3.Set(point.x, point.y, point.z);
      this.bodyInterface.AddForce(id, this.scratchVec3, this.scratchRVec3, this.Jolt.EActivation_Activate);
    } else {
      this.bodyInterface.AddForce(id, this.scratchVec3, this.Jolt.EActivation_Activate);
    }
  }

  applyTorque(handle: PhysicsBodyHandle, torque: Vec3Like): void {
    this.assertFiniteVec3(torque, 'applyTorque');
    const id = this.getOwnedBodyID(handle);
    this.scratchVec3.Set(torque.x, torque.y, torque.z);
    this.bodyInterface.AddTorque(id, this.scratchVec3, this.Jolt.EActivation_Activate);
  }

  applyBuoyancyImpulse(
    handle: PhysicsBodyHandle,
    surfacePoint: Vec3Like,
    surfaceNormal: Vec3Like,
    buoyancy: number,
    linearDrag: number,
    angularDrag: number,
    fluidVelocity: Vec3Like,
    dt: number,
  ): boolean {
    const id = this.getOwnedBodyID(handle);
    this.scratchRVec3.Set(surfacePoint.x, surfacePoint.y, surfacePoint.z);
    this.scratchVec3.Set(surfaceNormal.x, surfaceNormal.y, surfaceNormal.z);
    this.scratchVec3B.Set(fluidVelocity.x, fluidVelocity.y, fluidVelocity.z);
    this.scratchVec3C.Set(this.gravity.x, this.gravity.y, this.gravity.z);
    return this.bodyInterface.ApplyBuoyancyImpulse(
      id,
      this.scratchRVec3,
      this.scratchVec3,
      buoyancy,
      linearDrag,
      angularDrag,
      this.scratchVec3B,
      this.scratchVec3C,
      dt,
    );
  }

  setGravityFactor(handle: PhysicsBodyHandle, factor: number): void {
    if (!Number.isFinite(factor)) return;
    const id = this.getOwnedBodyID(handle);
    this.bodyInterface.SetGravityFactor(id, factor);
    this.bodyInterface.ActivateBody(id);
  }

  moveKinematic(handle: PhysicsBodyHandle, targetPos: Vec3Like, targetQuat: QuatLike, dt: number): void {
    const id = this.getOwnedBodyID(handle);
    this.scratchRVec3.Set(targetPos.x, targetPos.y, targetPos.z);
    this.scratchQuat.Set(targetQuat.x, targetQuat.y, targetQuat.z, targetQuat.w);
    this.bodyInterface.MoveKinematic(id, this.scratchRVec3, this.scratchQuat, dt);
  }

  activateBody(handle: PhysicsBodyHandle): void {
    const id = this.getOwnedBodyID(handle);
    this.bodyInterface.ActivateBody(id);
  }

  /**
   * Expone referencias internas necesarias para que M3 construya CharacterVirtual
   * dentro del mismo PhysicsSystem y respete el ciclo de vida.
   */
  exposeCharacterHelpers(): CharacterHelpers {
    this.assertNotDisposed();
    const Jolt = this.Jolt;
    return {
      jolt: Jolt,
      physicsSystem: this.physicsSystem,
      tempAllocator: this.tempAllocator,
      broadPhaseLayerFilter: (layer: Layer) => {
        let f = this.charBPFilters.get(layer);
        if (!f) {
          f = new Jolt.DefaultBroadPhaseLayerFilter(this.objectVsBPFilter, layer);
          this.charBPFilters.set(layer, f);
        }
        return f;
      },
      objectLayerFilter: (layer: Layer) => {
        let f = this.charObjFilters.get(layer);
        if (!f) {
          f = new Jolt.DefaultObjectLayerFilter(this.objectPairFilter, layer);
          this.charObjFilters.set(layer, f);
        }
        return f;
      },
      bodyFilter: this.scratchBodyFilterAll,
      shapeFilter: this.scratchShapeFilterAll,
      getBodyInterface: () => this.bodyInterface,
      createOwnedBodyID: (indexAndSeq: number) => new Jolt.BodyID(indexAndSeq),
    };
  }

  /** Acceso controlado para PhysicsDebug (lectura de ShapeGetTriangles o DebugRendererJS). */
  getInternalForDebug(): {
    physicsSystem: JoltTypes.PhysicsSystem;
    bodyLockNoLock: JoltTypes.BodyLockInterfaceNoLock;
    bodies: ReadonlyArray<PhysicsBodyHandle>;
  } {
    const list: PhysicsBodyHandle[] = [];
    for (const rec of this.bodiesByIndexSeq.values()) {
      if (rec.inWorld && !rec.isStaticMeshOrHF) {
        list.push(rec.handle);
      }
    }
    return {
      physicsSystem: this.physicsSystem,
      bodyLockNoLock: this.bodyLockNoLock,
      bodies: list,
    };
  }

  /**
   * Destrucción estricta y segura sin fugas de memoria WASM:
   * 1. Constraints
   * 2. Bodies
   * 3. Listeners, filtros y objetos scratch
   * 4. JoltInterface
   * 5. JoltSettings + tablas de capas
   */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const Jolt = this.Jolt;

    // 1. Remover constraints
    for (const rec of this.constraints.values()) {
      this.physicsSystem.RemoveConstraint(rec.constraint);
    }
    this.constraints.clear();

    // 2. Remover y destruir todos los cuerpos rastreados
    if (this.bodiesByIndexSeq.size > 0) {
      const removeArr = new Jolt.ArrayBodyID();
      const destroyArr = new Jolt.ArrayBodyID();
      let removeCount = 0;
      let destroyCount = 0;

      for (const rec of this.bodiesByIndexSeq.values()) {
        if (rec.inWorld) {
          removeArr.push_back(rec.bodyID);
          removeCount++;
        }
        destroyArr.push_back(rec.bodyID);
        destroyCount++;
      }

      if (removeCount > 0) {
        this.bodyInterface.RemoveBodies(removeArr.data(), removeCount);
      }
      if (destroyCount > 0) {
        this.bodyInterface.DestroyBodies(destroyArr.data(), destroyCount);
      }

      for (const rec of this.bodiesByIndexSeq.values()) {
        Jolt.destroy(rec.bodyID);
      }

      Jolt.destroy(removeArr);
      Jolt.destroy(destroyArr);
      this.bodiesByIndexSeq.clear();
      this.bodiesById.clear();
      this.heightFieldKeys.clear();
    }

    // 3. Listeners, filtros cacheados y objetos scratch
    if (this.contactListener) {
      this.physicsSystem.SetContactListener(null as unknown as typeof this.contactListener);
      Jolt.destroy(this.contactListener);
      this.contactListener = null;
    }
    for (const f of this.charBPFilters.values()) Jolt.destroy(f);
    this.charBPFilters.clear();
    for (const f of this.charObjFilters.values()) Jolt.destroy(f);
    this.charObjFilters.clear();

    Jolt.destroy(this.overlapCollector);
    Jolt.destroy(this.customBodyFilter);
    Jolt.destroy(this.customObjFilter);
    Jolt.destroy(this.scratchGravityVec);
    Jolt.destroy(this.scratchShapeFilterAll);
    Jolt.destroy(this.scratchBodyFilterAll);
    Jolt.destroy(this.scratchObjFilterAll);
    Jolt.destroy(this.scratchBPFilterAll);
    Jolt.destroy(this.scratchRayCollector);
    Jolt.destroy(this.scratchRaySettings);
    Jolt.destroy(this.scratchRay);
    Jolt.destroy(this.scratchQuat);
    Jolt.destroy(this.scratchRVec3);
    Jolt.destroy(this.scratchVec3C);
    Jolt.destroy(this.scratchVec3B);
    Jolt.destroy(this.scratchVec3);

    // 4. JoltInterface (propietario de PhysicsSystem y TempAllocator)
    Jolt.destroy(this.joltInterface);

    // 5. JoltSettings (propietario de las tablas de capas en jolt-physics@1.1.2)
    Jolt.destroy(this.joltSettings);
  }
}
