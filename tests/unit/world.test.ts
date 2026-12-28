import { afterEach, describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../../src/physics';
import {
  BIOME_IDS,
  CHUNK_CELL_SIZE,
  CHUNK_SAMPLES,
  CHUNK_SIZE,
  CHUNKS_PER_SIDE,
  PLASMA_LAKE_CENTER,
  PLASMA_LAKE_LEVEL,
  WORLD_HALF,
  WORLD_LANDMARKS,
  getBiomeAt,
  getBiomeWeights,
  getTerrainHeight,
  getTerrainNormal,
  sampleChunkHeights,
} from '../../src/world/terrainMath';

let world: PhysicsWorld | null = null;

afterEach(() => {
  if (world) {
    world.dispose();
    world = null;
  }
});

describe('terrainMath (5 biomas deterministas)', () => {
  it('es determinista y produce alturas finitas en todo el mapa', () => {
    for (let z = -WORLD_HALF; z <= WORLD_HALF; z += 32) {
      for (let x = -WORLD_HALF; x <= WORLD_HALF; x += 32) {
        const h1 = getTerrainHeight(x, z);
        const h2 = getTerrainHeight(x, z);
        expect(Number.isFinite(h1)).toBe(true);
        expect(h1).toBe(h2);
      }
    }
  });

  it('expone los 5 biomas requeridos y pesos normalizados que suman 1', () => {
    const found = new Set<string>();
    const probes: Array<[number, number, string]> = [
      [0, 0, 'bosque_feerico'],
      [110, -110, 'crater_ovni'],
      [-110, 100, 'hueco_duendes'],
      [-105, -105, 'santuario_mitos'],
      [110, 110, 'anomalia_monolitos'],
    ];

    for (const [x, z, expected] of probes) {
      const b = getBiomeAt(x, z);
      expect(b).toBe(expected);
      found.add(b);

      const w = getBiomeWeights(x, z);
      const sum =
        w.bosque_feerico +
        w.crater_ovni +
        w.hueco_duendes +
        w.santuario_mitos +
        w.anomalia_monolitos;
      expect(sum).toBeCloseTo(1.0, 5);
    }

    expect(found.size).toBe(BIOME_IDS.length);
  });

  it('esculpe la depresión del lago de plasma y la meseta elevada del santuario', () => {
    const lakeBed = getTerrainHeight(PLASMA_LAKE_CENTER.x, PLASMA_LAKE_CENTER.z);
    const craterRim = getTerrainHeight(PLASMA_LAKE_CENTER.x + 48, PLASMA_LAKE_CENTER.z);
    expect(lakeBed).toBeLessThan(PLASMA_LAKE_LEVEL);
    expect(craterRim).toBeGreaterThan(PLASMA_LAKE_LEVEL + 4);

    const shrineTop = getTerrainHeight(-105, -105);
    const spawnH = getTerrainHeight(0, 0);
    expect(shrineTop).toBeGreaterThan(spawnH + 8);
  });

  it('calcula normales unitarias en distintos puntos', () => {
    const pts: Array<[number, number]> = [
      [0, 0],
      [60, -40],
      [135, -110],
      [-105, -80],
      [-110, 115],
      [115, 120],
    ];
    for (const [x, z] of pts) {
      const n = getTerrainNormal(x, z);
      const len = Math.hypot(n.x, n.y, n.z);
      expect(len).toBeCloseTo(1.0, 4);
      expect(n.y).toBeGreaterThan(0);
    }
  });

  it('coincide con raycasts reales de Jolt HeightField dentro de < 0.15 m', async () => {
    world = await PhysicsWorld.create({ debug: true });

    const handles = [];
    let eid = 10;
    for (let cz = 0; cz < CHUNKS_PER_SIDE; cz++) {
      for (let cx = 0; cx < CHUNKS_PER_SIDE; cx++) {
        const startX = -WORLD_HALF + cx * CHUNK_SIZE;
        const startZ = -WORLD_HALF + cz * CHUNK_SIZE;
        const samples = sampleChunkHeights(cx, cz);
        handles.push(
          world.createHeightField(
            `chunk_${cx}_${cz}`,
            samples,
            CHUNK_SAMPLES,
            CHUNK_CELL_SIZE,
            { x: startX, y: 0, z: startZ },
            eid++,
            false,
          ),
        );
      }
    }
    world.addBodiesBatch(handles, false);
    world.optimizeBroadPhase();

    // Puntos de prueba sobre nodos de la grilla (donde HeightField y función deben ser casi idénticos)
    const testPoints: Array<[number, number]> = [
      [0, 0],
      [16, -24],
      [110, -110],
      [148, -110],
      [-110, 100],
      [-105, -105],
      [110, 110],
      [-192, 64],
      [64, 192],
    ];

    for (const [x, z] of testPoints) {
      const expectedY = getTerrainHeight(x, z);
      const hit = world.castRay({ x, y: 120, z }, { x: 0, y: -1, z: 0 }, 240);
      expect(hit).not.toBeNull();
      expect(Math.abs(hit!.position.y - expectedY)).toBeLessThan(0.15);
    }

    // Verificar landmarks declarados
    expect(WORLD_LANDMARKS.length).toBeGreaterThanOrEqual(7);
  });
});
