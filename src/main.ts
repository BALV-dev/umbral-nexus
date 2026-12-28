/**
 * UMBRAL NEXUS — Crónicas de la Fractura
 * Integración completa M5:
 * - Jolt Physics 1.1.2 WASM (single-threaded wasm-compat)
 * - OpenWorld (5 biomas, lago plasma boyancia, burbuja 0G, puerta HingeConstraint)
 * - EntityManager (CharacterVirtual + Foot IK + Verlet + Duendes InstancedMesh + Bestias + Dragón FABRIK + Flota OVNI PID)
 * - SurvivalSystem, WeaponsSystem, PowersSystem, CraftingAndQuests, SaveSystem
 * - FactionAI + ManipulationSystem (LOS CastRay, HFSM por facción, diálogos, engaño)
 * - GameUI española (Inicio, HUD, Minimapa, Códice 6 pestañas, Lab Animación 3D, Crafteo, Diálogo, Pausa, Finales)
 */
import * as THREE from 'three';
import './ui/styles.css';
import {
  DEFAULT_ATTACK_FRAMES,
  type AttackFrameData,
} from './animation';
import {
  DIALOGUE_OFFERS,
  FactionAI,
  ManipulationSystem,
  createAIAgent,
  type AIAgent,
  type ActorSnapshot,
} from './ai';
import { EntityManager, type EntityTargetable, type PlayerInputState } from './entities';
import {
  CraftingAndQuests,
  POWER_CONFIG,
  PowersSystem,
  SaveSystem,
  SurvivalSystem,
  WEAPON_FRAME_DATA,
  WeaponsSystem,
  type PowerId,
  type ResourceId,
  type SaveData,
  type WeaponId,
} from './gameplay';
import { FIXED_DT, MAX_FRAME_DT, PhysicsWorld, type Vec3Like } from './physics';
import {
  GameUI,
  type ContextPrompt,
  type GameSceneState,
  type HUDAlert,
  type LabFlagsState,
  type MinimapEntityDot,
  type QualityTier,
} from './ui';
import {
  OpenWorld,
  ZERO_G_ZONE_RADIUS,
  getBiomeAt,
  getTerrainHeight,
  type WorldLandmark,
} from './world';

export interface UmbralDebugState {
  scene: GameSceneState;
  biome: string;
  playerPos: [number, number, number];
  playerVel: [number, number, number];
  groundState: number;
  hp: number;
  maxHp: number;
  stamina: number;
  energy: number;
  supplies: number;
  corruption: number;
  activeWeapon: string;
  activePower: string;
  score: number;
  relicsFound: number;
  totalRelics: number;
  bodyCount: number;
  joltFreeMem: number;
  entityCounts: { goblins: number; beasts: number; ufos: number; dragons: number };
  drawCalls: number;
  triangles: number;
  fps: number;
  aiStateSummary: Record<string, number>;
  manipulation: { trust: number; deceptionAlerts: number; activeIllusion: boolean };
  labFlags: LabFlagsState;
}

export interface UmbralDebugAPI {
  ready: boolean;
  getState(): UmbralDebugState;
  getLandmarks(): WorldLandmark[];
  setLabFlag(flag: string, value: boolean | string): void;
  getConsoleErrorCount(): number;
}

declare global {
  interface Window {
    __UMBRAL_DEBUG__?: UmbralDebugAPI;
  }
}

let consoleErrorCount = 0;
const origConsoleError = console.error.bind(console);
console.error = (...args: unknown[]) => {
  consoleErrorCount++;
  origConsoleError(...args);
};
window.addEventListener('error', () => {
  consoleErrorCount++;
});
window.addEventListener('unhandledrejection', () => {
  consoleErrorCount++;
});

interface ResourceNode {
  id: string;
  resourceId: ResourceId;
  label: string;
  position: THREE.Vector3;
  collected: boolean;
  respawnTimer: number;
  mesh: THREE.Mesh;
}

interface RelicVisual {
  questId: string;
  group: THREE.Group;
  orb: THREE.Mesh;
  ring: THREE.Mesh;
  beam: THREE.Mesh;
}

interface ShockwaveVfx {
  mesh: THREE.Mesh;
  age: number;
  duration: number;
  maxRadius: number;
}

interface NPCEncounterAnchor {
  offerId: string;
  name: string;
  position: THREE.Vector3;
  marker: THREE.Group;
}

const RESOURCE_COLORS: Record<ResourceId, number> = {
  esencia_feérica: 0x34d399,
  plasma_xenón: 0x38e8ff,
  hongo_vespero: 0xa3e635,
  fragmento_rúnico: 0xf4c95d,
  núcleo_gravitatorio: 0xc084fc,
};

const RESOURCE_LABELS: Record<ResourceId, string> = {
  esencia_feérica: 'Esencia Feérica',
  plasma_xenón: 'Plasma Xenón',
  hongo_vespero: 'Hongo Véspero',
  fragmento_rúnico: 'Fragmento Rúnico',
  núcleo_gravitatorio: 'Núcleo Gravitatorio',
};

const PLAYER_ENTITY_ID = 1001;

function mapGroundStateToNumber(state: string | number): number {
  if (typeof state === 'number') return state;
  const s = state.toLowerCase();
  if (s.includes('onground')) return 0;
  if (s.includes('onsteep')) return 1;
  if (s.includes('notsupported')) return 2;
  return 3;
}

function mapGroundStateLabel(stateNum: number, zeroG: boolean): string {
  if (zeroG) return 'Gravedad 0';
  if (stateNum === 0) return 'En suelo';
  if (stateNum === 1) return 'Pendiente';
  return 'En el aire';
}

function mapWeaponToAttackFrames(weaponId: WeaponId): AttackFrameData {
  if (weaponId === 'baculo_astral') return DEFAULT_ATTACK_FRAMES.baculo_astral;
  if (weaponId === 'blaster_xenon') return DEFAULT_ATTACK_FRAMES.blaster_xenon;
  return DEFAULT_ATTACK_FRAMES.espada_runica_1;
}

