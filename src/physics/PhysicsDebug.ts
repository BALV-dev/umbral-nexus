/**
 * Extracción pura de segmentos wireframe para depuración física compatible
 * tanto con `wasm-compat` (vía ShapeGetTriangles) como con `debug-wasm-compat`.
 * CERO dependencias de DOM ni Three.js.
 */
import type { PhysicsWorld } from './PhysicsWorld';
import { Layer } from './types';

export interface DebugWireframeData {
  /** Pares de vértices (x1, y1, z1, x2, y2, z2) en espacio de mundo. */
  positions: Float32Array;
  /** Colores RGB por vértice (0..1) acordes a la capa de colisión. */
  colors: Float32Array;
  /** Número total de segmentos extraídos. */
  segmentCount: number;
}

const LAYER_COLORS: Record<Layer, readonly [number, number, number]> = {
  [Layer.NON_MOVING]: [0.35, 0.55, 0.65],
  [Layer.MOVING]: [0.25, 0.95, 0.65],
  [Layer.PLAYER]: [0.2, 0.78, 1.0],
  [Layer.ENEMY]: [1.0, 0.35, 0.35],
  [Layer.PROJECTILE]: [1.0, 0.85, 0.2],
  [Layer.VEHICLE]: [0.75, 0.45, 1.0],
  [Layer.SENSOR]: [0.95, 0.45, 1.0],
};

/**
 * Extrae las aristas de los cuerpos dinámicos/sensores usando `Jolt.ShapeGetTriangles`,
 * que funciona en producción (`wasm-compat`) sin requerir `DebugRendererJS`.
 */
export function buildDebugWireframe(world: PhysicsWorld, maxSegments = 8000): DebugWireframeData {
  const Jolt = world.Jolt;
  const { bodyLockNoLock, bodies } = world.getInternalForDebug();

  const positions = new Float32Array(maxSegments * 6);
  const colors = new Float32Array(maxSegments * 6);
  let segCount = 0;

  const box = new Jolt.AABox();
  const minV = new Jolt.Vec3(-1000, -1000, -1000);
  const maxV = new Jolt.Vec3(1000, 1000, 1000);
  box.mMin = minV;
  box.mMax = maxV;

  const posCOM = new Jolt.Vec3(0, 0, 0);
  const rotQ = new Jolt.Quat(0, 0, 0, 1);
  const scaleV = new Jolt.Vec3(1, 1, 1);

  for (let i = 0; i < bodies.length && segCount < maxSegments; i++) {
    const handle = bodies[i];
    const bid = new Jolt.BodyID(handle.indexAndSeq);
    const body = bodyLockNoLock.TryGetBody(bid);
    Jolt.destroy(bid);
    if (Jolt.getPointer(body) === 0) continue;

    const comPos = body.GetCenterOfMassPosition();
    const rot = body.GetRotation();
    posCOM.Set(comPos.GetX(), comPos.GetY(), comPos.GetZ());
    rotQ.Set(rot.GetX(), rot.GetY(), rot.GetZ(), rot.GetW());

    const shape = body.GetShape();
    const getter = new Jolt.ShapeGetTriangles(shape, box, posCOM, rotQ, scaleV);
    const numTris = getter.GetNumTriangles();
    const ptr = getter.GetVerticesData();
    const floatOffset = ptr >>> 2;
    const [cr, cg, cb] = LAYER_COLORS[handle.layer] ?? [1, 1, 1];

    for (let t = 0; t < numTris && segCount + 3 <= maxSegments; t++) {
      const base = floatOffset + t * 9;
      const ax = Jolt.HEAPF32[base];
      const ay = Jolt.HEAPF32[base + 1];
      const az = Jolt.HEAPF32[base + 2];
      const bx = Jolt.HEAPF32[base + 3];
      const by = Jolt.HEAPF32[base + 4];
      const bz = Jolt.HEAPF32[base + 5];
      const cx = Jolt.HEAPF32[base + 6];
      const cy = Jolt.HEAPF32[base + 7];
      const cz = Jolt.HEAPF32[base + 8];

      const edges: ReadonlyArray<readonly [number, number, number, number, number, number]> = [
        [ax, ay, az, bx, by, bz],
        [bx, by, bz, cx, cy, cz],
        [cx, cy, cz, ax, ay, az],
      ];

      for (let e = 0; e < 3; e++) {
        const dst = segCount * 6;
        const [x0, y0, z0, x1, y1, z1] = edges[e];
        positions[dst] = x0;
        positions[dst + 1] = y0;
        positions[dst + 2] = z0;
        positions[dst + 3] = x1;
        positions[dst + 4] = y1;
        positions[dst + 5] = z1;

        colors[dst] = cr;
        colors[dst + 1] = cg;
        colors[dst + 2] = cb;
        colors[dst + 3] = cr;
        colors[dst + 4] = cg;
        colors[dst + 5] = cb;
        segCount++;
      }
    }

    Jolt.destroy(getter);
  }

  Jolt.destroy(scaleV);
  Jolt.destroy(rotQ);
  Jolt.destroy(posCOM);
  Jolt.destroy(maxV);
  Jolt.destroy(minV);
  Jolt.destroy(box);

  return {
    positions: positions.subarray(0, segCount * 6),
    colors: colors.subarray(0, segCount * 6),
    segmentCount: segCount,
  };
}
