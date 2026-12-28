import { afterEach, describe, expect, it } from 'vitest';
import { FIXED_DT, Layer, PhysicsWorld } from '../../src/physics';
import { getTerrainHeight } from '../../src/world/terrainMath';
import { PlayerController } from '../../src/entities/PlayerController';
import { PIDController } from '../../src/entities/PIDHover';

let world: PhysicsWorld | null = null;
let player: PlayerController | null = null;

afterEach(() => {
  // ORDEN ESTRICTO: destruir CharacterVirtual ANTES de physics.dispose()
  if (player) {
    player.dispose();
    player = null;
  }
  if (world) {
    world.dispose();
    world = null;
  }
});

describe('PlayerController (Jolt CharacterVirtual en debug-wasm-compat)', () => {
  it('cae por gravedad a OnGround, camina cambiando x/z, salta y vuelve a OnGround', async () => {
    world = await PhysicsWorld.create({ debug: true });

    // Suelo plano amplio en y = 0 (tope en y = 0)
    world.createBox(
      { x: 40, y: 0.5, z: 40 },
      {
        entityId: 1,
        position: { x: 0, y: -0.5, z: 0 },
        motionType: 'static',
        layer: Layer.NON_MOVING,
      },
    );
    world.optimizeBroadPhase();

    player = new PlayerController(world, {
      position: { x: 0, y: 3.5, z: 0 },
    });

    const idleInput = { moveX: 0, moveZ: 0, cameraYaw: 0 };
    for (let i = 0; i < 90; i++) {
      player.update(FIXED_DT, idleInput);
      world.step(FIXED_DT, 1);
    }

    const posSettled = player.getPosition();
    expect(player.isGrounded()).toBe(true);
    expect(posSettled.y).toBeGreaterThan(-0.08);
    expect(posSettled.y).toBeLessThan(0.12);

    // Caminar hacia delante (-Z con cameraYaw=0)
    const walkInput = { moveX: 0, moveZ: 1, cameraYaw: 0, sprint: true };
    for (let i = 0; i < 40; i++) {
      player.update(FIXED_DT, walkInput);
      world.step(FIXED_DT, 1);
    }
    const posWalked = player.getPosition();
    expect(posWalked.z).toBeLessThan(-2.0);
    expect(player.isGrounded()).toBe(true);

    // Saltar y comprobar ascenso real en el aire
    player.update(FIXED_DT, { moveX: 0, moveZ: 0, cameraYaw: 0, jump: true });
    world.step(FIXED_DT, 1);
    for (let i = 0; i < 15; i++) {
      player.update(FIXED_DT, idleInput);
      world.step(FIXED_DT, 1);
    }
    expect(player.getPosition().y).toBeGreaterThan(0.8);
    expect(player.isGrounded()).toBe(false);

    // Esperar aterrizaje
    for (let i = 0; i < 90; i++) {
      player.update(FIXED_DT, idleInput);
      world.step(FIXED_DT, 1);
    }
    expect(player.isGrounded()).toBe(true);
    expect(player.getPosition().y).toBeLessThan(0.15);
  });

  it('se estabiliza sobre un HeightField real, entrega raycasts Foot IK y respeta knockback y cero-G', async () => {
    world = await PhysicsWorld.create({ debug: true });

    // HeightField 17x17 cellSize=2 centrado cerca de (0,0) usando getTerrainHeight real
    const sampleCount = 17;
    const cellSize = 2;
    const offset = { x: -16, y: 0, z: -16 };
    const samples = new Float32Array(sampleCount * sampleCount);
    for (let gz = 0; gz < sampleCount; gz++) {
      for (let gx = 0; gx < sampleCount; gx++) {
        samples[gz * sampleCount + gx] = getTerrainHeight(
          offset.x + gx * cellSize,
          offset.z + gz * cellSize,
        );
      }
    }
    world.createHeightField('test_spawn_hf', samples, sampleCount, cellSize, offset, 10);
    world.optimizeBroadPhase();

    const expectedY = getTerrainHeight(0, 0);
    player = new PlayerController(world, {
      position: { x: 0, y: expectedY + 4.0, z: 0 },
    });

    const idleInput = { moveX: 0, moveZ: 0, cameraYaw: 0 };
    for (let i = 0; i < 100; i++) {
      player.update(FIXED_DT, idleInput);
      world.step(FIXED_DT, 1);
    }

    const pos = player.getPosition();
    expect(player.isGrounded()).toBe(true);
    expect(Math.abs(pos.y - expectedY)).toBeLessThan(0.25);

    // Verificar Foot IK raycasts reales
    const ik = player.getFootIKTargets(world);
    expect(ik.left.hit).toBe(true);
    expect(ik.right.hit).toBe(true);
    expect(Math.abs(ik.left.groundY - expectedY)).toBeLessThan(0.4);
    expect(Math.abs(ik.right.groundY - expectedY)).toBeLessThan(0.4);

    // Verificar knockback impulse
    const xBefore = pos.x;
    player.applyKnockback({ x: 1, y: 0.4, z: 0 }, 9.0);
    for (let i = 0; i < 20; i++) {
      player.update(FIXED_DT, idleInput);
      world.step(FIXED_DT, 1);
    }
    expect(player.getPosition().x).toBeGreaterThan(xBefore + 0.5);

    // Verificar modo gravedad cero (flotación con menor caída)
    player.teleport({ x: 0, y: expectedY + 8.0, z: 0 });
    player.setZeroGActive(true, 0.05);
    for (let i = 0; i < 30; i++) {
      player.update(FIXED_DT, idleInput);
      world.step(FIXED_DT, 1);
    }
    // En 0.5s con gravedad normal caería ~1.22 m; en 0.05G cae menos de 0.15 m
    expect(player.getPosition().y).toBeGreaterThan(expectedY + 7.6);
  });

  it('destruye PlayerController antes de PhysicsWorld sin crash WASM', async () => {
    world = await PhysicsWorld.create({ debug: true });
    world.createBox(
      { x: 10, y: 0.5, z: 10 },
      { entityId: 1, position: { x: 0, y: -0.5, z: 0 }, motionType: 'static', layer: Layer.NON_MOVING },
    );
    world.optimizeBroadPhase();
    player = new PlayerController(world, { position: { x: 0, y: 2, z: 0 } });
    player.update(FIXED_DT, { moveX: 0, moveZ: 0, cameraYaw: 0 });
    player.dispose();
    player = null;
    world.dispose();
    world = null;
  });
});

describe('PIDController (hover OVNI)', () => {
  it('estabiliza altura desde 12 m hacia h* = 8 m y recupera tras perturbación EMP sin divergir', () => {
    const pid = new PIDController({ kp: 14.0, ki: 2.2, kd: 6.2, integralLimit: 8, outputLimit: 38 });
    let h = 12.0;
    let vy = 0.0;
    const targetH = 8.0;
    const dt = FIXED_DT;

    for (let i = 0; i < 300; i++) {
      const accelY = pid.step(targetH, h, dt);
      vy += accelY * dt;
      vy *= Math.exp(-2.8 * dt);
      h += vy * dt;
    }
    expect(Math.abs(h - targetH)).toBeLessThan(0.25);

    // Simular perturbación de Pulso Rúnico (EMP) y verificar recuperación
    pid.reset();
    h = 4.2;
    vy = -2.5;
    for (let i = 0; i < 360; i++) {
      const accelY = pid.step(targetH, h, dt);
      vy += accelY * dt;
      vy *= Math.exp(-2.8 * dt);
      h += vy * dt;
      expect(Number.isFinite(h)).toBe(true);
    }
    expect(Math.abs(h - targetH)).toBeLessThan(0.25);
  });
});
