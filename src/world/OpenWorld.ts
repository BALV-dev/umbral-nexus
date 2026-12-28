/**
 * Mundo abierto 3D de 5 biomas para UMBRAL NEXUS.
 * Integra chunks de terreno sincronizados 1:1 con Jolt HeightFieldShapeSettings,
 * props instanciados (InstancedMesh), lago de plasma con boyancia física real,
 * zona de baja gravedad con sensor Jolt, puerta con bisagra HingeConstraint,
 * ciclo día/noche y partículas ambientales.
 */
import * as THREE from 'three';
import {
  Layer,
  buildDebugWireframe,
  type HingeDoorHandle,
  type PhysicsBodyHandle,
  type PhysicsWorld,
  type Vec3Like,
} from '../physics';
import {
  BIOME_IDS,
  BIOME_META,
  CHUNK_CELL_SIZE,
  CHUNK_SAMPLES,
  CHUNK_SIZE,
  CHUNKS_PER_SIDE,
  PLASMA_LAKE_CENTER,
  PLASMA_LAKE_LEVEL,
  PLASMA_LAKE_RADIUS,
  WORLD_HALF,
  WORLD_LANDMARKS,
  ZERO_G_ZONE_CENTER,
  ZERO_G_ZONE_HEIGHT_OFFSET,
  ZERO_G_ZONE_RADIUS,
  getBiomeAt,
  getBiomeWeights,
  getTerrainHeight,
  getTerrainNormal,
  sampleChunkHeights,
  type BiomeId,
  type WorldLandmark,
} from './terrainMath';

export type DynamicPropKind = 'crate' | 'plasma_core' | 'zero_g_orb' | 'test_sphere';

export interface DynamicPropRef {
  entityId: number;
  kind: DynamicPropKind;
  body: PhysicsBodyHandle;
  mesh: THREE.Mesh;
  prevPos: THREE.Vector3;
  currPos: THREE.Vector3;
  prevQuat: THREE.Quaternion;
  currQuat: THREE.Quaternion;
  inLowG: boolean;
}

export interface OpenWorldOptions {
  /** Hora inicial del ciclo día/noche [0..24). Por defecto 10.5. */
  initialTimeOfDay?: number;
  /** Duración de un ciclo completo día/noche en segundos (0 = congelado). Por defecto 240. */
  dayLengthSeconds?: number;
  /** Calidad inicial para sombras/partículas/niebla. Por defecto 'medium'. */
  quality?: 'low' | 'medium' | 'high';
}

/** Generador pseudoaleatorio determinista (Mulberry32). */
function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SKY_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SKY_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uTopColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uBottomColor;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uStarIntensity;
  varying vec3 vWorldDir;

  float hash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    float h = dir.y;
    vec3 col = mix(uHorizonColor, uTopColor, smoothstep(0.0, 0.65, max(h, 0.0)));
    col = mix(col, uBottomColor, smoothstep(0.0, -0.35, min(h, 0.0)));

    float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
    col += uSunColor * pow(sunDot, 48.0) * 0.7;
    col += uSunColor * pow(sunDot, 6.0) * 0.18;

    // Estrellas sutiles durante la noche
    if (h > 0.05 && uStarIntensity > 0.01) {
      float starGrid = hash(floor(dir * 180.0));
      float star = step(0.9965, starGrid) * smoothstep(0.05, 0.35, h);
      col += vec3(0.85, 0.92, 1.0) * star * uStarIntensity;
    }

    gl_FragColor = vec4(col, 1.0);
  }
`;

const PLASMA_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  varying vec2 vUv;
  varying float vWave;
  void main() {
    vUv = uv;
    vec3 p = position;
    float w = sin(p.x * 0.25 + uTime * 1.4) * 0.16 + cos(p.y * 0.22 - uTime * 1.1) * 0.14;
    p.z += w;
    vWave = w;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

const PLASMA_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  varying vec2 vUv;
  varying float vWave;
  void main() {
    vec2 centered = vUv * 2.0 - 1.0;
    float r = length(centered);
    float edgeFade = 1.0 - smoothstep(0.75, 1.0, r);
    float swirl = sin(r * 14.0 - uTime * 2.0 + atan(centered.y, centered.x) * 3.0) * 0.5 + 0.5;
    vec3 deepCol = vec3(0.03, 0.35, 0.55);
    vec3 brightCol = vec3(0.18, 0.92, 1.0);
    vec3 accentCol = vec3(0.55, 0.25, 0.95);
    vec3 col = mix(deepCol, brightCol, swirl * 0.65 + vWave * 0.9);
    col = mix(col, accentCol, smoothstep(0.6, 0.95, r) * 0.45);
    gl_FragColor = vec4(col, (0.68 + swirl * 0.18) * edgeFade);
  }
`;

export class OpenWorld {
  public readonly group = new THREE.Group();
  public readonly landmarks: WorldLandmark[] = WORLD_LANDMARKS;
  public readonly dynamicProps: DynamicPropRef[] = [];
  public readonly terrainHandles: PhysicsBodyHandle[] = [];
  public readonly zeroGSensorHandle: PhysicsBodyHandle;
  public readonly zeroGCenter: THREE.Vector3;
  public readonly hingeDoor: HingeDoorHandle;

  private readonly scene: THREE.Scene;
  private readonly physics: PhysicsWorld;
  private readonly disposableGeoms: THREE.BufferGeometry[] = [];
  private readonly disposableMats: THREE.Material[] = [];
  private readonly staticBodyHandles: PhysicsBodyHandle[] = [];

  // Iluminación y cielo
  private readonly skyMaterial: THREE.ShaderMaterial;
  private readonly sunLight: THREE.DirectionalLight;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly fog: THREE.FogExp2;
  private timeOfDay: number;
  private dayLengthSeconds: number;
  private elapsedTime = 0;

  // Elementos animados
  private readonly plasmaMaterial: THREE.ShaderMaterial;
  private readonly floatingMonoliths: THREE.Object3D[] = [];
  private readonly anomalyRings: THREE.Mesh[] = [];
  private readonly sporePoints: THREE.Points;
  private readonly doorMesh: THREE.Mesh;

  // Depuración física
  private static readonly DEBUG_MAX_SEGMENTS = 6000;
  private debugOverlayLines: THREE.LineSegments | null = null;
  private debugOverlayVisible = false;

