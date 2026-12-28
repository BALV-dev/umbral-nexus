import { afterEach, describe, expect, it } from 'vitest';
import { CraftingAndQuests, SurvivalSystem, WeaponsSystem } from '../../src/gameplay';
import { Layer, PhysicsWorld } from '../../src/physics';

let world: PhysicsWorld | null = null;

afterEach(() => {
  if (world) {
    world.dispose();
    world = null;
  }
});

describe('Regresiones R3 — Pulido de combate cuerpo a cuerpo y deshabilitado de recetas Nv.3', () => {
  it('espada_runica omite objetivos derrotados (virtuales y físicos) sin activar hitstop (r2-m2)', async () => {
    world = await PhysicsWorld.create({ debug: true });
    const survival = new SurvivalSystem();
    const weapons = new WeaponsSystem();

    // Objetivo muerto sin cuerpo físico
    const deadVirtual = {
      entityId: 7101,
      position: { x: 0, y: 1.0, z: -2.0 },
      radius: 0.8,
      height: 1.8,
      hp: 0,
    };

    // Objetivo muerto con cuerpo físico en Layer.ENEMY (devuelto por overlapSphere)
    const deadBody = world.createBox(
      { x: 0.6, y: 0.9, z: 0.6 },
      {
        entityId: 7102,
        position: { x: 0.4, y: 0.9, z: -2.1 },
        layer: Layer.ENEMY,
        motionType: 'dynamic',
        mass: 20,
      },
    );
    const deadPhysical = {
      entityId: 7102,
      position: { x: 0.4, y: 0.9, z: -2.1 },
      radius: 0.8,
      height: 1.8,
      hp: 0,
    };

    const swingOnlyDead = weapons.attack(
      world,
      survival,
      { x: 0, y: 1.0, z: 0 },
      { x: 0, y: 0, z: -1 },
      { weaponId: 'espada_runica', targets: [deadVirtual, deadPhysical] },
    );
    expect(swingOnlyDead.executed).toBe(true);
    expect(swingOnlyDead.hitEntityIds).toEqual([]);
    expect(swingOnlyDead.hitstopDuration).toBe(0);

    // Con un objetivo vivo cercano, solo se impacta al vivo y sí se activa hitstop
    const aliveTarget = {
      entityId: 7103,
      position: { x: -0.3, y: 1.0, z: -1.9 },
      radius: 0.8,
      height: 1.8,
      hp: 60,
    };
    const swingMixed = weapons.attack(
      world,
      survival,
      { x: 0, y: 1.0, z: 0 },
      { x: 0, y: 0, z: -1 },
      { weaponId: 'espada_runica', targets: [deadVirtual, deadPhysical, aliveTarget] },
    );
    expect(swingMixed.executed).toBe(true);
    expect(swingMixed.hitEntityIds).toEqual([7103]);
    expect(swingMixed.hitstopDuration).toBeGreaterThan(0);

    world.removeAndDestroyBody(deadBody);
    weapons.dispose(world);
  });

  it('canCraft(recipeId, weapons) deshabilita mejoras Nv.3 incluso con recursos suficientes (r2-m1)', () => {
    const crafting = new CraftingAndQuests();
    const weapons = new WeaponsSystem();

    crafting.gatherResource('fragmento_rúnico', 4);
    crafting.gatherResource('núcleo_gravitatorio', 2);

    expect(crafting.canCraft('mejora_espada', weapons)).toBe(true);
    weapons.setWeaponTiers({ espada_runica: 3, baculo_astral: 1, blaster_xenon: 1 });
    expect(crafting.canCraft('mejora_espada', weapons)).toBe(false);
  });
});