async function bootstrap(): Promise<void> {
  const appEl = document.getElementById('app') ?? document.body;
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
  const loadingOverlay = document.getElementById('loading-overlay');
  const loadingStatus = document.getElementById('loading-status');

  const labFlags: LabFlagsState = {
    footIK: true,
    hitstop: true,
    debugPhysics: false,
    animLOD: true,
    ufoPID: true,
    quality: 'medium',
  };
  document.documentElement.dataset.quality = labFlags.quality;

  let sceneState: GameSceneState = 'start';
  let pausedByModal = false;
  let forceRender = true;
  let wasOpaqueModalOpen = false;
  let fps = 60;
  let elapsedTime = 0;

  // Alertas toast para el feed de Manipulación e IA
  let nextAlertId = 1;
  const alerts: HUDAlert[] = [];
  const pushAlert = (text: string, tone: HUDAlert['tone'] = 'info'): void => {
    alerts.push({ id: nextAlertId++, text, tone });
    if (alerts.length > 6) alerts.shift();
  };

  // Estado del diálogo contextual
  let activeDialogueOfferId: string | null = null;
  let dialogueResultText: string | null = null;
  let dialogueResultAlert: string | null = null;
  let dialogueChoiceDone = false;

  // Cámara
  let cameraYaw = 0.45;
  let cameraPitch = 0.34;
  let cameraDist = 11.5;
  let startOrbitYaw = 0.36;
  let isDragging = false;
  let lastPointerX = 0;
  let lastPointerY = 0;
  let hitstopTimer = 0;
  let attackCooldown = 0;
  let screenShake = 0;

  // Renderer Three.js (optimizado para SwiftShader WebGL2)
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.2, 900);

  // Inicializar Física Jolt WASM
  if (loadingStatus) loadingStatus.textContent = 'Cargando motor Jolt Physics (WASM)...';
  const physics = await PhysicsWorld.create({ debug: false, maxBodies: 4096 });

  // Inicializar Mundo Abierto de 5 Biomas
  if (loadingStatus) loadingStatus.textContent = 'Generando 5 biomas y HeightFields...';
  const world = new OpenWorld(scene, physics, {
    initialTimeOfDay: 10.5,
    dayLengthSeconds: 240,
    quality: labFlags.quality,
  });
  world.readPosesFromPhysics();
  world.snapshotPrevPoses();

  // Inicializar Entidades M3 conectando zona 0G y dynamicProps reales!
  if (loadingStatus) loadingStatus.textContent = 'Despertando héroe, duendes, bestias y OVNIs...';
  const spawnX = 0;
  const spawnZ = 6;
  const spawnY = getTerrainHeight(spawnX, spawnZ) + 1.2;

  const entities = new EntityManager(scene, physics, {
    playerConfig: {
      position: { x: spawnX, y: spawnY, z: spawnZ },
      yaw: 0,
    },
    labFlags: {
      footIK: labFlags.footIK,
      hitstop: labFlags.hitstop,
      debugPhysics: labFlags.debugPhysics,
      animLOD: labFlags.animLOD,
      ufoPID: labFlags.ufoPID,
    },
    dynamicProps: world.dynamicProps,
    zeroGZone: {
      center: world.zeroGCenter,
      radius: ZERO_G_ZONE_RADIUS,
      gravityFactor: 0.08,
    },
  });
  // Asegurar registro explícito de props dinámicos para el rayo tractor OVNI
  entities.registerDynamicProps(world.dynamicProps);

  // Inicializar Gameplay & IA M4
  const survival = new SurvivalSystem();
  const weapons = new WeaponsSystem();
  const powers = new PowersSystem();
  const crafting = new CraftingAndQuests();
  const saveSystem = new SaveSystem(typeof window !== 'undefined' ? window.localStorage : null);
  const manipulation = new ManipulationSystem();
  const factionAI = new FactionAI();

  // Construir agentes IA sincronizados con las entidades vivas de M3
  const targetableMap = new Map<number, EntityTargetable>();
  const agentToEntity = new Map<string, EntityTargetable>();
  const aiAgents: AIAgent[] = [];
  const initAIAgents = (): void => {
    aiAgents.length = 0;
    targetableMap.clear();
    agentToEntity.clear();
    for (const ent of entities.getTargetables()) {
      targetableMap.set(ent.entityId, ent);
      const faction =
        ent.kind === 'goblin'
          ? 'duendes'
          : ent.kind === 'ovni_cosechador'
            ? 'xenon_alien'
            : ent.kind === 'dragon_estelar'
              ? 'miticos'
              : 'bestias';
      const ag = createAIAgent({
        id: ent.id,
        entityId: ent.entityId,
        faction,
        homePosition: { ...ent.position },
        position: { ...ent.position },
        hp: ent.hp,
        maxHp: ent.maxHp,
        isUFO: ent.kind === 'ovni_cosechador',
        isAirborne: ent.kind === 'ovni_cosechador' || ent.kind === 'dragon_estelar',
        sanctuaryCenter: ent.kind === 'dragon_estelar' ? { x: -105, y: 12, z: -105 } : undefined,
      });
      aiAgents.push(ag);
      agentToEntity.set(ag.id, ent);
    }
  };
  initAIAgents();

  // ==================== VFX & LANDMARKS DEL MUNDO ====================
  const vfxGroup = new THREE.Group();
  vfxGroup.name = 'umbral_vfx';
  scene.add(vfxGroup);

  const sharedGeoms: THREE.BufferGeometry[] = [];
  const sharedMats: THREE.Material[] = [];
  const trackG = <T extends THREE.BufferGeometry>(g: T): T => {
    sharedGeoms.push(g);
    return g;
  };
  const trackM = <T extends THREE.Material>(m: T): T => {
    sharedMats.push(m);
    return m;
  };

  // 1. 5 Pilares/Orbes de Reliquia brillantes
  const relicVisuals: RelicVisual[] = [];
  const relicOrbGeom = trackG(new THREE.OctahedronGeometry(0.85, 0));
  const relicRingGeom = trackG(new THREE.TorusGeometry(1.45, 0.08, 8, 24));
  const relicBeamGeom = trackG(new THREE.CylinderGeometry(0.28, 0.65, 38, 12, 1, true));
  const relicOrbMat = trackM(
    new THREE.MeshStandardMaterial({
      color: 0xffde7a,
      emissive: 0xf4c95d,
      emissiveIntensity: 1.6,
      metalness: 0.7,
      roughness: 0.2,
    }),
  );
  const relicRingMat = trackM(
    new THREE.MeshBasicMaterial({ color: 0x38e8ff, transparent: true, opacity: 0.72 }),
  );
  const relicBeamMat = trackM(
    new THREE.MeshBasicMaterial({
      color: 0xf4c95d,
      transparent: true,
      opacity: 0.14,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );

  for (const q of crafting.getQuests()) {
    const g = new THREE.Group();
    g.position.set(q.position.x, q.position.y, q.position.z);
    const orb = new THREE.Mesh(relicOrbGeom, relicOrbMat);
    const ring = new THREE.Mesh(relicRingGeom, relicRingMat);
    ring.rotation.x = Math.PI * 0.5;
    const beam = new THREE.Mesh(relicBeamGeom, relicBeamMat);
    beam.position.y = 19;
    g.add(orb, ring, beam);
    vfxGroup.add(g);
    relicVisuals.push({ questId: q.id, group: g, orb, ring, beam });
  }

  // 2. Nodos de recursos brillantes dispersos en los 5 biomas
  const resourceNodes: ResourceNode[] = [];
  const resGeom = trackG(new THREE.OctahedronGeometry(0.42, 0));
  const resSpecs: Array<{ x: number; z: number; res: ResourceId }> = [
    { x: -10, z: -6, res: 'esencia_feérica' },
    { x: 12, z: 10, res: 'hongo_vespero' },
    { x: 26, z: -8, res: 'fragmento_rúnico' },
    { x: -24, z: 8, res: 'esencia_feérica' },
    { x: 96, z: -98, res: 'plasma_xenón' },
    { x: 124, z: -116, res: 'plasma_xenón' },
    { x: -96, z: 92, res: 'hongo_vespero' },
    { x: -118, z: 108, res: 'fragmento_rúnico' },
    { x: -95, z: -98, res: 'fragmento_rúnico' },
    { x: 98, z: 104, res: 'núcleo_gravitatorio' },
    { x: 118, z: 100, res: 'núcleo_gravitatorio' },
    { x: 6, z: -18, res: 'núcleo_gravitatorio' },
  ];
  resSpecs.forEach((spec, idx) => {
    const mat = trackM(
      new THREE.MeshStandardMaterial({
        color: RESOURCE_COLORS[spec.res],
        emissive: RESOURCE_COLORS[spec.res],
        emissiveIntensity: 1.4,
        roughness: 0.2,
      }),
    );
    const mesh = new THREE.Mesh(resGeom, mat);
    const y = getTerrainHeight(spec.x, spec.z) + 0.75;
    mesh.position.set(spec.x, y, spec.z);
    vfxGroup.add(mesh);
    resourceNodes.push({
      id: `res_${idx}`,
      resourceId: spec.res,
      label: RESOURCE_LABELS[spec.res],
      position: new THREE.Vector3(spec.x, y, spec.z),
      collected: false,
      respawnTimer: 0,
      mesh,
    });
  });

  // 3. Anclas visuales para NPCs de Diálogo de Manipulación
  const npcAnchors: NPCEncounterAnchor[] = [];
  const npcCoords: Record<string, [number, number, number]> = {
    offer_miria_shard: [-8, -10, 0x34d399],
    offer_grizk_bridge: [-98, 92, 0xa3e635],
    offer_aetherion_equation: [104, -96, 0x38e8ff],
    offer_weaver_mirror: [102, 102, 0xd946ef],
  };
  const npcBodyGeom = trackG(new THREE.CylinderGeometry(0.32, 0.42, 1.65, 10));
  const npcHaloGeom = trackG(new THREE.TorusGeometry(0.55, 0.05, 6, 20));
  for (const offer of DIALOGUE_OFFERS) {
    const [nx, nz, col] = npcCoords[offer.id] ?? [8, -6, 0xf4c95d];
    const ny = getTerrainHeight(nx, nz);
    const grp = new THREE.Group();
    grp.position.set(nx, ny, nz);
    const mat = trackM(
      new THREE.MeshStandardMaterial({
        color: col,
        emissive: col,
        emissiveIntensity: 0.75,
        roughness: 0.3,
        metalness: 0.35,
      }),
    );
    const body = new THREE.Mesh(npcBodyGeom, mat);
    body.position.y = 0.82;
    const halo = new THREE.Mesh(
      npcHaloGeom,
      trackM(new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.85 })),
    );
    halo.rotation.x = Math.PI * 0.5;
    halo.position.y = 2.15;
    grp.add(body, halo);
    vfxGroup.add(grp);
    npcAnchors.push({
      offerId: offer.id,
      name: offer.npcName,
      position: new THREE.Vector3(nx, ny + 1, nz),
      marker: grp,
    });
  }

  // 4. Pool de esferas brillantes para proyectiles del Báculo Astral
  const projectileMeshes: THREE.Mesh[] = [];
  const projGeom = trackG(new THREE.SphereGeometry(0.3, 12, 10));
  const projMat = trackM(
    new THREE.MeshBasicMaterial({ color: 0x67f3ff }),
  );
  const ensureProjectileMeshes = (count: number): void => {
    while (projectileMeshes.length < count) {
      const m = new THREE.Mesh(projGeom, projMat);
      m.visible = false;
      vfxGroup.add(m);
      projectileMeshes.push(m);
    }
  };

  // 5. Láser Blaster Xenón con desvanecimiento
  const laserPositions = new Float32Array(6);
  const laserGeom = trackG(new THREE.BufferGeometry());
  laserGeom.setAttribute('position', new THREE.BufferAttribute(laserPositions, 3));
  const laserMat = trackM(
    new THREE.LineBasicMaterial({ color: 0x38e8ff, transparent: true, opacity: 0 }),
  );
  const laserLine = new THREE.Line(laserGeom, laserMat);
  laserLine.frustumCulled = false;
  vfxGroup.add(laserLine);
  let laserFade = 0;

  // 6. Haz de Telequinesis
  const tetherPositions = new Float32Array(6);
  const tetherGeom = trackG(new THREE.BufferGeometry());
  tetherGeom.setAttribute('position', new THREE.BufferAttribute(tetherPositions, 3));
  const tetherMat = trackM(
    new THREE.LineBasicMaterial({ color: 0xf4c95d, transparent: true, opacity: 0.9 }),
  );
  const tetherLine = new THREE.Line(tetherGeom, tetherMat);
  tetherLine.visible = false;
  tetherLine.frustumCulled = false;
  vfxGroup.add(tetherLine);

  // 7. Anillos expansivos de Onda Gravitatoria & Pulso Rúnico
  const shockwaves: ShockwaveVfx[] = [];
  const waveGeom = trackG(new THREE.TorusGeometry(1, 0.08, 8, 32));
  const spawnShockwave = (pos: Vec3Like, color: number, maxRadius: number): void => {
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.9,
    });
    const mesh = new THREE.Mesh(waveGeom, mat);
    mesh.position.set(pos.x, pos.y + 0.5, pos.z);
    mesh.rotation.x = Math.PI * 0.5;
    mesh.scale.setScalar(0.5);
    vfxGroup.add(mesh);
    shockwaves.push({ mesh, age: 0, duration: 0.65, maxRadius });
  };

  // 8. Señuelo holográfico (Velo de Ilusión)
  const decoyGroup = new THREE.Group();
  const decoyCore = new THREE.Mesh(
    trackG(new THREE.CapsuleGeometry(0.35, 0.9, 6, 12)),
    trackM(
      new THREE.MeshBasicMaterial({
        color: 0x38e8ff,
        transparent: true,
        opacity: 0.45,
        wireframe: true,
      }),
    ),
  );
  decoyCore.position.y = 0.85;
  const decoyRing = new THREE.Mesh(
    trackG(new THREE.TorusGeometry(0.8, 0.05, 6, 20)),
    trackM(new THREE.MeshBasicMaterial({ color: 0x67f3ff, transparent: true, opacity: 0.7 })),
  );
  decoyRing.rotation.x = Math.PI * 0.5;
  decoyRing.position.y = 0.15;
  decoyGroup.add(decoyCore, decoyRing);
  decoyGroup.visible = false;
  vfxGroup.add(decoyGroup);

  // ==================== UI & CALLBACKS ====================
  const resetWorldVfx = (): void => {
    laserFade = 0;
    laserLine.visible = false;
    tetherLine.visible = false;
    decoyGroup.visible = false;
    for (let i = shockwaves.length - 1; i >= 0; i--) {
      const sw = shockwaves[i];
      vfxGroup.remove(sw.mesh);
      (sw.mesh.material as THREE.Material).dispose();
    }
    shockwaves.length = 0;
    for (const m of projectileMeshes) m.visible = false;
  };

  const buildWeaponTargets = () =>
    entities.getTargetables().map((t) => ({
      entityId: t.entityId,
      position: t.position,
      hp: t.hp,
      radius: t.radius,
      height: t.height,
      isUFO: t.kind === 'ovni_cosechador',
    }));

  const applyLabFlag = (flag: keyof LabFlagsState, value: boolean | QualityTier): void => {
    if (flag === 'quality' && (value === 'low' || value === 'medium' || value === 'high')) {
      labFlags.quality = value;
      document.documentElement.dataset.quality = value;
      world.setQuality(value);
      renderer.shadowMap.enabled = value !== 'low';
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, value === 'high' ? 2 : 1.5));
    } else if (flag === 'debugPhysics' && typeof value === 'boolean') {
      labFlags.debugPhysics = value;
      world.setDebugOverlayVisible(value);
      entities.setLabFlags({ debugPhysics: value });
    } else if (flag !== 'quality' && typeof value === 'boolean') {
      labFlags[flag] = value;
      entities.setLabFlags({ [flag]: value });
    }
    forceRender = true;
  };

  const resetGame = (): void => {
    powers.reset(physics);
    weapons.reset(physics);
    resetWorldVfx();
    hitstopTimer = 0;
    attackCooldown = 0;
    screenShake = 0;
    accumulator = 0;
    aiTimer = 0;
    elapsedTime = 0;
    survival.loadSaveState({ hp: 100, stamina: 100, energy: 100, supplies: 100, corruption: 0 });
    entities.reset();
    crafting.loadSaveState({
      collectedRelicIds: [],
      inventory: {
        esencia_feérica: 1,
        plasma_xenón: 1,
        hongo_vespero: 1,
        fragmento_rúnico: 0,
        núcleo_gravitatorio: 0,
      },
      score: 0,
    });
    manipulation.loadSaveState({
      trust: 50,
      suspicion: 15,
      corruption: 0,
      debt: 0,
      deceptionAlerts: 0,
      baitBonusScore: 0,
      unlockedKnowledge: [],
      factions: {
        duendes: { faction: 'duendes', trust: 45, suspicion: 30, debt: 0, diplomacy: 'wary', truceRemainingSec: 0, knownLiesCount: 0 },
        bestias: { faction: 'bestias', trust: 20, suspicion: 40, debt: 0, diplomacy: 'hostile', truceRemainingSec: 0, knownLiesCount: 0 },
        xenon_alien: { faction: 'xenon_alien', trust: 30, suspicion: 35, debt: 0, diplomacy: 'hostile', truceRemainingSec: 0, knownLiesCount: 0 },
        miticos: { faction: 'miticos', trust: 65, suspicion: 10, debt: 0, diplomacy: 'allied', truceRemainingSec: 0, knownLiesCount: 0 },
        jugador: { faction: 'jugador', trust: 100, suspicion: 0, debt: 0, diplomacy: 'allied', truceRemainingSec: 0, knownLiesCount: 0 },
      },
    });
    entities.playerController.setZeroGActive(false, 1.0);
    entities.playerController.teleport({ x: spawnX, y: spawnY, z: spawnZ }, true);
    entities.playerController.setYaw(0);
    entities.playerVisual.resetCape({ x: spawnX, y: spawnY, z: spawnZ }, 0);
    for (const rv of relicVisuals) rv.group.visible = true;
    for (const rn of resourceNodes) {
      rn.collected = false;
      rn.respawnTimer = 0;
      rn.mesh.visible = true;
    }
    factionAI.reset();
    initAIAgents();
    activeDialogueOfferId = null;
    dialogueChoiceDone = false;
    dialogueResultText = null;
    dialogueResultAlert = null;
    alerts.length = 0;
    pushAlert('Despiertas en el Bosque Feérico. Recupera las 5 reliquias del Umbral.', 'info');
    sceneState = 'playing';
    forceRender = true;
  };

  const buildSaveData = (): SaveData => {
    const pPos = entities.playerController.getPosition();
    const s = survival.getSnapshot();
    return {
      version: 1,
      savedAt: Date.now(),
      playerPos: [pPos.x, pPos.y, pPos.z],
      activeWeapon: weapons.getActiveWeapon(),
      activePower: powers.getActivePower(),
      weaponTiers: weapons.getWeaponTiers(),
      score: crafting.getScore(),
      survival: {
        hp: s.hp,
        maxHp: s.maxHp,
        stamina: s.stamina,
        energy: s.energy,
        supplies: s.supplies,
        corruption: s.corruption,
      },
      collectedRelicIds: crafting.getCollectedRelicIds(),
      inventory: crafting.getInventory(),
      manipulation: manipulation.toSaveState(),
    };
  };

  const loadFromSave = (): boolean => {
    const data = saveSystem.load();
    if (!data || data.survival.hp <= 0) {
      pushAlert('No hay partida guardada válida.', 'warning');
      return false;
    }
    powers.reset(physics);
    weapons.reset(physics);
    resetWorldVfx();
    entities.setStealthActive(false);
    hitstopTimer = 0;
    attackCooldown = 0;
    screenShake = 0;
    accumulator = 0;
    aiTimer = 0;

    survival.loadSaveState(data.survival);
    weapons.setActiveWeapon(data.activeWeapon);
    weapons.setWeaponTiers(data.weaponTiers);
    entities.setWeapon(data.activeWeapon);
    powers.setActivePower(data.activePower);
    crafting.loadSaveState({
      collectedRelicIds: data.collectedRelicIds,
      inventory: data.inventory,
      score: data.score,
    });
    if (data.manipulation) {
      manipulation.loadSaveState(data.manipulation as Parameters<ManipulationSystem['loadSaveState']>[0]);
    }
    const loadPos = {
      x: data.playerPos[0],
      y: Math.max(getTerrainHeight(data.playerPos[0], data.playerPos[2]) + 1.0, data.playerPos[1]),
      z: data.playerPos[2],
    };
    entities.playerController.teleport(loadPos, true);
    entities.playerVisual.resetCape(loadPos, entities.playerController.getYaw());
    factionAI.reset();
    initAIAgents();
    const collected = new Set(data.collectedRelicIds);
    for (const rv of relicVisuals) rv.group.visible = !collected.has(rv.questId);
    sceneState = 'playing';
    forceRender = true;
    pushAlert('Partida cargada correctamente.', 'craft');
    return true;
  };

  const getPlayerAimDir = (): Vec3Like => {
    const dir = new THREE.Vector3(0, 0, -1);
    camera.getWorldDirection(dir);
    dir.normalize();
    return { x: dir.x, y: dir.y, z: dir.z };
  };

  const triggerWeaponAttack = (): void => {
    if (sceneState !== 'playing' || pausedByModal || activeDialogueOfferId || attackCooldown > 0) {
      return;
    }
    const wId = weapons.getActiveWeapon();
    const pPos = entities.playerController.getPosition();
    const aim = getPlayerAimDir();
    const origin: Vec3Like = { x: pPos.x, y: pPos.y + 1.05, z: pPos.z };
    const targets = buildWeaponTargets();

    const res = weapons.attack(physics, survival, origin, aim, { targets });
    if (!res.executed) {
      if (res.reason) pushAlert(res.reason, 'warning');
      return;
    }

    entities.triggerAttack(mapWeaponToAttackFrames(wId), true);
    const fdef = WEAPON_FRAME_DATA[wId];
    attackCooldown = (fdef.startupFrames + fdef.activeFrames + fdef.recoveryFrames) * FIXED_DT * 0.72;

    if (wId === 'blaster_xenon' && res.beam) {
      const attr = laserGeom.getAttribute('position') as THREE.BufferAttribute;
      attr.setXYZ(0, origin.x, origin.y, origin.z);
      attr.setXYZ(1, res.beam.end.x, res.beam.end.y, res.beam.end.z);
      attr.needsUpdate = true;
      laserFade = 1.0;
    }

    if (res.hitEntityIds.length > 0 && res.damageDealt > 0) {
      let defeated = 0;
      for (const eid of res.hitEntityIds) {
        const ent = targetableMap.get(eid);
        if (ent && ent.alive) {
          ent.applyDamage(res.damageDealt, aim);
          if (!ent.alive) {
            defeated++;
            crafting.addScore(ent.kind === 'dragon_estelar' ? 500 : ent.kind === 'ovni_cosechador' ? 200 : 80);
          }
        }
      }
      if (defeated > 0) {
        pushAlert(`¡Enemigo neutralizado! (+${defeated})`, 'craft');
      }
      if (labFlags.hitstop && res.hitstopDuration > 0) {
        hitstopTimer = Math.max(hitstopTimer, res.hitstopDuration);
        entities.setHitstop(res.hitstopDuration);
      }
      screenShake = Math.min(0.45, screenShake + 0.14);
    }
  };

  const triggerPower = (powerId: PowerId): void => {
    if (sceneState !== 'playing' || pausedByModal || activeDialogueOfferId) return;
    powers.setActivePower(powerId);
    const pPos = entities.playerController.getPosition();
    const aim = getPlayerAimDir();
    const origin: Vec3Like = { x: pPos.x, y: pPos.y + 1.1, z: pPos.z };
    const res = powers.activate(powerId, physics, survival, manipulation, origin, aim);

    if (!res.executed) {
      if (res.reason) pushAlert(res.reason, 'warning');
      return;
    }

    if (powerId === 'onda_gravitatoria') {
      spawnShockwave(pPos, 0xc084fc, 10.5);
      screenShake = 0.28;
      // Empuje visual + daño ligero a entidades cercanas
      for (const ent of entities.getTargetables()) {
        if (!ent.alive) continue;
        const dx = ent.position.x - pPos.x;
        const dz = ent.position.z - pPos.z;
        const d = Math.hypot(dx, dz);
        if (d < 10.5 && d > 0.01) {
          ent.applyKnockback({ x: dx / d, y: 0.4, z: dz / d }, 12);
          ent.applyDamage(12);
        }
      }
      pushAlert(`Onda Gravitatoria liberada (${res.affectedEntityIds.length} cuerpos afectados).`, 'info');
    } else if (powerId === 'pulso_runico') {
      spawnShockwave(pPos, 0x38e8ff, 14.5);
      const ufoTargets = entities.ufoFleet.entities.filter((u) => u.alive);
      const nearUfoIds: number[] = [];
      for (const u of ufoTargets) {
        const d = Math.hypot(u.position.x - pPos.x, u.position.z - pPos.z);
        if (d <= 28) {
          u.empStun?.(4.5);
          nearUfoIds.push(u.entityId);
        }
      }
      const stunned = factionAI.applyEmpStun(aiAgents, [...res.affectedEntityIds, ...nearUfoIds], 4.5);
      pushAlert(`Pulso Rúnico EMP: ${stunned} sistemas afectados, corrupción purificada.`, 'craft');
    } else if (powerId === 'velo_ilusion') {
      entities.setStealthActive(true);
      pushAlert('Velo de Ilusión activo: señuelo holográfico desplegado.', 'info');
    } else if (powerId === 'telequinesis') {
      if (res.grabbedEntityId != null) {
        pushAlert('Telequinesis: cuerpo capturado. Pulsa [Q] de nuevo para lanzar.', 'info');
      } else if (res.releasedEntityId != null) {
        pushAlert('Telequinesis: ¡cuerpo lanzado!', 'craft');
      }
    }
  };

  const ui = new GameUI(appEl, {
    onStartGame: () => {
      if (sceneState === 'start') {
        sceneState = 'playing';
        pushAlert('Explora el claro y sigue los haces dorados hacia las 5 reliquias.', 'info');
      }
    },
    onContinueGame: () => {
      loadFromSave();
    },
    onResumeGame: () => {
      if (sceneState === 'paused') sceneState = 'playing';
    },
    onRestartGame: () => {
      resetGame();
    },
    onPauseGame: () => {
      if (sceneState === 'playing') sceneState = 'paused';
      else if (sceneState === 'paused') sceneState = 'playing';
    },
    onSaveGame: () => {
      const ok = saveSystem.save(buildSaveData());
      pushAlert(ok ? 'Partida guardada en almacenamiento local.' : 'Error al guardar partida.', ok ? 'craft' : 'warning');
    },
    onLoadGame: () => {
      loadFromSave();
    },
    onSelectWeapon: (id) => {
      weapons.setActiveWeapon(id);
      entities.setWeapon(id);
    },
    onTriggerPower: (id) => triggerPower(id),
    onSetLabFlag: (flag, value) => applyLabFlag(flag, value),
    onSetTimeOfDay: (hours) => world.setTimeOfDay(hours),
    onCraftRecipe: (recipeId) => {
      const res = crafting.craft(recipeId, survival, weapons);
      pushAlert(res.message, res.success ? 'craft' : 'warning');
    },
    onDialogueChoice: (offerId, choiceId) => {
      const out = manipulation.applyDialogueChoice(offerId, choiceId);
      const cDelta = out.corruption - survival.getCorruption();
      if (cDelta > 0) survival.addCorruption(cDelta);
      else if (cDelta < 0) survival.purifyCorruption(-cDelta);
      dialogueChoiceDone = true;
      dialogueResultText = out.responseText;
      dialogueResultAlert = out.alertText;
      pushAlert(out.alertText, out.deceptionDetected || out.betrayalTriggered ? 'deception' : 'info');
      if (out.betrayalTriggered) {
        survival.takeDamage(8);
        pushAlert('¡La emboscada te causa 8 de daño!', 'warning');
      }
    },
    onCloseDialogue: () => {
      activeDialogueOfferId = null;
      dialogueChoiceDone = false;
      dialogueResultText = null;
      dialogueResultAlert = null;
    },
    onModalStateChange: (isBlocked) => {
      pausedByModal = isBlocked;
    },
  });

  // ==================== INPUT ====================
  const keys = new Set<string>();
  let jumpQueued = false;
  let dodgeQueued = false;

  const findNearestContext = (): { prompt: ContextPrompt | null; npcOfferId?: string; resourceNode?: ResourceNode } => {
    const p = entities.playerController.getPosition();
    for (const npc of npcAnchors) {
      const d = Math.hypot(npc.position.x - p.x, npc.position.z - p.z);
      if (d <= 6.5) {
        return {
          prompt: { key: 'G', label: `Hablar con ${npc.name}`, kind: 'dialogue' },
          npcOfferId: npc.offerId,
        };
      }
    }
    for (const rn of resourceNodes) {
      if (rn.collected) continue;
      const d = Math.hypot(rn.position.x - p.x, rn.position.z - p.z);
      if (d <= 4.2) {
        return {
          prompt: { key: 'G', label: `Recolectar ${rn.label}`, kind: 'resource' },
          resourceNode: rn,
        };
      }
    }
    return { prompt: null };
  };

  const handleInteract = (): void => {
    if (sceneState !== 'playing' || pausedByModal) return;
    if (activeDialogueOfferId) return;
    const ctx = findNearestContext();
    if (ctx.npcOfferId) {
      activeDialogueOfferId = ctx.npcOfferId;
      dialogueChoiceDone = false;
      dialogueResultText = null;
      dialogueResultAlert = null;
    } else if (ctx.resourceNode) {
      ctx.resourceNode.collected = true;
      ctx.resourceNode.respawnTimer = 60;
      ctx.resourceNode.mesh.visible = false;
      crafting.gatherResource(ctx.resourceNode.resourceId, 1);
      pushAlert(`+1 ${ctx.resourceNode.label}`, 'craft');
    } else {
      // Fallback contextual: abrir diálogo del bioma actual si no hay nodo inmediato
      const p = entities.playerController.getPosition();
      const offers = manipulation.getOffers(getBiomeAt(p.x, p.z));
      if (offers.length > 0) {
        activeDialogueOfferId = offers[0].id;
        dialogueChoiceDone = false;
        dialogueResultText = null;
        dialogueResultAlert = null;
      }
    }
  };

  window.addEventListener('keydown', (e) => {
    // Evitar repetir toggles al mantener pulsado
    const isRepeat = e.repeat;
    keys.add(e.code);

    if (e.code === 'Tab' || e.code === 'KeyC') {
      e.preventDefault();
      if (!isRepeat) ui.toggleCodex();
      return;
    }
    if (e.code === 'KeyL' && !isRepeat) {
      ui.toggleLab();
      return;
    }
    if (e.code === 'KeyK' && !isRepeat && sceneState === 'playing') {
      ui.toggleCraft();
      return;
    }
    if ((e.code === 'Escape' || e.code === 'KeyP') && !isRepeat) {
      if (ui.codexModal.getIsOpen()) {
        ui.closeCodex();
      } else if (ui.craftingDrawer.getIsOpen()) {
        ui.closeCraft();
      } else if (activeDialogueOfferId) {
        activeDialogueOfferId = null;
      } else if (sceneState === 'playing') {
        sceneState = 'paused';
      } else if (sceneState === 'paused') {
        sceneState = 'playing';
      }
      return;
    }

    if (sceneState !== 'playing' || pausedByModal || activeDialogueOfferId) return;

    if (e.code === 'Space') {
      e.preventDefault();
      jumpQueued = true;
    } else if (e.code === 'KeyZ' && !isRepeat) {
      dodgeQueued = true;
    } else if (e.code === 'Digit1') {
      weapons.setActiveWeapon('espada_runica');
      entities.setWeapon('espada_runica');
    } else if (e.code === 'Digit2') {
      weapons.setActiveWeapon('baculo_astral');
      entities.setWeapon('baculo_astral');
    } else if (e.code === 'Digit3') {
      weapons.setActiveWeapon('blaster_xenon');
      entities.setWeapon('blaster_xenon');
    } else if (e.code === 'KeyQ' && !isRepeat) {
      triggerPower('telequinesis');
    } else if (e.code === 'KeyE' && !isRepeat) {
      triggerPower('onda_gravitatoria');
    } else if (e.code === 'KeyR' && !isRepeat) {
      triggerPower('velo_ilusion');
    } else if (e.code === 'KeyF' && !isRepeat) {
      triggerPower('pulso_runico');
    } else if (e.code === 'KeyG' && !isRepeat) {
      handleInteract();
    } else if (e.code === 'KeyV' && !isRepeat) {
      if (survival.consumeSupply(15)) {
        pushAlert('Provisión consumida: +35 Vida, +40 Aguante.', 'craft');
      } else {
        pushAlert('Provisiones insuficientes.', 'warning');
      }
    } else if ((e.code === 'KeyX' || e.code === 'Enter') && !isRepeat) {
      triggerWeaponAttack();
    }
  });

  window.addEventListener('keyup', (e) => {
    keys.delete(e.code);
  });

  // Rotación de cámara fluida sin exigir Pointer Lock + click izquierdo para atacar
  let pointerDownX = 0;
  let pointerDownY = 0;
  canvas.addEventListener('pointerdown', (e) => {
    isDragging = true;
    lastPointerX = e.clientX;
    lastPointerY = e.clientY;
    pointerDownX = e.clientX;
    pointerDownY = e.clientY;
  });
  window.addEventListener('pointermove', (e) => {
    if (document.pointerLockElement === canvas && sceneState === 'playing' && !pausedByModal) {
      cameraYaw -= e.movementX * 0.004;
      cameraPitch = Math.max(0.1, Math.min(1.1, cameraPitch + e.movementY * 0.003));
      return;
    }
    if (!isDragging) return;
    const dx = e.clientX - lastPointerX;
    const dy = e.clientY - lastPointerY;
    lastPointerX = e.clientX;
    lastPointerY = e.clientY;
    cameraYaw -= dx * 0.006;
    cameraPitch = Math.max(0.1, Math.min(1.15, cameraPitch + dy * 0.005));
    if (sceneState === 'start') {
      startOrbitYaw = cameraYaw;
    }
  });
  window.addEventListener('pointerup', (e) => {
    if (isDragging) {
      const moved = Math.hypot(e.clientX - pointerDownX, e.clientY - pointerDownY);
      if (moved < 6 && e.button === 0 && e.target === canvas && sceneState === 'playing' && !pausedByModal && !activeDialogueOfferId) {
        triggerWeaponAttack();
      }
    }
    isDragging = false;
  });
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      cameraDist = Math.max(6, Math.min(30, cameraDist + e.deltaY * 0.02));
    },
    { passive: false },
  );

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    forceRender = true;
  });

  // ==================== CONTRATO window.__UMBRAL_DEBUG__ ====================
  const debugApi: UmbralDebugAPI = {
    ready: false,
    getState: (): UmbralDebugState => {
      const pPos = entities.playerController.getPosition();
      const pVel = entities.playerController.getVelocity();
      const surv = survival.getSnapshot();
      const manip = manipulation.getSnapshot();
      return {
        scene: sceneState,
        biome: getBiomeAt(pPos.x, pPos.z),
        playerPos: [pPos.x, pPos.y, pPos.z],
        playerVel: [pVel.x, pVel.y, pVel.z],
        groundState: mapGroundStateToNumber(entities.playerController.getGroundState()),
        hp: surv.hp,
        maxHp: surv.maxHp,
        stamina: surv.stamina,
        energy: surv.energy,
        supplies: surv.supplies,
        corruption: surv.corruption,
        activeWeapon: weapons.getActiveWeapon(),
        activePower: powers.getActivePower(),
        score: crafting.getScore(),
        relicsFound: crafting.getRelicsFound(),
        totalRelics: crafting.getTotalRelics(),
        bodyCount: physics.getBodyCount(),
        joltFreeMem: physics.getFreeMemory(),
        entityCounts: entities.getEntityCounts(),
        drawCalls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        fps: Math.max(0, Math.round(fps)),
        aiStateSummary: factionAI.getAIStateSummary(),
        manipulation: {
          trust: manip.trust,
          deceptionAlerts: manip.deceptionAlerts,
          activeIllusion: manip.activeIllusion || powers.isIllusionActive(),
        },
        labFlags: { ...labFlags },
      };
    },
    getLandmarks: () => world.landmarks,
    setLabFlag: (flag: string, value: boolean | string) => {
      if (flag === 'quality' && (value === 'low' || value === 'medium' || value === 'high')) {
        applyLabFlag('quality', value);
      } else if (
        (flag === 'footIK' ||
          flag === 'hitstop' ||
          flag === 'debugPhysics' ||
          flag === 'animLOD' ||
          flag === 'ufoPID') &&
        typeof value === 'boolean'
      ) {
        applyLabFlag(flag, value);
      }
    },
    getConsoleErrorCount: () => consoleErrorCount,
  };
  window.__UMBRAL_DEBUG__ = debugApi;

  // Helpers para bucle fijo
  const buildPlayerInput = (): PlayerInputState => {
    let moveX = 0;
    let moveZ = 0;
    if (keys.has('KeyA')) moveX -= 1;
    if (keys.has('KeyD')) moveX += 1;
    if (keys.has('KeyW') || keys.has('ArrowUp')) moveZ += 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) moveZ -= 1;
    const len = Math.hypot(moveX, moveZ);
    if (len > 1) {
      moveX /= len;
      moveZ /= len;
    }

    const input: PlayerInputState = {
      moveX,
      moveZ,
      cameraYaw,
      sprint: keys.has('ShiftLeft') || keys.has('ShiftRight'),
      crouch: keys.has('ControlLeft') || keys.has('ControlRight'),
      jump: jumpQueued,
      dodge: dodgeQueued,
      verticalThrust: keys.has('Space') && entities.playerController.isZeroGActive() ? 1 : 0,
    };
    jumpQueued = false;
    dodgeQueued = false;
    return input;
  };

  const stepAIAndSyncEntities = (fixedDt: number): void => {
    const pPos = entities.playerController.getPosition();
    const pFwd = { x: -Math.sin(cameraYaw), y: 0, z: -Math.cos(cameraYaw) };
    const survSnap = survival.getSnapshot();
    const actors: ActorSnapshot[] = [
      {
        entityId: PLAYER_ENTITY_ID,
        faction: 'jugador',
        position: pPos,
        forward: pFwd,
        hp: survSnap.hp,
        maxHp: survSnap.maxHp,
        isAlive: survSnap.hp > 0,
      },
    ];

    const decoyPos = powers.getDecoyPosition();
    if (decoyPos && powers.isIllusionActive()) {
      actors.push({
        entityId: powers.getDecoyEntityId(),
        faction: 'jugador',
        position: decoyPos,
        forward: pFwd,
        hp: 100,
        maxHp: 100,
        isAlive: true,
        isDecoy: true,
      });
    }

    for (const ag of aiAgents) {
      const ent = agentToEntity.get(ag.id);
      if (!ent) continue;
      ag.hp = ent.hp;
      ag.position = { ...ent.position };
      if (ent.alive) {
        actors.push({
          entityId: ag.entityId,
          faction: ag.faction,
          position: ag.position,
          forward: ag.forward,
          hp: ent.hp,
          maxHp: ent.maxHp,
          isAlive: true,
          isUFO: ag.isUFO,
        });
      }
    }

    const activeDecoyPos = powers.isIllusionActive() ? powers.getDecoyPosition() : null;
    const outputs = factionAI.step(
      physics,
      aiAgents,
      actors,
      {
        playerEntityId: PLAYER_ENTITY_ID,
        playerIllusionActive: powers.isIllusionActive() || manipulation.isIllusionActive(),
        decoyPosition: activeDecoyPos,
        decoyEntityId: powers.getDecoyEntityId(),
        playerCorruption: survival.getSnapshot().corruption,
        diplomacy: manipulation.getSnapshot().diplomacy,
      },
      manipulation,
      fixedDt,
    );

    // Sincronizar decisiones IA -> entidades visuales vivas (sin romper animaciones)
    for (const out of outputs) {
      const ent = agentToEntity.get(out.agentId);
      if (!ent || !ent.alive) continue;
      if (ent.kind === 'goblin') {
        if (out.state === 'false_surrender') {
          ent.aiState = 'false_surrender';
        } else if (out.state === 'flee') {
          ent.aiState = 'flee';
          if (Math.hypot(out.desiredVelocity.x, out.desiredVelocity.z) > 0.2) {
            ent.position.x = Math.max(-250, Math.min(250, ent.position.x + out.desiredVelocity.x * fixedDt * 0.72));
            ent.position.z = Math.max(-250, Math.min(250, ent.position.z + out.desiredVelocity.z * fixedDt * 0.72));
            ent.position.y = getTerrainHeight(ent.position.x, ent.position.z);
            ent.yaw = Math.atan2(-out.desiredVelocity.x, -out.desiredVelocity.z);
            ent.velocity.x = out.desiredVelocity.x;
            ent.velocity.z = out.desiredVelocity.z;
          }
        } else if (out.state === 'flank' || out.state === 'alert' || out.state === 'betray') {
          ent.aiState = out.shouldAttack ? 'attack' : 'flank';
          if (Math.hypot(out.desiredVelocity.x, out.desiredVelocity.z) > 0.2) {
            ent.position.x = Math.max(-250, Math.min(250, ent.position.x + out.desiredVelocity.x * fixedDt * 0.65));
            ent.position.z = Math.max(-250, Math.min(250, ent.position.z + out.desiredVelocity.z * fixedDt * 0.65));
            ent.position.y = getTerrainHeight(ent.position.x, ent.position.z);
            ent.yaw = Math.atan2(-out.desiredVelocity.x, -out.desiredVelocity.z);
            ent.velocity.x = out.desiredVelocity.x;
            ent.velocity.z = out.desiredVelocity.z;
          }
        } else if (!ent.isStunned) {
          ent.aiState = 'patrol';
        }
        // Daño cuerpo a cuerpo si el duende alcanza al jugador
        if (out.shouldAttack && out.faction === 'duendes' && Math.hypot(ent.position.x - pPos.x, ent.position.z - pPos.z) < 2.2) {
          if (Math.random() < fixedDt * 1.4) {
            survival.takeDamage(5);
          }
        }
      } else if (ent.kind === 'lobo_runico' || ent.kind === 'aracnido_cristalino') {
        if (out.state === 'hunt' || out.state === 'charge' || out.state === 'flee') {
          ent.aiState = out.state === 'flee' ? 'flee' : out.shouldAttack ? 'attack' : 'chase';
          entities.magicalBeasts.steerBeast(ent, out.desiredVelocity, fixedDt * 0.8);
        } else if (!ent.isStunned) {
          ent.aiState = 'patrol';
        }
        if (out.shouldAttack && Math.hypot(ent.position.x - pPos.x, ent.position.z - pPos.z) < 2.6) {
          if (Math.random() < fixedDt * 1.2) {
            survival.takeDamage(7);
          }
        }
      }
    }
  };

  // ==================== BUCLE PRINCIPAL ====================
  const heroTarget = new THREE.Vector3();
  const desiredCamPos = new THREE.Vector3();
  const smoothedCamPos = new THREE.Vector3(spawnX + 12, spawnY + 12, spawnZ + 22);

  let lastTime = performance.now();
  let accumulator = 0;
  let frameCounter = 0;
  let fpsTimer = 0;
  let uiTimer = 0;
  let aiTimer = 0;

  const updateCamera = (dt: number): void => {
    const pPos = entities.playerController.getInterpolatedPosition(1.0);
    if (sceneState === 'start') {
      startOrbitYaw += dt * 0.14;
      const ox = Math.sin(startOrbitYaw) * 33;
      const oz = Math.cos(startOrbitYaw) * 33;
      const ty = getTerrainHeight(spawnX, spawnZ) + 2.2;
      camera.position.set(spawnX + ox, Math.max(getTerrainHeight(spawnX + ox, spawnZ + oz) + 4, ty + 8.5), spawnZ + oz);
      camera.lookAt(spawnX, ty + 2.4, spawnZ - 6);
      return;
    }

    // Rotación suave por flechas Izquierda/Derecha (compatible con teclado puro / E2E)
    if (sceneState === 'playing' && !pausedByModal && !activeDialogueOfferId) {
      if (keys.has('ArrowLeft')) cameraYaw += dt * 1.9;
      if (keys.has('ArrowRight')) cameraYaw -= dt * 1.9;
    }

    heroTarget.set(pPos.x, pPos.y + 1.55, pPos.z);
    const cosP = Math.cos(cameraPitch);
    desiredCamPos.set(
      heroTarget.x + Math.sin(cameraYaw) * cosP * cameraDist,
      heroTarget.y + Math.sin(cameraPitch) * cameraDist + 0.6,
      heroTarget.z + Math.cos(cameraYaw) * cosP * cameraDist,
    );
    const groundAtCam = getTerrainHeight(desiredCamPos.x, desiredCamPos.z) + 1.3;
    if (desiredCamPos.y < groundAtCam) desiredCamPos.y = groundAtCam;

    const blend = 1 - Math.exp(-9 * Math.max(0.001, dt));
    smoothedCamPos.lerp(desiredCamPos, blend);

    if (screenShake > 0.001) {
      camera.position.set(
        smoothedCamPos.x + (Math.random() - 0.5) * screenShake,
        smoothedCamPos.y + (Math.random() - 0.5) * screenShake,
        smoothedCamPos.z + (Math.random() - 0.5) * screenShake,
      );
      screenShake = Math.max(0, screenShake - dt * 2.2);
    } else {
      camera.position.copy(smoothedCamPos);
    }
    camera.lookAt(heroTarget);
  };

  const syncWorldVfx = (dt: number, t: number): void => {
    // 1. Reliquias
    for (const rv of relicVisuals) {
      if (!rv.group.visible) continue;
      rv.orb.rotation.y = t * 1.6;
      rv.orb.position.y = Math.sin(t * 2.5) * 0.28;
      rv.ring.rotation.z = -t * 1.2;
      rv.ring.position.y = rv.orb.position.y;
    }

    // 2. Recursos
    for (const rn of resourceNodes) {
      if (rn.collected) {
        rn.respawnTimer -= dt;
        if (rn.respawnTimer <= 0) {
          rn.collected = false;
          rn.mesh.visible = true;
        }
        continue;
      }
      rn.mesh.rotation.y = t * 1.8;
      rn.mesh.position.y = rn.position.y + Math.sin(t * 2.8 + rn.position.x) * 0.14;
    }

    // 3. NPCs de Diálogo
    for (const npc of npcAnchors) {
      const halo = npc.marker.children[1];
      if (halo) {
        halo.position.y = 2.15 + Math.sin(t * 3.0) * 0.1;
        halo.scale.setScalar(0.95 + Math.sin(t * 4.0) * 0.08);
      }
    }

    // 4. Proyectiles del Báculo Astral
    const poses = weapons.getProjectilePoses();
    ensureProjectileMeshes(poses.length);
    for (let i = 0; i < projectileMeshes.length; i++) {
      const m = projectileMeshes[i];
      if (i < poses.length) {
        const p = poses[i];
        m.visible = true;
        m.position.set(p.position.x, p.position.y, p.position.z);
        m.scale.setScalar(p.radius / 0.3);
      } else {
        m.visible = false;
      }
    }

    // 5. Láser Blaster Xenón
    if (laserFade > 0) {
      laserFade = Math.max(0, laserFade - dt * 5.0);
      laserMat.opacity = laserFade;
      laserLine.visible = laserFade > 0.02;
    } else {
      laserLine.visible = false;
    }

    // 6. Tether de Telequinesis
    const grabbedId = powers.getGrabbedEntityId();
    const grabbedHandle = grabbedId != null ? physics.getBodyHandleByEntityId(grabbedId) : undefined;
    if (grabbedHandle && sceneState === 'playing') {
      const pPos = entities.playerController.getPosition();
      const tPos: Vec3Like = { x: 0, y: 0, z: 0 };
      physics.getBodyPose(grabbedHandle, tPos);
      const attr = tetherGeom.getAttribute('position') as THREE.BufferAttribute;
      attr.setXYZ(0, pPos.x, pPos.y + 1.2, pPos.z);
      attr.setXYZ(1, tPos.x, tPos.y, tPos.z);
      attr.needsUpdate = true;
      tetherLine.visible = true;
    } else {
      tetherLine.visible = false;
    }

    // 7. Anillos expansivos
    for (let i = shockwaves.length - 1; i >= 0; i--) {
      const sw = shockwaves[i];
      sw.age += dt;
      if (sw.age >= sw.duration) {
        vfxGroup.remove(sw.mesh);
        (sw.mesh.material as THREE.Material).dispose();
        shockwaves.splice(i, 1);
      } else {
        const p = sw.age / sw.duration;
        sw.mesh.scale.setScalar(0.5 + sw.maxRadius * p);
        (sw.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.85;
      }
    }

    // 8. Señuelo holográfico
    const decoyPos = powers.getDecoyPosition();
    if (decoyPos && powers.isIllusionActive()) {
      decoyGroup.visible = true;
      decoyGroup.position.set(decoyPos.x, decoyPos.y, decoyPos.z);
      decoyCore.rotation.y = t * 2.2;
      decoyRing.scale.setScalar(1 + Math.sin(t * 6) * 0.15);
    } else {
      decoyGroup.visible = false;
    }
  };

  const syncUIToState = (): void => {
    const pPos = entities.playerController.getPosition();
    const biomeId = getBiomeAt(pPos.x, pPos.z);
    const surv = survival.getSnapshot();
    const manip = manipulation.getSnapshot();
    const gState = mapGroundStateToNumber(entities.playerController.getGroundState());
    const zeroG = entities.playerController.isZeroGActive();

    const minimapEntities: MinimapEntityDot[] = [];
    for (const g of entities.goblinHorde.goblins) {
      minimapEntities.push({ x: g.position.x, z: g.position.z, kind: 'goblin', alive: g.alive });
    }
    for (const b of entities.magicalBeasts.beasts) {
      minimapEntities.push({ x: b.position.x, z: b.position.z, kind: 'beast', alive: b.alive });
    }
    for (const u of entities.ufoFleet.entities) {
      minimapEntities.push({ x: u.position.x, z: u.position.z, kind: 'ufo', alive: u.alive });
    }
    minimapEntities.push({
      x: entities.starDragon.entity.position.x,
      z: entities.starDragon.entity.position.z,
      kind: 'dragon',
      alive: entities.starDragon.entity.alive,
    });
    const decoyPos = powers.getDecoyPosition();
    if (decoyPos && powers.isIllusionActive()) {
      minimapEntities.push({ x: decoyPos.x, z: decoyPos.z, kind: 'decoy', alive: true });
    }

    const craftableIds: Record<string, boolean> = {};
    for (const r of crafting.getRecipes()) {
      craftableIds[r.id] = crafting.canCraft(r.id, weapons);
    }

    const ctx = sceneState === 'playing' && !activeDialogueOfferId ? findNearestContext() : { prompt: null };
    const offer = activeDialogueOfferId ? manipulation.getOfferById(activeDialogueOfferId) ?? null : null;

    ui.sync(
      {
        scene: sceneState,
        biomeId,
        biomeName: world.getActiveBiomeName(pPos.x, pPos.z),
        timeOfDay: world.getTimeOfDay(),
        playerPos: pPos,
        playerYaw: entities.playerController.getYaw(),
        groundStateLabel: mapGroundStateLabel(gState, zeroG),
        zeroGActive: zeroG,
        survival: surv,
        score: crafting.getScore(),
        relicsFound: crafting.getRelicsFound(),
        totalRelics: crafting.getTotalRelics(),
        quests: crafting.getQuests(),
        activeWeapon: weapons.getActiveWeapon(),
        activePower: powers.getActivePower(),
        weapons: [
          {
            id: 'espada_runica',
            key: '1',
            name: 'Espada',
            tier: weapons.getWeaponTier('espada_runica'),
            heat: 0,
            overheated: false,
          },
          {
            id: 'baculo_astral',
            key: '2',
            name: 'Báculo',
            tier: weapons.getWeaponTier('baculo_astral'),
            heat: 0,
            overheated: false,
          },
          {
            id: 'blaster_xenon',
            key: '3',
            name: 'Blaster',
            tier: weapons.getWeaponTier('blaster_xenon'),
            heat: weapons.getHeatLevel(),
            overheated: weapons.isOverheated(),
          },
        ],
        powers: (['telequinesis', 'onda_gravitatoria', 'velo_ilusion', 'pulso_runico'] as const).map(
          (pid, idx) => ({
            id: pid,
            key: ['Q', 'E', 'R', 'F'][idx],
            name: POWER_CONFIG[pid].name,
            cooldown: powers.getCooldown(pid),
            maxCooldown: POWER_CONFIG[pid].cooldownSec,
            energyCost: POWER_CONFIG[pid].energyCost,
            active: pid === 'velo_ilusion' && powers.isIllusionActive(),
          }),
        ),
        trust: manip.trust,
        suspicion: manip.suspicion,
        debt: manip.debt,
        deceptionAlerts: manip.deceptionAlerts,
        activeIllusion: manip.activeIllusion || powers.isIllusionActive(),
        diplomacy: manip.diplomacy,
        fps,
        drawCalls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        bodyCount: physics.getBodyCount(),
        joltFreeMem: physics.getFreeMemory(),
        hasSave: saveSystem.hasSave(),
        inventory: crafting.getInventory(),
        craftableIds,
        labFlags: { ...labFlags },
        minimapEntities,
        landmarks: world.landmarks,
        contextPrompt: ctx.prompt,
        activeEnding: sceneState === 'victory' ? crafting.getEnding(manip.trust, surv.corruption) : null,
        alerts,
        activeDialogueOffer: offer,
        dialogueResultText,
        dialogueResultAlert,
        dialogueChoiceDone,
      },
      elapsedTime,
    );
  };

  let rafId = 0;
  const animate = (now: number): void => {
    rafId = requestAnimationFrame(animate);
    const rawDt = Math.max(0, (now - lastTime) * 0.001);
    lastTime = now;
    const frameDt = Math.min(rawDt, MAX_FRAME_DT);

    // FPS fiable incluso en SwiftShader lento (media móvil con dt real)
    if (rawDt > 0.0001) {
      const instFps = 1 / rawDt;
      fps = fps === 0 ? instFps : fps * 0.85 + instFps * 0.15;
    }
    frameCounter++;
    fpsTimer += rawDt;
    if (fpsTimer >= 0.75) {
      fps = frameCounter / fpsTimer;
      frameCounter = 0;
      fpsTimer = 0;
    }

    const simRunning = sceneState === 'playing' && !pausedByModal && !activeDialogueOfferId;
    if (simRunning) {
      elapsedTime += frameDt;
      if (attackCooldown > 0) attackCooldown = Math.max(0, attackCooldown - frameDt);

      // Hitstop congela brevemente la física de combate para impacto cinematográfico
      if (hitstopTimer > 0) {
        hitstopTimer = Math.max(0, hitstopTimer - frameDt);
      } else {
        accumulator += frameDt;
        const pInput = buildPlayerInput();
        while (accumulator >= FIXED_DT) {
          world.snapshotPrevPoses();
          entities.snapshotPrevPoses();

          world.stepPhysicsVolumes(FIXED_DT);
          entities.stepPhysics(FIXED_DT, pInput);

          const pPos = entities.playerController.getPosition();
          const aim = getPlayerAimDir();
          powers.update(physics, manipulation, { x: pPos.x, y: pPos.y + 1.1, z: pPos.z }, aim, FIXED_DT);
          const projHits = weapons.update(physics, FIXED_DT, buildWeaponTargets());
          for (const hit of projHits) {
            const ent = targetableMap.get(hit.entityId);
            if (ent && ent.alive) {
              ent.applyDamage(hit.damage);
              if (!ent.alive) {
                crafting.addScore(
                  ent.kind === 'dragon_estelar'
                    ? 500
                    : ent.kind === 'ovni_cosechador'
                      ? 200
                      : 80,
                );
                pushAlert('¡Impacto astral letal!', 'craft');
              }
            }
          }

          physics.step(FIXED_DT, 1);
          world.readPosesFromPhysics();

          // Supervivencia y manipulación
          const curBiome = getBiomeAt(pPos.x, pPos.z);
          const survRes = survival.update(FIXED_DT, {
            isSprinting: entities.playerController.isSprinting(),
            inAnomaly: entities.playerController.isZeroGActive() || curBiome === 'anomalia_monolitos',
            inSanctuary: curBiome === 'santuario_mitos',
          });
          if (survRes.corruptionPulse) {
            pushAlert(survRes.corruptionPulse, 'corruption');
          }
          manipulation.setCorruption(survival.getSnapshot().corruption);
          manipulation.update(FIXED_DT);
          entities.setStealthActive(powers.isIllusionActive());

          // Recolección de reliquias y nodos cercanos
          const newlyCollected = crafting.checkRelicCollection(pPos);
          for (const q of newlyCollected) {
            const rv = relicVisuals.find((v) => v.questId === q.id);
            if (rv) rv.group.visible = false;
            spawnShockwave(q.position, 0xf4c95d, 10);
            pushAlert(`¡Reliquia recuperada: ${q.relicName}! (+${q.scoreReward} pts)`, 'relic');
          }
          for (const rn of resourceNodes) {
            if (!rn.collected && Math.hypot(rn.position.x - pPos.x, rn.position.z - pPos.z) < 2.1) {
              rn.collected = true;
              rn.respawnTimer = 60;
              rn.mesh.visible = false;
              crafting.gatherResource(rn.resourceId, 1);
              pushAlert(`+1 ${rn.label}`, 'craft');
            }
          }

          // IA táctica a 10 Hz (suficientemente fluida y muy ligera en CPU)
          aiTimer += FIXED_DT;
          if (aiTimer >= 0.1) {
            stepAIAndSyncEntities(aiTimer);
            aiTimer = 0;
          }

          // Verificar victoria / derrota
          if (crafting.isVictory()) {
            sceneState = 'victory';
            break;
          }
          if (survival.getSnapshot().hp <= 0) {
            sceneState = 'gameover';
            break;
          }

          accumulator -= FIXED_DT;
        }
      }
    } else if (sceneState === 'start') {
      elapsedTime += frameDt;
    }

    const opaqueModalOpen =
      ui.codexModal.getIsOpen() ||
      sceneState === 'paused' ||
      sceneState === 'gameover' ||
      sceneState === 'victory';

    if (opaqueModalOpen !== wasOpaqueModalOpen) {
      wasOpaqueModalOpen = opaqueModalOpen;
      forceRender = true;
    }

    if (!opaqueModalOpen || forceRender) {
      const debugActive = world.isDebugOverlayVisible();
      const alpha = debugActive || !simRunning ? 1.0 : Math.max(0, Math.min(1, accumulator / FIXED_DT));
      world.syncVisuals(alpha);
      world.updateAtmosphere(
        sceneState === 'paused' || opaqueModalOpen ? 0 : frameDt,
        entities.playerController.getPosition(),
      );
      updateCamera(opaqueModalOpen ? 0 : frameDt);
      entities.updateVisuals(
        sceneState === 'paused' || opaqueModalOpen ? 0 : frameDt,
        alpha,
        elapsedTime,
        camera.position,
      );
      syncWorldVfx(sceneState === 'paused' || opaqueModalOpen ? 0 : frameDt, elapsedTime);
      if (debugActive) {
        world.refreshDebugOverlay();
      }
      renderer.render(scene, camera);
      forceRender = false;
    }

    uiTimer += rawDt;
    if (uiTimer >= 0.12) {
      uiTimer = 0;
      syncUIToState();
    }
  };

  // Orden estricto de liberación de memoria Jolt WASM
  window.addEventListener('beforeunload', () => {
    cancelAnimationFrame(rafId);
    powers.releaseGrabbed(physics);
    weapons.dispose(physics);
    entities.dispose();
    world.dispose();
    physics.dispose();
    ui.dispose();
    for (const g of sharedGeoms) g.dispose();
    for (const m of sharedMats) m.dispose();
    renderer.dispose();
  });

  // Render inicial inmediato + ocultar pantalla de carga antes de mostrar el menú y ready=true
  updateCamera(0.016);
  entities.updateVisuals(0.016, 1.0, 0, camera.position);
  renderer.render(scene, camera);

  if (loadingOverlay) {
    loadingOverlay.classList.add('hidden');
    loadingOverlay.style.display = 'none';
  }
  syncUIToState();

  debugApi.ready = true;
  rafId = requestAnimationFrame(animate);
}

bootstrap().catch((err) => {
  console.error('Error al iniciar UMBRAL NEXUS:', err);
  const status = document.getElementById('loading-status');
  if (status) {
    status.textContent = `Error de inicio: ${err instanceof Error ? err.message : String(err)}`;
    status.style.color = '#ff7b7b';
  }
});