  // Scratch para sincronización cero-GC
  private readonly scratchVec = { x: 0, y: 0, z: 0 };
  private readonly scratchQuat = { x: 0, y: 0, z: 0, w: 1 };
  private readonly scratchLerpPos = new THREE.Vector3();
  private readonly scratchLerpQuat = new THREE.Quaternion();
  private readonly tempColor = new THREE.Color();
  private readonly tmpMatrix = new THREE.Matrix4();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpEuler = new THREE.Euler();

  // Contadores de entityId (1..999 reservados para terreno/sensores/estructuras)
  private nextEntityId = 1000;

  // Geometrías/materiales compartidos para esferas de prueba
  private readonly testSphereGeom: THREE.SphereGeometry;
  private readonly testSphereMat: THREE.MeshStandardMaterial;

  // Paletas pre-alocadas para ciclo día/noche
  private readonly dayTop = new THREE.Color(0x1f4f82);
  private readonly dayHorizon = new THREE.Color(0x7fbcd2);
  private readonly duskTop = new THREE.Color(0x1e1b4b);
  private readonly duskHorizon = new THREE.Color(0xc26d54);
  private readonly nightTop = new THREE.Color(0x050914);
  private readonly nightHorizon = new THREE.Color(0x13223b);
  private readonly workingTop = new THREE.Color();
  private readonly workingHorizon = new THREE.Color();
  private readonly workingBottom = new THREE.Color(0x0a101d);
  private readonly workingFog = new THREE.Color();
  private readonly biomeFogColor = new THREE.Color();

  constructor(scene: THREE.Scene, physics: PhysicsWorld, options: OpenWorldOptions = {}) {
    this.scene = scene;
    this.physics = physics;
    this.timeOfDay = options.initialTimeOfDay ?? 10.5;
    this.dayLengthSeconds = options.dayLengthSeconds ?? 240;

    this.group.name = 'umbral_open_world';
    this.scene.add(this.group);

    // Niebla atmosférica
    this.fog = new THREE.FogExp2(0x16312d, 0.0038);
    this.scene.fog = this.fog;

    // Cielo procedural
    this.skyMaterial = this.trackMat(
      new THREE.ShaderMaterial({
        vertexShader: SKY_VERTEX_SHADER,
        fragmentShader: SKY_FRAGMENT_SHADER,
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: {
          uTopColor: { value: this.dayTop.clone() },
          uHorizonColor: { value: this.dayHorizon.clone() },
          uBottomColor: { value: this.workingBottom.clone() },
          uSunDir: { value: new THREE.Vector3(0.5, 0.7, 0.3).normalize() },
          uSunColor: { value: new THREE.Color(0xfff1c9) },
          uStarIntensity: { value: 0.0 },
        },
      }),
    );
    const skyGeom = this.trackGeom(new THREE.SphereGeometry(620, 24, 16));
    const skyMesh = new THREE.Mesh(skyGeom, this.skyMaterial);
    skyMesh.name = 'sky_dome';
    this.group.add(skyMesh);

    // Iluminación
    this.hemiLight = new THREE.HemisphereLight(0x88d4f0, 0x24332a, 0.72);
    this.group.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff3d4, 1.85);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 260;
    const d = 75;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0008;
    this.group.add(this.sunLight);
    this.group.add(this.sunLight.target);

