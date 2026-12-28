/**
 * Matemática pura y determinista del terreno y biomas de UMBRAL NEXUS.
 * CERO dependencias de Three.js o DOM: compartida de forma idéntica entre
 * Jolt HeightFieldShapeSettings y la geometría BufferGeometry de Three.js.
 */

export const WORLD_SIZE = 512;
export const WORLD_HALF = WORLD_SIZE / 2; // 256 m -> rango [-256, +256]
export const CHUNK_SIZE = 128;
export const CHUNK_SAMPLES = 65; // 2^6 + 1
export const CHUNK_CELL_SIZE = CHUNK_SIZE / (CHUNK_SAMPLES - 1); // 2 m exactos
export const CHUNKS_PER_SIDE = WORLD_SIZE / CHUNK_SIZE; // 4x4 = 16 chunks

export type BiomeId =
  | 'bosque_feerico'
  | 'crater_ovni'
  | 'hueco_duendes'
  | 'santuario_mitos'
  | 'anomalia_monolitos';

export interface BiomeWeights {
  bosque_feerico: number;
  crater_ovni: number;
  hueco_duendes: number;
  santuario_mitos: number;
  anomalia_monolitos: number;
}

export interface BiomeMeta {
  id: BiomeId;
  name: string;
  description: string;
  groundColor: number;
  accentColor: number;
  fogColor: number;
  fogDensity: number;
  skyTint: number;
  ambientTint: number;
}

export interface Vec3Coords {
  x: number;
  y: number;
  z: number;
}

export type LandmarkType =
  | 'spawn'
  | 'ufo_crash'
  | 'goblin_camp'
  | 'myth_shrine'
  | 'zero_g'
  | 'plasma_lake'
  | 'monolith';

export interface WorldLandmark {
  id: string;
  name: string;
  biome: BiomeId;
  position: Vec3Coords;
  radius: number;
  type: LandmarkType;
}

export const BIOME_IDS: readonly BiomeId[] = [
  'bosque_feerico',
  'crater_ovni',
  'hueco_duendes',
  'santuario_mitos',
  'anomalia_monolitos',
] as const;

export const BIOME_META: Record<BiomeId, BiomeMeta> = {
  bosque_feerico: {
    id: 'bosque_feerico',
    name: 'Bosque Feérico',
    description: 'Pradera ancestral de esporas luminosas y ruinas cubiertas de musgo.',
    groundColor: 0x2f6b47,
    accentColor: 0x4df0b0,
    fogColor: 0x16312d,
    fogDensity: 0.0042,
    skyTint: 0x3b8ea5,
    ambientTint: 0x6dd6c0,
  },
  crater_ovni: {
    id: 'crater_ovni',
    name: 'Cráter del OVNI',
    description: 'Cuenca fundida por el impacto de la nave Xenón y un lago de plasma flotante.',
    groundColor: 0x3b4859,
    accentColor: 0x35d6ff,
    fogColor: 0x112536,
    fogDensity: 0.0048,
    skyTint: 0x295f8f,
    ambientTint: 0x5cc9f5,
  },
  hueco_duendes: {
    id: 'hueco_duendes',
    name: 'Hueco de los Duendes',
    description: 'Hondonadas rocosas con hongos gigantes, barricadas y emboscadas de clanes.',
    groundColor: 0x4e4230,
    accentColor: 0xb7e34a,
    fogColor: 0x232418,
    fogDensity: 0.0052,
    skyTint: 0x616b40,
    ambientTint: 0xa3bd60,
  },
  santuario_mitos: {
    id: 'santuario_mitos',
    name: 'Santuario de los Mitos',
    description: 'Meseta escalonada donde reposan columnas rúnicas y guardianes legendarios.',
    groundColor: 0x6e6a78,
    accentColor: 0xf4c95d,
    fogColor: 0x262138,
    fogDensity: 0.004,
    skyTint: 0x6e5c9c,
    ambientTint: 0xd9c28a,
  },
  anomalia_monolitos: {
    id: 'anomalia_monolitos',
    name: 'Anomalía de los Monolitos',
    description: 'Cuenca fracturada de baja gravedad rodeada por obeliscos levitantes.',
    groundColor: 0x2e274a,
    accentColor: 0xc26eff,
    fogColor: 0x1a1333,
    fogDensity: 0.0045,
    skyTint: 0x5c368f,
    ambientTint: 0xb685ff,
  },
};

