import { afterEach, describe, expect, it } from 'vitest';
import {
  FIXED_DT,
  Layer,
  PhysicsWorld,
  buildDebugWireframe,
  type PhysicsBodyHandle,
} from '../../src/physics';

let world: PhysicsWorld | null = null;

afterEach(() => {
  if (world) {
    world.dispose();
    world = null;
  }
});

describe('PhysicsWorld (jolt-physics debug-wasm-compat)', () => {
  it('crea y destruye 10 cuerpos con BodyIDs y poses únicos (sin aliasing WebIDL)', async () => {
    world = await PhysicsWorld.create({ debug: true });

    const handles: PhysicsBodyHandle[] = [];
    for (let i = 0; i < 10; i++) {
      handles.push(
        world.createSphere(0.5, {
          entityId: 100 + i,
          position: { x: i * 3, y: 5 + i, z: 0 },
          motionType: 'dynamic',
          layer: Layer.MOVING,
        }),
      );
    }

    const seqSet = new Set(handles.map((h) => h.indexAndSeq));
    const idSet = new Set(handles.map((h) => h.id));
    expect(seqSet.size).toBe(10);
    expect(idSet.size).toBe(10);

    const pos = { x: 0, y: 0, z: 0 };
    for (let i = 0; i < handles.length; i++) {
      world.getBodyPose(handles[i], pos);
      expect(pos.x).toBeCloseTo(i * 3, 2);
      expect(pos.y).toBeCloseTo(5 + i, 2);
    }
    expect(world.getBodyCount()).toBe(10);
  });

  it('deja caer una esfera y una caja y las estabiliza sobre un suelo plano y un HeightField', async () => {
    world = await PhysicsWorld.create({ debug: true });

    // Suelo plano en y = 0 (tope en y = 0, centro en y = -0.5)
    world.createBox(
      { x: 25, y: 0.5, z: 25 },
      {
        entityId: 1,
        position: { x: 0, y: -0.5, z: 0 },
        motionType: 'static',
        layer: Layer.NON_MOVING,
      },
    );

    const sphere = world.createSphere(0.5, {
      entityId: 2,
      position: { x: -2, y: 4, z: 0 },
      motionType: 'dynamic',
      restitution: 0.1,
    });
    const box = world.createBox(
      { x: 0.5, y: 0.5, z: 0.5 },
      {
        entityId: 3,
        position: { x: 2, y: 4, z: 0 },
        motionType: 'dynamic',
        restitution: 0.05,
      },
    );

    // HeightField plano en y = 2.0 desplazado en X
    const n = 9;
    const hfSamples = new Float32Array(n * n).fill(2.0);
    world.createHeightField('flat_hf', hfSamples, n, 2.0, { x: 40, y: 0, z: -8 }, 4);
    const hfSphere = world.createSphere(0.5, {
      entityId: 5,
      position: { x: 48, y: 6, z: 0 },
      motionType: 'dynamic',
      restitution: 0.05,
    });

    world.optimizeBroadPhase();
    for (let i = 0; i < 180; i++) {
      world.step(FIXED_DT, 1);
    }

    const pos = { x: 0, y: 0, z: 0 };
    world.getBodyPose(sphere, pos);
    expect(pos.y).toBeGreaterThan(0.45);
    expect(pos.y).toBeLessThan(0.58);

    world.getBodyPose(box, pos);
    expect(pos.y).toBeGreaterThan(0.45);
    expect(pos.y).toBeLessThan(0.58);

    world.getBodyPose(hfSphere, pos);
    expect(pos.y).toBeGreaterThan(2.45);
    expect(pos.y).toBeLessThan(2.58);
  });

  it('mapea entityId de 32 bits en ida y vuelta con castRay y devuelve null al fallar', async () => {
    world = await PhysicsWorld.create({ debug: true });

    const targetEntityId = 424242;
    const box = world.createBox(
      { x: 2, y: 2, z: 2 },
      {
        entityId: targetEntityId,
        position: { x: 0, y: 2, z: -10 },
        motionType: 'static',
        layer: Layer.NON_MOVING,
      },
    );
    world.optimizeBroadPhase();

    const hit = world.castRay({ x: 0, y: 2, z: 0 }, { x: 0, y: 0, z: -1 }, 30);
    expect(hit).not.toBeNull();
    expect(hit!.entityId).toBe(targetEntityId);
    expect(hit!.indexAndSeq).toBe(box.indexAndSeq);
    expect(hit!.distance).toBeCloseTo(8.0, 1);
    expect(hit!.normal.z).toBeGreaterThan(0.9);

    // Ignorar el cuerpo debe producir fallo
    const ignored = world.castRay({ x: 0, y: 2, z: 0 }, { x: 0, y: 0, z: -1 }, 30, box.indexAndSeq);
    expect(ignored).toBeNull();

    // Dirección opuesta debe devolver null
    const miss = world.castRay({ x: 0, y: 2, z: 0 }, { x: 0, y: 0, z: 1 }, 30);
    expect(miss).toBeNull();
  });

  it('no presenta fuga monotónica de memoria en 500 ciclos spawn/destroy', async () => {
    world = await PhysicsWorld.create({ debug: true });

    // Calentar pool interno
    for (let i = 0; i < 20; i++) {
      const h = world.createBox(
        { x: 0.5, y: 0.5, z: 0.5 },
        { entityId: 1000 + i, position: { x: 0, y: 2, z: 0 }, motionType: 'dynamic' },
      );
      world.step(FIXED_DT, 1);
      world.removeAndDestroyBody(h);
    }
    const freeAfterWarmup = world.getFreeMemory();

    for (let i = 0; i < 500; i++) {
      const h = world.createBox(
        { x: 0.4, y: 0.4, z: 0.4 },
        { entityId: 2000 + i, position: { x: (i % 5) * 2, y: 3, z: 0 }, motionType: 'dynamic' },
      );
      if (i % 25 === 0) world.step(FIXED_DT, 1);
      world.removeAndDestroyBody(h);
    }
    const freeAfter500 = world.getFreeMemory();

    expect(world.getBodyCount()).toBe(0);
    // Tolerancia acotada (la memoria libre no debe drenarse significativamente)
    expect(freeAfterWarmup - freeAfter500).toBeLessThan(65536);
  });

  it('soporta streaming en lote ArrayBodyID (16 cuerpos agregados y luego 0 restantes)', async () => {
    world = await PhysicsWorld.create({ debug: true });

    const handles: PhysicsBodyHandle[] = [];
    for (let i = 0; i < 16; i++) {
      handles.push(
        world.createBox(
          { x: 1, y: 1, z: 1 },
          {
            entityId: 500 + i,
            position: { x: i * 3, y: 0, z: 0 },
            motionType: 'static',
            layer: Layer.NON_MOVING,
            addToWorld: false,
          },
        ),
      );
    }

    expect(world.getInWorldBodyCount()).toBe(0);
    expect(world.getBodyCount()).toBe(16);
    world.addBodiesBatch(handles, false);
    world.optimizeBroadPhase();
    expect(world.getInWorldBodyCount()).toBe(16);
    expect(world.getBodyCount()).toBe(16);

    world.removeAndDestroyBodiesBatch(handles);
    expect(world.getInWorldBodyCount()).toBe(0);
    expect(world.getBodyCount()).toBe(0);
  });

  it('overlapSphere detecta cuerpos dinámicos dentro del radio sensor', async () => {
    world = await PhysicsWorld.create({ debug: true });

    world.createSensorSphere({ x: 0, y: 5, z: 0 }, 8, 900);
    world.createSphere(0.6, {
      entityId: 901,
      position: { x: 2, y: 5, z: 1 },
      layer: Layer.MOVING,
      motionType: 'dynamic',
    });
    world.createSphere(0.6, {
      entityId: 902,
      position: { x: 40, y: 5, z: 0 },
      layer: Layer.MOVING,
      motionType: 'dynamic',
    });
    world.optimizeBroadPhase();

    const hits = world.overlapSphere({ x: 0, y: 5, z: 0 }, 8, [Layer.MOVING]);
    expect(hits).toContain(901);
    expect(hits).not.toContain(902);
  });

  it('applyBuoyancyImpulse eleva un cuerpo sumergido hacia la superficie de plasma', async () => {
    world = await PhysicsWorld.create({ debug: true });

    const core = world.createSphere(0.8, {
      entityId: 777,
      position: { x: 0, y: 0, z: 0 },
      motionType: 'dynamic',
      mass: 10,
      linearDamping: 0.2,
    });
    const surfaceY = 4.0;
    const startPos = { x: 0, y: 0, z: 0 };
    world.getBodyPose(core, startPos);

    let appliedAny = false;
    for (let i = 0; i < 120; i++) {
      const ok = world.applyBuoyancyImpulse(
        core,
        { x: 0, y: surfaceY, z: 0 },
        { x: 0, y: 1, z: 0 },
        1.8,
        1.5,
        1.0,
        { x: 0, y: 0, z: 0 },
        FIXED_DT,
      );
      if (ok) appliedAny = true;
      world.step(FIXED_DT, 1);
    }

    const endPos = { x: 0, y: 0, z: 0 };
    world.getBodyPose(core, endPos);
    expect(appliedAny).toBe(true);
    expect(endPos.y).toBeGreaterThan(startPos.y + 1.5);
  });

  it('createHingeDoor gira al aplicar un impulso lateral', async () => {
    world = await PhysicsWorld.create({ debug: true });

    const door = world.createHingeDoor({
      entityId: 888,
      position: { x: 2, y: 2, z: 0 },
      size: { x: 4, y: 3, z: 0.4 },
      pivot: { x: 0, y: 2, z: 0 },
      limitsMin: -Math.PI * 0.5,
      limitsMax: Math.PI * 0.5,
      maxFrictionTorque: 0.2,
      mass: 20,
    });

    const initialAngle = world.getHingeAngle(door.constraintPtr);
    world.applyImpulse(door.body, { x: 0, y: 0, z: 60 }, { x: 3.8, y: 2, z: 0 });
    for (let i = 0; i < 45; i++) {
      world.step(FIXED_DT, 1);
    }
    const finalAngle = world.getHingeAngle(door.constraintPtr);
    expect(Math.abs(finalAngle - initialAngle)).toBeGreaterThan(0.15);
  });

  it('buildDebugWireframe genera segmentos válidos desde ShapeGetTriangles', async () => {
    world = await PhysicsWorld.create({ debug: true });
    world.createBox(
      { x: 1, y: 1, z: 1 },
      { entityId: 123, position: { x: 0, y: 3, z: 0 }, motionType: 'dynamic' },
    );
    world.optimizeBroadPhase();
    const wf = buildDebugWireframe(world, 1000);
    expect(wf.segmentCount).toBeGreaterThan(0);
    expect(wf.positions.length).toBe(wf.segmentCount * 6);
    expect(wf.colors.length).toBe(wf.segmentCount * 6);
  });
});