    // Geometría/material compartidos para pruebas rápidas
    this.testSphereGeom = this.trackGeom(new THREE.SphereGeometry(0.65, 16, 12));
    this.testSphereMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x56f0d8,
        emissive: 0x155d66,
        emissiveIntensity: 0.7,
        roughness: 0.25,
        metalness: 0.35,
      }),
    );

    // 1. Terreno 4x4 chunks (Three.js + Jolt HeightField batched)
    this.buildTerrainChunks();

    // 2. Lago de plasma animado en el Cráter del OVNI
    this.plasmaMaterial = this.buildPlasmaLake();

    // 3. Zona de Gravedad Cero (sensor real Jolt + visuales)
    const zgY = getTerrainHeight(ZERO_G_ZONE_CENTER.x, ZERO_G_ZONE_CENTER.z) + ZERO_G_ZONE_HEIGHT_OFFSET;
    this.zeroGCenter = new THREE.Vector3(ZERO_G_ZONE_CENTER.x, zgY, ZERO_G_ZONE_CENTER.z);
    this.zeroGSensorHandle = this.physics.createSensorSphere(
      { x: this.zeroGCenter.x, y: this.zeroGCenter.y, z: this.zeroGCenter.z },
      ZERO_G_ZONE_RADIUS,
      500,
    );
    this.buildZeroGVisuals();

    // 4. Props instanciados por bioma
    this.buildBiomeProps();

    // 5. Puerta rúnica con bisagra HingeConstraint en el Santuario de los Mitos
    const { hinge, mesh } = this.buildSanctuaryHingeDoor();
    this.hingeDoor = hinge;
    this.doorMesh = mesh;

    // 6. Cuerpos físicos dinámicos de demostración
    this.buildDynamicShowcaseProps();

    // 7. Partículas ambientales (esporas/runas)
    this.sporePoints = this.buildAmbientSpores();

    // Optimizar fase ancha tras insertar todos los chunks y props estáticos
    this.physics.optimizeBroadPhase();

    // Inicializar atmósfera según hora
    this.updateAtmosphere(0);

    if (options.quality) {
      this.setQuality(options.quality);
    }
  }

  private trackGeom<T extends THREE.BufferGeometry>(g: T): T {
    this.disposableGeoms.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.disposableMats.push(m);
    return m;
  }

  private buildTerrainChunks(): void {
    const terrainMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.88,
        metalness: 0.08,
        flatShading: false,
      }),
    );

    const biomeColors: Record<BiomeId, THREE.Color> = {
      bosque_feerico: new THREE.Color(BIOME_META.bosque_feerico.groundColor),
      crater_ovni: new THREE.Color(BIOME_META.crater_ovni.groundColor),
      hueco_duendes: new THREE.Color(BIOME_META.hueco_duendes.groundColor),
      santuario_mitos: new THREE.Color(BIOME_META.santuario_mitos.groundColor),
      anomalia_monolitos: new THREE.Color(BIOME_META.anomalia_monolitos.groundColor),
    };
    const rockColor = new THREE.Color(0x3a3e47);
    const plasmaShoreColor = new THREE.Color(0x1f6e80);

    const batchHandles: PhysicsBodyHandle[] = [];
    let chunkEntityId = 10;

    for (let cz = 0; cz < CHUNKS_PER_SIDE; cz++) {
      for (let cx = 0; cx < CHUNKS_PER_SIDE; cx++) {
        const startX = -WORLD_HALF + cx * CHUNK_SIZE;
        const startZ = -WORLD_HALF + cz * CHUNK_SIZE;
        const samples = sampleChunkHeights(cx, cz);

        // Jolt HeightField (preparado para inserción por lote con ArrayBodyID)
        const hfHandle = this.physics.createHeightField(
          `chunk_${cx}_${cz}`,
          samples,
          CHUNK_SAMPLES,
          CHUNK_CELL_SIZE,
          { x: startX, y: 0, z: startZ },
          chunkEntityId++,
          false,
        );
        batchHandles.push(hfHandle);
        this.terrainHandles.push(hfHandle);

        // Malla Three.js 1:1 con las muestras de Jolt
        const vertCount = CHUNK_SAMPLES * CHUNK_SAMPLES;
        const positions = new Float32Array(vertCount * 3);
        const colors = new Float32Array(vertCount * 3);
        const indices = new Uint32Array((CHUNK_SAMPLES - 1) * (CHUNK_SAMPLES - 1) * 6);

        for (let gz = 0; gz < CHUNK_SAMPLES; gz++) {
          const wz = startZ + gz * CHUNK_CELL_SIZE;
          for (let gx = 0; gx < CHUNK_SAMPLES; gx++) {
            const wx = startX + gx * CHUNK_CELL_SIZE;
            const vi = gz * CHUNK_SAMPLES + gx;
            const h = samples[vi];

            positions[vi * 3] = wx;
            positions[vi * 3 + 1] = h;
            positions[vi * 3 + 2] = wz;

            const w = getBiomeWeights(wx, wz);
            let r = 0;
            let g = 0;
            let b = 0;
            for (const id of BIOME_IDS) {
              const weight = w[id];
              const c = biomeColors[id];
              r += c.r * weight;
              g += c.g * weight;
              b += c.b * weight;
            }
            this.tempColor.setRGB(r, g, b);

            // Tinte de pendiente rocosa
            const normal = getTerrainNormal(wx, wz, 1.0);
            if (normal.y < 0.88) {
              const slopeBlend = Math.min(1, (0.88 - normal.y) * 3.5);
              this.tempColor.lerp(rockColor, slopeBlend * 0.72);
            }

            // Orilla luminosa en el cráter del lago de plasma
            const lakeDist = Math.hypot(wx - PLASMA_LAKE_CENTER.x, wz - PLASMA_LAKE_CENTER.z);
            if (lakeDist < PLASMA_LAKE_RADIUS + 8) {
              const shoreT = Math.max(0, 1 - lakeDist / (PLASMA_LAKE_RADIUS + 8));
              this.tempColor.lerp(plasmaShoreColor, shoreT * 0.55);
            }

            // Variación sutil por altura
            const heightShade = Math.max(0.75, Math.min(1.22, 0.88 + h * 0.015));
            colors[vi * 3] = Math.min(1, this.tempColor.r * heightShade);
            colors[vi * 3 + 1] = Math.min(1, this.tempColor.g * heightShade);
            colors[vi * 3 + 2] = Math.min(1, this.tempColor.b * heightShade);
          }
        }

        let ptr = 0;
        for (let gz = 0; gz < CHUNK_SAMPLES - 1; gz++) {
          for (let gx = 0; gx < CHUNK_SAMPLES - 1; gx++) {
            const a = gz * CHUNK_SAMPLES + gx;
            const b = a + 1;
            const c = a + CHUNK_SAMPLES;
            const d = c + 1;
            // Winding CCW mirando desde +Y
            indices[ptr++] = a;
            indices[ptr++] = c;
            indices[ptr++] = b;
            indices[ptr++] = b;
            indices[ptr++] = c;
            indices[ptr++] = d;
          }
        }

        const geom = this.trackGeom(new THREE.BufferGeometry());
        geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
        geom.setIndex(new THREE.BufferAttribute(indices, 1));
        geom.computeVertexNormals();

        const mesh = new THREE.Mesh(geom, terrainMat);
        mesh.receiveShadow = true;
        mesh.name = `terrain_chunk_${cx}_${cz}`;
        this.group.add(mesh);
      }
    }

    // Inserción atómica en lote vía ArrayBodyID
    this.physics.addBodiesBatch(batchHandles, false);
  }

  private buildPlasmaLake(): THREE.ShaderMaterial {
    const mat = this.trackMat(
      new THREE.ShaderMaterial({
        vertexShader: PLASMA_VERTEX_SHADER,
        fragmentShader: PLASMA_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
        },
      }),
    );

    const geom = this.trackGeom(new THREE.CircleGeometry(PLASMA_LAKE_RADIUS + 4, 48));
    const mesh = new THREE.Mesh(geom, mat);
    mesh.rotation.x = -Math.PI * 0.5;
    mesh.position.set(PLASMA_LAKE_CENTER.x, PLASMA_LAKE_LEVEL, PLASMA_LAKE_CENTER.z);
    mesh.name = 'plasma_lake_surface';
    this.group.add(mesh);
    return mat;
  }

  private buildZeroGVisuals(): void {
    const domeGeom = this.trackGeom(new THREE.SphereGeometry(ZERO_G_ZONE_RADIUS, 28, 18));
    const domeMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xa855f7,
        transparent: true,
        opacity: 0.08,
        wireframe: true,
        depthWrite: false,
      }),
    );
    const dome = new THREE.Mesh(domeGeom, domeMat);
    dome.position.copy(this.zeroGCenter);
    dome.name = 'zero_g_anomaly_dome';
    this.group.add(dome);

    const ringGeom = this.trackGeom(new THREE.TorusGeometry(ZERO_G_ZONE_RADIUS * 0.72, 0.35, 10, 48));
    const ringMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xd8b4fe,
        emissive: 0x9333ea,
        emissiveIntensity: 1.4,
        transparent: true,
        opacity: 0.78,
        roughness: 0.2,
      }),
    );
    for (let i = 0; i < 2; i++) {
      const ring = new THREE.Mesh(ringGeom, ringMat);
      ring.position.copy(this.zeroGCenter);
      ring.rotation.set(i === 0 ? Math.PI * 0.35 : -Math.PI * 0.28, i * 1.1, 0);
      this.group.add(ring);
      this.anomalyRings.push(ring);
    }
  }

  private buildBiomeProps(): void {
    const rng = createRng(90210);

    // --- 1. Bosque Feérico: árboles bioluminiscentes (InstancedMesh) ---
    const treeTransforms: Array<{ x: number; y: number; z: number; s: number; rot: number }> = [];
    for (let i = 0; i < 400 && treeTransforms.length < 85; i++) {
      const x = (rng() * 2 - 1) * 185;
      const z = (rng() * 2 - 1) * 185;
      if (Math.hypot(x, z) < 16) continue; // dejar claro de inicio despejado
      if (getBiomeAt(x, z) !== 'bosque_feerico') continue;
      const y = getTerrainHeight(x, z);
      treeTransforms.push({ x, y, z, s: 0.8 + rng() * 0.85, rot: rng() * Math.PI * 2 });
    }
    if (treeTransforms.length > 0) {
      const trunkGeom = this.trackGeom(new THREE.CylinderGeometry(0.32, 0.56, 5.2, 7));
      trunkGeom.translate(0, 2.6, 0);
      const trunkMat = this.trackMat(
        new THREE.MeshStandardMaterial({ color: 0x3f2e21, roughness: 0.92 }),
      );
      const trunks = new THREE.InstancedMesh(trunkGeom, trunkMat, treeTransforms.length);
      trunks.castShadow = true;
      trunks.receiveShadow = true;

      const crownGeom = this.trackGeom(new THREE.ConeGeometry(2.7, 5.8, 7));
      crownGeom.translate(0, 6.2, 0);
      const crownMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0x2ec486,
          emissive: 0x0f5c4a,
          emissiveIntensity: 0.45,
          roughness: 0.65,
        }),
      );
      const crowns = new THREE.InstancedMesh(crownGeom, crownMat, treeTransforms.length);
      crowns.castShadow = true;

      for (let i = 0; i < treeTransforms.length; i++) {
        const t = treeTransforms[i];
        this.tmpPos.set(t.x, t.y - 0.15, t.z);
        this.tmpEuler.set(0, t.rot, 0);
        this.tmpQuat.setFromEuler(this.tmpEuler);
        this.tmpScale.setScalar(t.s);
        this.tmpMatrix.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
        trunks.setMatrixAt(i, this.tmpMatrix);
        crowns.setMatrixAt(i, this.tmpMatrix);
      }
      trunks.instanceMatrix.needsUpdate = true;
      crowns.instanceMatrix.needsUpdate = true;
      this.group.add(trunks, crowns);
    }

    // --- 2. Hueco de los Duendes: hongos gigantes y barricadas (InstancedMesh) ---
    const shrooms: Array<{ x: number; y: number; z: number; s: number; rot: number }> = [];
    for (let i = 0; i < 350 && shrooms.length < 44; i++) {
      const x = -110 + (rng() * 2 - 1) * 85;
      const z = 100 + (rng() * 2 - 1) * 85;
      if (Math.hypot(x + 110, z - 100) < 10) continue;
      if (getBiomeAt(x, z) !== 'hueco_duendes') continue;
      shrooms.push({ x, y: getTerrainHeight(x, z), z, s: 0.7 + rng() * 1.1, rot: rng() * Math.PI * 2 });
    }
    if (shrooms.length > 0) {
      const stalkGeom = this.trackGeom(new THREE.CylinderGeometry(0.28, 0.42, 3.0, 6));
      stalkGeom.translate(0, 1.5, 0);
      const stalkMat = this.trackMat(
        new THREE.MeshStandardMaterial({ color: 0xc2b28f, roughness: 0.85 }),
      );
      const capGeom = this.trackGeom(new THREE.ConeGeometry(2.0, 1.5, 8));
      capGeom.translate(0, 3.2, 0);
      const capMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0xa3e635,
          emissive: 0x4d7c0f,
          emissiveIntensity: 0.55,
          roughness: 0.5,
        }),
      );
      const stalks = new THREE.InstancedMesh(stalkGeom, stalkMat, shrooms.length);
      const caps = new THREE.InstancedMesh(capGeom, capMat, shrooms.length);
      for (let i = 0; i < shrooms.length; i++) {
        const m = shrooms[i];
        this.tmpPos.set(m.x, m.y - 0.1, m.z);
        this.tmpEuler.set((rng() - 0.5) * 0.12, m.rot, (rng() - 0.5) * 0.12);
        this.tmpQuat.setFromEuler(this.tmpEuler);
        this.tmpScale.setScalar(m.s);
        this.tmpMatrix.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
        stalks.setMatrixAt(i, this.tmpMatrix);
        caps.setMatrixAt(i, this.tmpMatrix);
      }
      stalks.instanceMatrix.needsUpdate = true;
      caps.instanceMatrix.needsUpdate = true;
      this.group.add(stalks, caps);
    }

    // Barricadas en círculo alrededor del campamento de duendes
    const palGeom = this.trackGeom(new THREE.BoxGeometry(3.2, 2.4, 0.45));
    const palMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x5c3d22, roughness: 0.95 }),
    );
    const palCount = 12;
    const barricades = new THREE.InstancedMesh(palGeom, palMat, palCount);
    for (let i = 0; i < palCount; i++) {
      if (i % 4 === 0) continue; // dejar entradas al campamento
      const ang = (i / palCount) * Math.PI * 2;
      const bx = -110 + Math.cos(ang) * 20;
      const bz = 100 + Math.sin(ang) * 20;
      const by = getTerrainHeight(bx, bz) + 1.0;
      this.tmpPos.set(bx, by, bz);
      this.tmpEuler.set(0, -ang + Math.PI * 0.5, 0);
      this.tmpQuat.setFromEuler(this.tmpEuler);
      this.tmpScale.setScalar(1);
      this.tmpMatrix.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      barricades.setMatrixAt(i, this.tmpMatrix);
    }
    barricades.instanceMatrix.needsUpdate = true;
    this.group.add(barricades);

    // --- 3. Cráter del OVNI: nave alienígena estrellada + conductos ---
    const ufoGroup = new THREE.Group();
    const ufoX = 132;
    const ufoZ = -96;
    const ufoY = getTerrainHeight(ufoX, ufoZ) + 2.1;
    ufoGroup.position.set(ufoX, ufoY, ufoZ);
    ufoGroup.rotation.set(0.28, -0.5, -0.22);
    ufoGroup.name = 'crashed_ufo_hull';

    const hullMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x5b6b7d, metalness: 0.78, roughness: 0.28 }),
    );
    const disc = new THREE.Mesh(this.trackGeom(new THREE.CylinderGeometry(8.5, 11.2, 2.4, 24)), hullMat);
    disc.castShadow = true;
    ufoGroup.add(disc);

    const domeMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0ea5e9,
        emissiveIntensity: 0.85,
        transparent: true,
        opacity: 0.72,
        roughness: 0.12,
        metalness: 0.4,
      }),
    );
    const cockpit = new THREE.Mesh(
      this.trackGeom(new THREE.SphereGeometry(4.2, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.55)),
      domeMat,
    );
    cockpit.position.y = 0.8;
    ufoGroup.add(cockpit);

    const glowRing = new THREE.Mesh(
      this.trackGeom(new THREE.TorusGeometry(9.8, 0.35, 8, 32)),
      this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0x22d3ee,
          emissive: 0x06b6d4,
          emissiveIntensity: 1.8,
        }),
      ),
    );
    glowRing.rotation.x = Math.PI * 0.5;
    ufoGroup.add(glowRing);
    this.group.add(ufoGroup);

    // Colisionador físico estático para el casco del OVNI
    this.staticBodyHandles.push(
      this.physics.createCylinder(1.6, 10.5, {
        entityId: 300,
        position: { x: ufoX, y: ufoY, z: ufoZ },
        layer: Layer.NON_MOVING,
        motionType: 'static',
      }),
    );

    // --- 4. Santuario de los Mitos: columnas rúnicas y arco ---
    const sx = -105;
    const sz = -105;
    const sy = getTerrainHeight(sx, sz);
    const pillarGeom = this.trackGeom(new THREE.CylinderGeometry(0.95, 1.15, 9.5, 8));
    pillarGeom.translate(0, 4.75, 0);
    const stoneMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x9ca3af, roughness: 0.82, metalness: 0.08 }),
    );
    const goldMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf4c95d,
        emissive: 0xb45309,
        emissiveIntensity: 0.65,
        metalness: 0.6,
        roughness: 0.25,
      }),
    );

    const pillarCount = 8;
    const pillars = new THREE.InstancedMesh(pillarGeom, stoneMat, pillarCount);
    pillars.castShadow = true;
    for (let i = 0; i < pillarCount; i++) {
      const ang = (i / pillarCount) * Math.PI * 2;
      const px = sx + Math.cos(ang) * 16;
      const pz = sz + Math.sin(ang) * 16;
      const py = getTerrainHeight(px, pz) - 0.3;
      this.tmpPos.set(px, py, pz);
      this.tmpQuat.identity();
      this.tmpScale.setScalar(1);
      this.tmpMatrix.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      pillars.setMatrixAt(i, this.tmpMatrix);

      // Colisión física de columna
      this.staticBodyHandles.push(
        this.physics.createCylinder(4.75, 1.05, {
          entityId: 310 + i,
          position: { x: px, y: py + 4.75, z: pz },
          layer: Layer.NON_MOVING,
          motionType: 'static',
        }),
      );
    }
    pillars.instanceMatrix.needsUpdate = true;
    this.group.add(pillars);

    // Arco rúnico central del santuario
    const arch = new THREE.Mesh(this.trackGeom(new THREE.TorusGeometry(6.2, 0.72, 10, 28, Math.PI)), goldMat);
    arch.position.set(sx, sy + 1.0, sz - 6);
    this.group.add(arch);

    // --- 5. Anomalía de los Monolitos: obeliscos levitantes ---
    const monoMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x1e1b2e,
        emissive: 0x6b21a8,
        emissiveIntensity: 0.55,
        metalness: 0.5,
        roughness: 0.3,
      }),
    );
    const monoGeom = this.trackGeom(new THREE.BoxGeometry(2.6, 11.5, 2.6));
    const monoCount = 7;
    for (let i = 0; i < monoCount; i++) {
      const ang = (i / monoCount) * Math.PI * 2;
      const dist = i === 0 ? 0 : 20;
      const mx = ZERO_G_ZONE_CENTER.x + Math.cos(ang) * dist;
      const mz = ZERO_G_ZONE_CENTER.z + Math.sin(ang) * dist;
      const my = getTerrainHeight(mx, mz) + (i === 0 ? 14 : 9 + (i % 3) * 3);
      const mono = new THREE.Mesh(monoGeom, monoMat);
      mono.position.set(mx, my, mz);
      mono.scale.set(i === 0 ? 1.55 : 1, i === 0 ? 1.55 : 0.9 + (i % 3) * 0.25, i === 0 ? 1.55 : 1);
      mono.userData.baseY = my;
      mono.userData.phase = i * 1.1;
      mono.rotation.y = ang;
      this.group.add(mono);
      this.floatingMonoliths.push(mono);
    }

    // --- 6. Rocas dispersas (InstancedMesh) ---
    const rockGeom = this.trackGeom(new THREE.DodecahedronGeometry(1.15, 0));
    const rockMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x5c616b, roughness: 0.92, metalness: 0.05 }),
    );
    const rockCount = 90;
    const rocks = new THREE.InstancedMesh(rockGeom, rockMat, rockCount);
    for (let i = 0; i < rockCount; i++) {
      const rx = (rng() * 2 - 1) * 210;
      const rz = (rng() * 2 - 1) * 210;
      if (Math.hypot(rx, rz) < 10) continue;
      const ry = getTerrainHeight(rx, rz) + 0.3;
      this.tmpPos.set(rx, ry, rz);
      this.tmpEuler.set(rng() * 3, rng() * 3, rng() * 3);
      this.tmpQuat.setFromEuler(this.tmpEuler);
      this.tmpScale.set(0.7 + rng() * 1.4, 0.5 + rng() * 0.9, 0.7 + rng() * 1.4);
      this.tmpMatrix.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      rocks.setMatrixAt(i, this.tmpMatrix);
    }
    rocks.instanceMatrix.needsUpdate = true;
    this.group.add(rocks);
  }

  private buildSanctuaryHingeDoor(): { hinge: HingeDoorHandle; mesh: THREE.Mesh } {
    const dx = -105;
    const dz = -92;
    const dy = getTerrainHeight(dx, dz) + 2.4;
    const size = { x: 4.2, y: 4.4, z: 0.45 };

    const hinge = this.physics.createHingeDoor({
      entityId: 400,
      position: { x: dx, y: dy, z: dz },
      size,
      limitsMin: -Math.PI * 0.55,
      limitsMax: Math.PI * 0.55,
      maxFrictionTorque: 1.0,
      mass: 35,
    });

    const mesh = new THREE.Mesh(
      this.trackGeom(new THREE.BoxGeometry(size.x, size.y, size.z)),
      this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0xb08a3e,
          emissive: 0x452f09,
          emissiveIntensity: 0.4,
          metalness: 0.45,
          roughness: 0.38,
        }),
      ),
    );
    mesh.position.set(dx, dy, dz);
    mesh.castShadow = true;
    mesh.name = 'sanctuary_hinge_door';
    this.group.add(mesh);

    return { hinge, mesh };
  }

  private buildDynamicShowcaseProps(): void {
    // 1. Cajas y esferas dinámicas alrededor del Claro del Despertar (spawn)
    const crateGeom = this.trackGeom(new THREE.BoxGeometry(1.1, 1.1, 1.1));
    const crateMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xd99b52,
        emissive: 0x2b1905,
        emissiveIntensity: 0.25,
        roughness: 0.55,
        metalness: 0.2,
      }),
    );

    const spawnDrops: Array<{ x: number; z: number; h: number; kind: DynamicPropKind }> = [
      { x: 4, z: 3, h: 6, kind: 'crate' },
      { x: -3.5, z: 4, h: 9, kind: 'crate' },
      { x: 2, z: -4, h: 12, kind: 'test_sphere' },
      { x: -2, z: -2.5, h: 15, kind: 'test_sphere' },
      { x: 6, z: -1, h: 8, kind: 'test_sphere' },
      { x: -5, z: 1.5, h: 10, kind: 'crate' },
    ];

    for (const d of spawnDrops) {
      const y = getTerrainHeight(d.x, d.z) + d.h;
      this.registerDynamicProp(
        d.kind,
        { x: d.x, y, z: d.z },
        d.kind === 'crate' ? crateGeom : this.testSphereGeom,
        d.kind === 'crate' ? crateMat : this.testSphereMat,
        d.kind === 'crate' ? 0.55 : 0.65,
      );
    }

    // 2. Núcleos alienígenas flotando en el Lago de Plasma (ApplyBuoyancyImpulse real)
    const coreGeom = this.trackGeom(new THREE.SphereGeometry(0.95, 16, 12));
    const coreMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x06b6d4,
        emissiveIntensity: 1.35,
        roughness: 0.18,
        metalness: 0.5,
      }),
    );
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2;
      const dist = 7 + (i % 2) * 8;
      const x = PLASMA_LAKE_CENTER.x + Math.cos(ang) * dist;
      const z = PLASMA_LAKE_CENTER.z + Math.sin(ang) * dist;
      this.registerDynamicProp('plasma_core', { x, y: PLASMA_LAKE_LEVEL + 1.5, z }, coreGeom, coreMat, 0.95);
    }

    // 3. Orbes dentro de la Zona de Gravedad Cero (sensor Jolt + SetGravityFactor(0.15))
    const orbGeom = this.trackGeom(new THREE.IcosahedronGeometry(0.9, 1));
    const orbMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xd8b4fe,
        emissive: 0x9333ea,
        emissiveIntensity: 1.4,
        roughness: 0.2,
        metalness: 0.3,
      }),
    );
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2;
      const x = this.zeroGCenter.x + Math.cos(ang) * 11;
      const z = this.zeroGCenter.z + Math.sin(ang) * 11;
      const y = this.zeroGCenter.y + (i % 3 - 1) * 4;
      const ref = this.registerDynamicProp('zero_g_orb', { x, y, z }, orbGeom, orbMat, 0.9);
      this.physics.setGravityFactor(ref.body, 0.15);
      ref.inLowG = true;
    }
  }

  private registerDynamicProp(
    kind: DynamicPropKind,
    pos: Vec3Like,
    geom: THREE.BufferGeometry,
    mat: THREE.Material,
    radiusOrHalf: number,
  ): DynamicPropRef {
    const entityId = this.nextEntityId++;
    const body =
      kind === 'crate'
        ? this.physics.createBox(
            { x: radiusOrHalf, y: radiusOrHalf, z: radiusOrHalf },
            {
              entityId,
              position: pos,
              layer: Layer.MOVING,
              motionType: 'dynamic',
              restitution: 0.22,
              friction: 0.6,
              mass: 18,
            },
          )
        : this.physics.createSphere(radiusOrHalf, {
            entityId,
            position: pos,
            layer: Layer.MOVING,
            motionType: 'dynamic',
            restitution: kind === 'test_sphere' ? 0.45 : 0.3,
            friction: 0.4,
            mass: kind === 'plasma_core' ? 12 : 10,
            linearDamping: kind === 'zero_g_orb' ? 0.65 : 0.08,
          });

    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.set(pos.x, pos.y, pos.z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);

    const ref: DynamicPropRef = {
      entityId,
      kind,
      body,
      mesh,
      prevPos: new THREE.Vector3(pos.x, pos.y, pos.z),
      currPos: new THREE.Vector3(pos.x, pos.y, pos.z),
      prevQuat: new THREE.Quaternion(),
      currQuat: new THREE.Quaternion(),
      inLowG: false,
    };
    this.dynamicProps.push(ref);
    return ref;
  }

  /** Suelta una nueva esfera dinámica de prueba (ej. tecla Espacio en demo M2). */
  spawnTestSphere(pos: Vec3Like, radius = 0.65): DynamicPropRef {
    // Limitar máximo de esferas dinámicas de demo para evitar saturación en SwiftShader
    const testSpheres = this.dynamicProps.filter((p) => p.kind === 'test_sphere');
    if (testSpheres.length >= 24) {
      const oldest = testSpheres[0];
      this.physics.removeAndDestroyBody(oldest.body);
      this.group.remove(oldest.mesh);
      const idx = this.dynamicProps.indexOf(oldest);
      if (idx >= 0) this.dynamicProps.splice(idx, 1);
    }
    const geom = radius === 0.65 ? this.testSphereGeom : this.trackGeom(new THREE.SphereGeometry(radius, 14, 10));
    return this.registerDynamicProp('test_sphere', pos, geom, this.testSphereMat, radius);
  }

  private buildAmbientSpores(): THREE.Points {
    const rng = createRng(4242);
    const count = 260;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);

    for (let i = 0; i < count; i++) {
      const x = (rng() * 2 - 1) * 190;
      const z = (rng() * 2 - 1) * 190;
      const y = getTerrainHeight(x, z) + 1.5 + rng() * 18;
      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;

      const biome = getBiomeAt(x, z);
      this.tempColor.setHex(BIOME_META[biome].accentColor);
      colors[i * 3] = this.tempColor.r;
      colors[i * 3 + 1] = this.tempColor.g;
      colors[i * 3 + 2] = this.tempColor.b;
    }

    const geom = this.trackGeom(new THREE.BufferGeometry());
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mat = this.trackMat(
      new THREE.PointsMaterial({
        size: 0.75,
        vertexColors: true,
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
      }),
    );
    const points = new THREE.Points(geom, mat);
    points.name = 'ambient_spores';
    this.group.add(points);
    return points;
  }

  // ---------------------------------------------------------------------------
  // Loop de simulación física (60 Hz) e interpolación visual
  // ---------------------------------------------------------------------------

  /** Guarda las poses previas antes de ejecutar physics.step(). */
  snapshotPrevPoses(): void {
    for (let i = 0; i < this.dynamicProps.length; i++) {
      const p = this.dynamicProps[i];
      p.prevPos.copy(p.currPos);
      p.prevQuat.copy(p.currQuat);
    }
  }

  /** Actualiza volúmenes físicos especiales: boyancia del lago y zona 0G. */
  stepPhysicsVolumes(dt: number): void {
    const surfaceNormal = { x: 0, y: 1, z: 0 };
    const fluidVel = { x: 0.25, y: 0, z: -0.15 };

    for (let i = 0; i < this.dynamicProps.length; i++) {
      const p = this.dynamicProps[i];
      const pos = p.currPos;

      // 1. Lago de plasma -> ApplyBuoyancyImpulse real
      const lakeDist = Math.hypot(pos.x - PLASMA_LAKE_CENTER.x, pos.z - PLASMA_LAKE_CENTER.z);
      if (lakeDist <= PLASMA_LAKE_RADIUS && pos.y <= PLASMA_LAKE_LEVEL + 1.5) {
        this.physics.applyBuoyancyImpulse(
          p.body,
          { x: pos.x, y: PLASMA_LAKE_LEVEL, z: pos.z },
          surfaceNormal,
          1.45,
          1.8,
          1.1,
          fluidVel,
          dt,
        );
      }

      // 2. Zona de gravedad cero -> SetGravityFactor(0.15) + vórtice suave
      const dx = pos.x - this.zeroGCenter.x;
      const dy = pos.y - this.zeroGCenter.y;
      const dz = pos.z - this.zeroGCenter.z;
      const insideZeroG = dx * dx + dy * dy + dz * dz <= ZERO_G_ZONE_RADIUS * ZERO_G_ZONE_RADIUS;
      if (insideZeroG !== p.inLowG) {
        p.inLowG = insideZeroG;
        this.physics.setGravityFactor(p.body, insideZeroG ? 0.15 : 1.0);
      }
      if (insideZeroG) {
        const lift = dy < 0 ? 18 : -6;
        this.physics.applyForce(p.body, { x: -dz * 0.65, y: lift, z: dx * 0.65 });
      }
    }
  }

  /** Lee las poses actuales tras physics.step() (cero allocaciones). */
  readPosesFromPhysics(): void {
    for (let i = 0; i < this.dynamicProps.length; i++) {
      const p = this.dynamicProps[i];
      this.physics.getBodyPose(p.body, this.scratchVec, this.scratchQuat);
      p.currPos.set(this.scratchVec.x, this.scratchVec.y, this.scratchVec.z);
      p.currQuat.set(this.scratchQuat.x, this.scratchQuat.y, this.scratchQuat.z, this.scratchQuat.w);
    }

    // Puerta articulada del santuario
    this.physics.getBodyPose(this.hingeDoor.body, this.scratchVec, this.scratchQuat);
    this.doorMesh.position.set(this.scratchVec.x, this.scratchVec.y, this.scratchVec.z);
    this.doorMesh.quaternion.set(
      this.scratchQuat.x,
      this.scratchQuat.y,
      this.scratchQuat.z,
      this.scratchQuat.w,
    );
  }

  /** Interpola visualmente los cuerpos dinámicos usando alpha ∈ [0, 1). */
  syncVisuals(alpha: number): void {
    for (let i = 0; i < this.dynamicProps.length; i++) {
      const p = this.dynamicProps[i];
      this.scratchLerpPos.lerpVectors(p.prevPos, p.currPos, alpha);
      this.scratchLerpQuat.slerpQuaternions(p.prevQuat, p.currQuat, alpha);
      p.mesh.position.copy(this.scratchLerpPos);
      p.mesh.quaternion.copy(this.scratchLerpQuat);
    }
  }

  // ---------------------------------------------------------------------------
  // Atmósfera, ciclo día/noche y depuración
  // ---------------------------------------------------------------------------

  getTimeOfDay(): number {
    return this.timeOfDay;
  }

  setTimeOfDay(hours: number): void {
    this.timeOfDay = ((hours % 24) + 24) % 24;
  }

  getActiveBiomeName(x: number, z: number): string {
    return BIOME_META[getBiomeAt(x, z)].name;
  }

  updateAtmosphere(dt: number, focusPos?: Vec3Like): void {
    this.elapsedTime += dt;
    if (this.dayLengthSeconds > 0 && dt > 0) {
      this.timeOfDay = (this.timeOfDay + (dt / this.dayLengthSeconds) * 24) % 24;
    }

    // Ángulo solar: 6:00 amanecer, 12:00 cenit, 18:00 ocaso, 0:00 medianoche
    const sunAngle = ((this.timeOfDay - 6) / 24) * Math.PI * 2;
    const sunY = Math.sin(sunAngle);
    const sunX = Math.cos(sunAngle);
    const sunZ = 0.35;

    const fx = focusPos?.x ?? 0;
    const fz = focusPos?.z ?? 0;
    this.sunLight.position.set(fx + sunX * 90, Math.max(12, sunY * 110 + 18), fz + sunZ * 90);
    this.sunLight.target.position.set(fx, 4, fz);

    // Mezcla de paletas día / ocaso / noche
    if (sunY >= 0.25) {
      const t = Math.min(1, (sunY - 0.25) / 0.55);
      this.workingTop.lerpColors(this.duskTop, this.dayTop, t);
      this.workingHorizon.lerpColors(this.duskHorizon, this.dayHorizon, t);
      this.sunLight.intensity = 1.45 + t * 0.55;
      this.hemiLight.intensity = 0.65 + t * 0.18;
      this.skyMaterial.uniforms.uStarIntensity.value = 0.0;
    } else if (sunY >= -0.15) {
      const t = (sunY + 0.15) / 0.4;
      this.workingTop.lerpColors(this.nightTop, this.duskTop, t);
      this.workingHorizon.lerpColors(this.nightHorizon, this.duskHorizon, t);
      this.sunLight.intensity = 0.35 + t * 1.1;
      this.hemiLight.intensity = 0.32 + t * 0.33;
      this.skyMaterial.uniforms.uStarIntensity.value = (1 - t) * 0.85;
    } else {
      this.workingTop.copy(this.nightTop);
      this.workingHorizon.copy(this.nightHorizon);
      this.sunLight.intensity = 0.3;
      this.hemiLight.intensity = 0.28;
      this.skyMaterial.uniforms.uStarIntensity.value = 1.0;
    }

    this.skyMaterial.uniforms.uTopColor.value.copy(this.workingTop);
    this.skyMaterial.uniforms.uHorizonColor.value.copy(this.workingHorizon);
    this.skyMaterial.uniforms.uSunDir.value.set(sunX, sunY, sunZ).normalize();

    // Tinte de niebla adaptado al bioma bajo el foco
    const activeBiome = getBiomeAt(fx, fz);
    this.biomeFogColor.setHex(BIOME_META[activeBiome].fogColor);
    this.workingFog.lerpColors(this.biomeFogColor, this.workingHorizon, 0.32);
    this.fog.color.copy(this.workingFog);
    this.fog.density = BIOME_META[activeBiome].fogDensity;

    // Animar lago de plasma, monolitos flotantes, anillos 0G y esporas
    this.plasmaMaterial.uniforms.uTime.value = this.elapsedTime;
    for (let i = 0; i < this.floatingMonoliths.length; i++) {
      const m = this.floatingMonoliths[i];
      m.position.y = (m.userData.baseY as number) + Math.sin(this.elapsedTime * 0.8 + (m.userData.phase as number)) * 1.2;
      m.rotation.y += dt * 0.14;
    }
    for (let i = 0; i < this.anomalyRings.length; i++) {
      this.anomalyRings[i].rotation.z += dt * (i === 0 ? 0.28 : -0.22);
    }
    this.sporePoints.rotation.y = this.elapsedTime * 0.012;
  }

  setQuality(quality: 'low' | 'medium' | 'high'): void {
    if (quality === 'low') {
      this.sunLight.castShadow = false;
      this.sporePoints.visible = false;
    } else if (quality === 'medium') {
      this.sunLight.castShadow = true;
      this.sunLight.shadow.mapSize.set(1024, 1024);
      this.sporePoints.visible = true;
    } else {
      this.sunLight.castShadow = true;
      this.sunLight.shadow.mapSize.set(2048, 2048);
      this.sporePoints.visible = true;
    }
  }

  isDebugOverlayVisible(): boolean {
    return this.debugOverlayVisible;
  }

  setDebugOverlayVisible(visible: boolean): void {
    this.debugOverlayVisible = visible;
    if (visible) {
      this.refreshDebugOverlay();
    } else if (this.debugOverlayLines) {
      this.debugOverlayLines.visible = false;
    }
  }

  refreshDebugOverlay(): void {
    const wf = buildDebugWireframe(this.physics, OpenWorld.DEBUG_MAX_SEGMENTS);
    if (!this.debugOverlayLines) {
      const floatCount = OpenWorld.DEBUG_MAX_SEGMENTS * 6;
      const geom = this.trackGeom(new THREE.BufferGeometry());
      const posAttr = new THREE.BufferAttribute(new Float32Array(floatCount), 3);
      posAttr.setUsage(THREE.DynamicDrawUsage);
      const colAttr = new THREE.BufferAttribute(new Float32Array(floatCount), 3);
      colAttr.setUsage(THREE.DynamicDrawUsage);
      geom.setAttribute('position', posAttr);
      geom.setAttribute('color', colAttr);
      geom.setDrawRange(0, 0);
      const mat = this.trackMat(
        new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9 }),
      );
      this.debugOverlayLines = new THREE.LineSegments(geom, mat);
      this.debugOverlayLines.frustumCulled = false;
      this.debugOverlayLines.name = 'jolt_debug_wireframe';
      this.group.add(this.debugOverlayLines);
    }
    this.debugOverlayLines.visible = true;
    const geom = this.debugOverlayLines.geometry;
    const posAttr = geom.getAttribute('position') as THREE.BufferAttribute;
    const colAttr = geom.getAttribute('color') as THREE.BufferAttribute;
    const posArr = posAttr.array as Float32Array;
    const colArr = colAttr.array as Float32Array;
    const copyLen = Math.min(wf.positions.length, posArr.length);
    if (copyLen > 0) {
      posArr.set(copyLen === wf.positions.length ? wf.positions : wf.positions.subarray(0, copyLen));
      colArr.set(copyLen === wf.colors.length ? wf.colors : wf.colors.subarray(0, copyLen));
      posAttr.needsUpdate = true;
      colAttr.needsUpdate = true;
    }
    geom.setDrawRange(0, Math.floor(copyLen / 6) * 2);
  }

  /** Libera recursos Three.js y cuerpos/constraints Jolt creados por OpenWorld. */
  dispose(): void {
    this.physics.removeConstraint(this.hingeDoor.constraintPtr);
    this.physics.removeAndDestroyBody(this.hingeDoor.body);
    this.physics.removeAndDestroyBody(this.zeroGSensorHandle);

    const toRemove: PhysicsBodyHandle[] = [
      ...this.terrainHandles,
      ...this.staticBodyHandles,
      ...this.dynamicProps.map((p) => p.body),
    ];
    this.physics.removeAndDestroyBodiesBatch(toRemove);

    this.scene.remove(this.group);
    for (const g of this.disposableGeoms) g.dispose();
    for (const m of this.disposableMats) m.dispose();
    this.disposableGeoms.length = 0;
    this.disposableMats.length = 0;
    this.dynamicProps.length = 0;
    this.terrainHandles.length = 0;
    this.staticBodyHandles.length = 0;
  }
}