/** Coordenadas clave de los 5 biomas y volúmenes físicos especiales. */
export const BIOME_CENTERS: Record<BiomeId, { x: number; z: number; radius: number }> = {
  bosque_feerico: { x: 0, z: 0, radius: 115 },
  crater_ovni: { x: 110, z: -110, radius: 105 },
  hueco_duendes: { x: -110, z: 100, radius: 105 },
  santuario_mitos: { x: -105, z: -105, radius: 105 },
  anomalia_monolitos: { x: 110, z: 110, radius: 105 },
};

/** Lago de plasma dentro del Cráter del OVNI (usa ApplyBuoyancyImpulse en Jolt). */
export const PLASMA_LAKE_CENTER = { x: 110, z: -110 };
export const PLASMA_LAKE_RADIUS = 30;
export const PLASMA_LAKE_LEVEL = 1.6;

/** Zona de gravedad cero / baja gravedad en la Anomalía de los Monolitos (mIsSensor = true). */
export const ZERO_G_ZONE_CENTER = { x: 110, z: 110 };
export const ZERO_G_ZONE_RADIUS = 36;
export const ZERO_G_ZONE_HEIGHT_OFFSET = 14;

/** Semilla fija determinista. */
const WORLD_SEED = 133742;

function hash2D(ix: number, iz: number, seed: number): number {
  let h = (ix * 374761393 + iz * 668265263 + seed * 1442695041) | 0;
  h = ((h ^ (h >>> 13)) * 1274126177) | 0;
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967295;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function fade(t: number): number {
  return t * t * (3 - 2 * t);
}

function valueNoise2D(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = fade(x - ix);
  const fz = fade(z - iz);

  const a = hash2D(ix, iz, seed);
  const b = hash2D(ix + 1, iz, seed);
  const c = hash2D(ix, iz + 1, seed);
  const d = hash2D(ix + 1, iz + 1, seed);

  const ab = a + (b - a) * fx;
  const cd = c + (d - c) * fx;
  return (ab + (cd - ab) * fz) * 2 - 1; // [-1, 1]
}

function fbm2D(x: number, z: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoise2D(x * freq, z * freq, seed + i * 97);
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return sum / norm;
}

/** Calcula los pesos normalizados de los 5 biomas en (x, z). */
export function getBiomeWeights(x: number, z: number): BiomeWeights {
  // Pequeño warp orgánico para bordes de bioma naturales sin afectar centros.
  const warpX = valueNoise2D(x * 0.012, z * 0.012, WORLD_SEED + 11) * 14;
  const warpZ = valueNoise2D(x * 0.012 + 5.7, z * 0.012 - 3.1, WORLD_SEED + 23) * 14;
  const wx = x + warpX;
  const wz = z + warpZ;

  // Distancias a cada centro de bioma (usando función inversa suave tipo Voronoi ponderado).
  const raw: Record<BiomeId, number> = {
    bosque_feerico: 0,
    crater_ovni: 0,
    hueco_duendes: 0,
    santuario_mitos: 0,
    anomalia_monolitos: 0,
  };

  let total = 0;
  for (const id of BIOME_IDS) {
    const c = BIOME_CENTERS[id];
    const dx = wx - c.x;
    const dz = wz - c.z;
    const distSq = dx * dx + dz * dz;
    // Leve preferencia al claro central para mantener el spawn amplio.
    const bias = id === 'bosque_feerico' ? 1.18 : 1.0;
    const w = bias * Math.exp(-distSq / (2 * 64 * 64));
    raw[id] = w;
    total += w;
  }

  if (total <= 1e-8) {
    return {
      bosque_feerico: 1,
      crater_ovni: 0,
      hueco_duendes: 0,
      santuario_mitos: 0,
      anomalia_monolitos: 0,
    };
  }

  return {
    bosque_feerico: raw.bosque_feerico / total,
    crater_ovni: raw.crater_ovni / total,
    hueco_duendes: raw.hueco_duendes / total,
    santuario_mitos: raw.santuario_mitos / total,
    anomalia_monolitos: raw.anomalia_monolitos / total,
  };
}

/** Devuelve el bioma dominante en (x, z). */
export function getBiomeAt(x: number, z: number): BiomeId {
  const weights = getBiomeWeights(x, z);
  let bestId: BiomeId = 'bosque_feerico';
  let bestW = -1;
  for (const id of BIOME_IDS) {
    if (weights[id] > bestW) {
      bestW = weights[id];
      bestId = id;
    }
  }
  return bestId;
}

/**
 * Altura determinista del terreno (en metros) para cualquier (x, z).
 * - Spawn `(0, 0)`: meseta suave cerca de `y ≈ 4.0 m`.
 * - Cráter OVNI `(110, -110)`: depresión bajo `PLASMA_LAKE_LEVEL` (`y ≈ -4.2 m`) + borde elevado (`y ≈ 13 m`).
 * - Hueco Duendes `(-110, 100)`: hondonadas rocosas con claro habitable en el centro.
 * - Santuario Mitos `(-105, -105)`: meseta escalonada elevada (`y ≈ 16 m`).
 * - Anomalía Monolitos `(110, 110)`: cuencas anilladas con núcleo plano para obeliscos flotantes.
 */
export function getTerrainHeight(x: number, z: number): number {
  const baseNoise = fbm2D(x * 0.008, z * 0.008, 4, WORLD_SEED);
  const detailNoise = fbm2D(x * 0.032, z * 0.032, 3, WORLD_SEED + 73);
  const ridgeNoise = 1 - Math.abs(fbm2D(x * 0.018, z * 0.018, 3, WORLD_SEED + 151));

  // Altura base ondulada.
  let h = 4.2 + baseNoise * 5.2 + detailNoise * 1.1;

  // --- 1. Bosque Feérico: claro suave alrededor del spawn (0, 0) ---
  {
    const d = Math.hypot(x, z);
    const flatBlend = 1 - smoothstep(14, 48, d);
    const spawnHeight = 4.0 + detailNoise * 0.25;
    h = h * (1 - flatBlend) + spawnHeight * flatBlend;
  }

  // --- 2. Cráter del OVNI (NE: 110, -110): cuenca de lago de plasma + borde elevado ---
  {
    const d = Math.hypot(x - 110, z + 110);
    const outerInfluence = 1 - smoothstep(55, 110, d);
    if (outerInfluence > 0) {
      // Depresión interna del lago de plasma (y ≈ -4.2 m en centro).
      const bowl = 1 - smoothstep(12, 40, d);
      // Borde anular del impacto (pico en d ≈ 48 m).
      const rimDist = (d - 48) / 14;
      const rim = Math.exp(-rimDist * rimDist) * 10.5;
      const craterHeight = 3.2 + detailNoise * 0.8 + rim - bowl * 7.6;
      h = h * (1 - outerInfluence) + craterHeight * outerInfluence;
    }
  }

  // --- 3. Hueco de los Duendes (SW: -110, 100): crestas rocosas + claro de campamento ---
  {
    const d = Math.hypot(x + 110, z - 100);
    const outerInfluence = 1 - smoothstep(52, 105, d);
    if (outerInfluence > 0) {
      const hollow = 1 - smoothstep(8, 34, d);
      const ridgeRing = Math.exp(-Math.pow((d - 44) / 18, 2)) * (5.0 + ridgeNoise * 4.5);
      const goblinHeight = 2.8 + ridgeRing + detailNoise * 1.6 - hollow * 2.2;
      h = h * (1 - outerInfluence) + goblinHeight * outerInfluence;
    }
  }

  // --- 4. Santuario de los Mitos (NW: -105, -105): meseta escalonada elevada ---
  {
    const d = Math.hypot(x + 105, z + 105);
    const outerInfluence = 1 - smoothstep(52, 105, d);
    if (outerInfluence > 0) {
      const terrace1 = 1 - smoothstep(42, 62, d);
      const terrace2 = 1 - smoothstep(20, 34, d);
      const shrineHeight = 4.6 + terrace1 * 5.8 + terrace2 * 5.8 + detailNoise * 0.35;
      h = h * (1 - outerInfluence) + shrineHeight * outerInfluence;
    }
  }

  // --- 5. Anomalía de los Monolitos (SE: 110, 110): cuencas anilladas ---
  {
    const d = Math.hypot(x - 110, z - 110);
    const outerInfluence = 1 - smoothstep(56, 110, d);
    if (outerInfluence > 0) {
      const rings = Math.sin(d * 0.24) * 1.8 * (1 - smoothstep(10, 58, d));
      const coreFlat = 1 - smoothstep(10, 26, d);
      const anomalyHeight =
        3.5 + rings + detailNoise * 0.7 * (1 - coreFlat) - coreFlat * 1.2 + ridgeNoise * 1.4;
      h = h * (1 - outerInfluence) + anomalyHeight * outerInfluence;
    }
  }

  // --- Borde natural del mapa (cordillera perimetral en los últimos 26 m) ---
  const edgeDist = Math.max(Math.abs(x), Math.abs(z));
  if (edgeDist > WORLD_HALF - 34) {
    const borderT = smoothstep(WORLD_HALF - 34, WORLD_HALF, edgeDist);
    h += borderT * borderT * (14 + ridgeNoise * 8);
  }

  return h;
}

/** Normal unitaria aproximada por diferencias finitas centrales. */
export function getTerrainNormal(x: number, z: number, eps = 0.5): Vec3Coords {
  const hL = getTerrainHeight(x - eps, z);
  const hR = getTerrainHeight(x + eps, z);
  const hD = getTerrainHeight(x, z - eps);
  const hU = getTerrainHeight(x, z + eps);

  const nx = hL - hR;
  const ny = 2 * eps;
  const nz = hD - hU;
  const len = Math.hypot(nx, ny, nz) || 1;
  return { x: nx / len, y: ny / len, z: nz / len };
}

/** Muestrea un chunk cuadrado `CHUNK_SAMPLES × CHUNK_SAMPLES` compatible con Jolt HeightField. */
export function sampleChunkHeights(chunkX: number, chunkZ: number): Float32Array {
  const startX = -WORLD_HALF + chunkX * CHUNK_SIZE;
  const startZ = -WORLD_HALF + chunkZ * CHUNK_SIZE;
  const samples = new Float32Array(CHUNK_SAMPLES * CHUNK_SAMPLES);

  for (let gz = 0; gz < CHUNK_SAMPLES; gz++) {
    const wz = startZ + gz * CHUNK_CELL_SIZE;
    const rowOffset = gz * CHUNK_SAMPLES;
    for (let gx = 0; gx < CHUNK_SAMPLES; gx++) {
      const wx = startX + gx * CHUNK_CELL_SIZE;
      samples[rowOffset + gx] = getTerrainHeight(wx, wz);
    }
  }
  return samples;
}

/** Landmarks principales del mundo (coordenadas Y calculadas desde getTerrainHeight). */
export const WORLD_LANDMARKS: WorldLandmark[] = [
  {
    id: 'spawn_claro',
    name: 'Claro del Despertar',
    biome: 'bosque_feerico',
    position: { x: 0, y: getTerrainHeight(0, 0), z: 0 },
    radius: 18,
    type: 'spawn',
  },
  {
    id: 'crater_ovni',
    name: 'Restos de la Nave Xenón',
    biome: 'crater_ovni',
    position: { x: 132, y: getTerrainHeight(132, -96), z: -96 },
    radius: 22,
    type: 'ufo_crash',
  },
  {
    id: 'lago_plasma',
    name: 'Lago de Plasma Flotante',
    biome: 'crater_ovni',
    position: { x: PLASMA_LAKE_CENTER.x, y: PLASMA_LAKE_LEVEL, z: PLASMA_LAKE_CENTER.z },
    radius: PLASMA_LAKE_RADIUS,
    type: 'plasma_lake',
  },
  {
    id: 'campamento_duendes',
    name: 'Hondonada del Clan Musgo',
    biome: 'hueco_duendes',
    position: { x: -110, y: getTerrainHeight(-110, 100), z: 100 },
    radius: 26,
    type: 'goblin_camp',
  },
  {
    id: 'santuario_mitos',
    name: 'Altar de los Mitos Antiguos',
    biome: 'santuario_mitos',
    position: { x: -105, y: getTerrainHeight(-105, -105), z: -105 },
    radius: 24,
    type: 'myth_shrine',
  },
  {
    id: 'zona_cero_g',
    name: 'Núcleo de Gravedad Cero',
    biome: 'anomalia_monolitos',
    position: {
      x: ZERO_G_ZONE_CENTER.x,
      y: getTerrainHeight(ZERO_G_ZONE_CENTER.x, ZERO_G_ZONE_CENTER.z) + ZERO_G_ZONE_HEIGHT_OFFSET,
      z: ZERO_G_ZONE_CENTER.z,
    },
    radius: ZERO_G_ZONE_RADIUS,
    type: 'zero_g',
  },
  {
    id: 'gran_monolito',
    name: 'Monolito del Umbral',
    biome: 'anomalia_monolitos',
    position: { x: 110, y: getTerrainHeight(110, 110) + 12, z: 110 },
    radius: 16,
    type: 'monolith',
  },
];
