import { afterEach, describe, expect, it } from 'vitest';
import { FIXED_DT, Layer, PhysicsWorld } from '../../src/physics';
import { ManipulationSystem } from '../../src/ai';
import {
  CraftingAndQuests,
  PowersSystem,
  SaveSystem,
  SurvivalSystem,
  WeaponsSystem,
  type SaveData,
  type StorageLike,
} from '../../src/gameplay';

let world: PhysicsWorld | null = null;

afterEach(() => {
  if (world) {
    world.dispose();
    world = null;
  }
});

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

describe('SurvivalSystem', () => {
  it('mantiene límites estrictos [0, maxHp] y [0, 100] ante entradas extremas o NaN', () => {
    const s = new SurvivalSystem({ maxHp: 100, hp: 90, stamina: 50, energy: 40, supplies: 20, corruption: 10 });

    s.takeDamage(9999);
    expect(s.getHp()).toBe(0);
    expect(s.isDead()).toBe(true);

    s.heal(9999);
    expect(s.getHp()).toBe(100);

    s.takeDamage(Number.NaN);
    expect(Number.isNaN(s.getHp())).toBe(false);
    expect(s.getHp()).toBe(100);

    s.addCorruption(500);
    expect(s.getCorruption()).toBe(100);
    expect(s.getPowerDamageMultiplier()).toBeCloseTo(1.35, 3);

    s.purifyCorruption(999);
    expect(s.getCorruption()).toBe(0);
    expect(s.getPowerDamageMultiplier()).toBeCloseTo(1.0, 3);

    expect(s.consumeSupply(15)).toBe(true);
    expect(s.getSupplies()).toBeCloseTo(5, 2);
    expect(s.consumeSupply(15)).toBe(false);
  });

  it('corrupción >= 95 drena vida y provisiones bajas reducen regeneración de aguante', () => {
    const s = new SurvivalSystem({ hp: 100, stamina: 20, supplies: 5, corruption: 96 });
    s.update(1.0);
    expect(s.getHp()).toBeLessThan(100);
    // 24 * 0.65 = 15.6 de regeneración en 1s
    expect(s.getStamina()).toBeCloseTo(35.6, 1);
  });
});

describe('WeaponsSystem (Espada Rúnica, Báculo Astral CCD, Blaster Xenón)', () => {
  it('espada_runica golpea objetivo en arco, aplica knockback y activa hitstop', async () => {
    world = await PhysicsWorld.create({ debug: true });

    const enemy = world.createBox(
      { x: 0.5, y: 1.0, z: 0.5 },
      {
        entityId: 201,
        position: { x: 0, y: 1.0, z: -2.0 },
        layer: Layer.ENEMY,
        motionType: 'dynamic',
        mass: 5,
      },
    );
    world.optimizeBroadPhase();

    const survival = new SurvivalSystem();
    const weapons = new WeaponsSystem();

    const res = weapons.attack(world, survival, { x: 0, y: 1.0, z: 0 }, { x: 0, y: 0, z: -1 }, {
      weaponId: 'espada_runica',
      isCrit: false,
    });
    expect(res.executed).toBe(true);
    expect(res.hitEntityIds).toContain(201);
    expect(res.hitstopDuration).toBeCloseTo(0.065, 3);

    const vel = { x: 0, y: 0, z: 0 };
    world.getLinearVelocity(enemy, vel);
    expect(vel.z).toBeLessThan(-1.0);

    // Golpe crítico produce hitstop de 0.11 s
    const crit = weapons.attack(world, survival, { x: 0, y: 1.0, z: 0 }, { x: 0, y: 0, z: -1 }, {
      weaponId: 'espada_runica',
      isCrit: true,
    });
    expect(crit.hitstopDuration).toBeCloseTo(0.11, 3);
  });

  it('baculo_astral crea proyectil real Jolt (Layer.PROJECTILE), avanza y se limpia sin fugas', async () => {
    world = await PhysicsWorld.create({ debug: true });
    world.optimizeBroadPhase();

    const survival = new SurvivalSystem({ energy: 100 });
    const weapons = new WeaponsSystem();

    const baseBodies = world.getBodyCount();
    const shot = weapons.attack(world, survival, { x: 0, y: 2, z: 0 }, { x: 0, y: 0, z: -1 }, {
      weaponId: 'baculo_astral',
    });
    expect(shot.executed).toBe(true);
    expect(shot.projectile).toBeDefined();
    expect(weapons.getActiveProjectileCount()).toBe(1);
    expect(world.getBodyCount()).toBe(baseBodies + 1);

    const startZ = shot.projectile!.position.z;
    for (let i = 0; i < 20; i++) {
      world.step(FIXED_DT, 1);
      weapons.update(world, FIXED_DT);
    }

    const poses = weapons.getProjectilePoses();
    expect(poses.length).toBe(1);
    expect(poses[0].position.z).toBeLessThan(startZ - 5);

    // Limpieza estricta RAII
    weapons.dispose(world);
    expect(weapons.getActiveProjectileCount()).toBe(0);
    expect(world.getBodyCount()).toBe(baseBodies);
  });

  it('blaster_xenon usa castRay contra caja real Jolt y se sobrecalienta al llegar a 100', async () => {
    world = await PhysicsWorld.create({ debug: true });
    world.createBox(
      { x: 2, y: 2, z: 2 },
      {
        entityId: 305,
        position: { x: 0, y: 2, z: -15 },
        motionType: 'static',
        layer: Layer.NON_MOVING,
      },
    );
    world.optimizeBroadPhase();

    const survival = new SurvivalSystem();
    const weapons = new WeaponsSystem();

    const shot = weapons.attack(world, survival, { x: 0, y: 2, z: 0 }, { x: 0, y: 0, z: -1 }, {
      weaponId: 'blaster_xenon',
    });
    expect(shot.executed).toBe(true);
    expect(shot.beam?.hit).toBe(true);
    expect(shot.beam?.entityId).toBe(305);
    expect(shot.beam?.distance).toBeCloseTo(13, 1);

    // Disparar hasta sobrecalentar (>= 100)
    for (let i = 0; i < 8; i++) {
      weapons.attack(world, survival, { x: 0, y: 2, z: 0 }, { x: 0, y: 0, z: -1 }, {
        weaponId: 'blaster_xenon',
      });
    }
    expect(weapons.isOverheated()).toBe(true);
    const blocked = weapons.attack(world, survival, { x: 0, y: 2, z: 0 }, { x: 0, y: 0, z: -1 }, {
      weaponId: 'blaster_xenon',
    });
    expect(blocked.executed).toBe(false);
    expect(blocked.phase).toBe('overheated');
  });
});

describe('PowersSystem (Jolt Physics real)', () => {
  it('telequinesis levanta una caja dinámica del suelo y la lanza con impulso', async () => {
    world = await PhysicsWorld.create({ debug: true });

    // Suelo estático en y = 0
    world.createBox(
      { x: 30, y: 0.5, z: 30 },
      {
        entityId: 1,
        position: { x: 0, y: -0.5, z: 0 },
        motionType: 'static',
        layer: Layer.NON_MOVING,
      },
    );

    const crate = world.createBox(
      { x: 0.5, y: 0.5, z: 0.5 },
      {
        entityId: 401,
        position: { x: 0, y: 0.5, z: -5 },
        motionType: 'dynamic',
        layer: Layer.MOVING,
        mass: 15,
      },
    );
    world.optimizeBroadPhase();

    const survival = new SurvivalSystem({ energy: 100 });
    const powers = new PowersSystem();

    // Capturar la caja
    const grab = powers.activate('telequinesis', world, survival, null, { x: 0, y: 1.5, z: 0 }, { x: 0, y: -0.2, z: -1 });
    expect(grab.executed).toBe(true);
    expect(grab.grabbedEntityId).toBe(401);

    // Simular suspensión PD/resorte durante 45 frames
    for (let i = 0; i < 45; i++) {
      powers.update(world, null, { x: 0, y: 1.5, z: 0 }, { x: 0, y: 0.25, z: -1 }, FIXED_DT);
      world.step(FIXED_DT, 1);
    }

    const liftedPos = { x: 0, y: 0, z: 0 };
    world.getBodyPose(crate, liftedPos);
    expect(liftedPos.y).toBeGreaterThan(1.4);

    // Segunda pulsación -> lanzar violentamente hacia adelante (-Z)
    const launch = powers.activate('telequinesis', world, survival, null, { x: 0, y: 1.5, z: 0 }, { x: 0, y: 0.1, z: -1 });
    expect(launch.executed).toBe(true);
    expect(launch.releasedEntityId).toBe(401);

    const vel = { x: 0, y: 0, z: 0 };
    world.getLinearVelocity(crate, vel);
    expect(vel.z).toBeLessThan(-10);
  });

  it('onda_gravitatoria expulsa cuerpos dinámicos hacia afuera', async () => {
    world = await PhysicsWorld.create({ debug: true });

    const crate = world.createBox(
      { x: 0.5, y: 0.5, z: 0.5 },
      {
        entityId: 402,
        position: { x: 3, y: 1.0, z: 0 },
        motionType: 'dynamic',
        layer: Layer.MOVING,
        mass: 10,
      },
    );
    world.optimizeBroadPhase();

    const survival = new SurvivalSystem({ energy: 100 });
    const powers = new PowersSystem();

    const wave = powers.activate('onda_gravitatoria', world, survival, null, { x: 0, y: 1.0, z: 0 }, { x: 1, y: 0, z: 0 });
    expect(wave.executed).toBe(true);
    expect(wave.affectedEntityIds).toContain(402);

    const vel = { x: 0, y: 0, z: 0 };
    world.getLinearVelocity(crate, vel);
    expect(vel.x).toBeGreaterThan(5);
  });

  it('velo_ilusion activa activeIllusion y pulso_runico emite empStun y purifica corrupción', async () => {
    world = await PhysicsWorld.create({ debug: true });
    world.createSphere(1.5, {
      entityId: 555,
      position: { x: 0, y: 4, z: -5 },
      motionType: 'dynamic',
      layer: Layer.VEHICLE,
      gravityFactor: 0,
    });
    world.optimizeBroadPhase();

    const survival = new SurvivalSystem({ energy: 100, corruption: 40 });
    const manip = new ManipulationSystem();
    const powers = new PowersSystem();

    const veil = powers.activate('velo_ilusion', world, survival, manip, { x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: -1 });
    expect(veil.executed).toBe(true);
    expect(powers.isIllusionActive()).toBe(true);
    expect(manip.isIllusionActive()).toBe(true);
    expect(powers.getDecoyPosition()).not.toBeNull();

    const prevCorr = survival.getCorruption();
    const pulse = powers.activate('pulso_runico', world, survival, manip, { x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: -1 });
    expect(pulse.executed).toBe(true);
    expect(pulse.empStun?.entityIds).toContain(555);
    expect(survival.getCorruption()).toBeLessThan(prevCorr);
  });
});

describe('CraftingAndQuests & SaveSystem', () => {
  it('recolecta las 5 reliquias, activa victoria y clasifica los 3 finales ramificados', () => {
    const cq = new CraftingAndQuests();
    expect(cq.getTotalRelics()).toBe(5);
    expect(cq.isVictory()).toBe(false);

    for (const q of cq.getQuests()) {
      const picked = cq.checkRelicCollection(q.position);
      expect(picked.length).toBe(1);
    }

    expect(cq.isVictory()).toBe(true);
    expect(cq.getRelicsFound()).toBe(5);
    expect(cq.getScore()).toBeGreaterThan(1000);

    expect(cq.getEnding(80, 15).id).toBe('armonia_del_umbral');
    expect(cq.getEnding(40, 20).id).toBe('dominio_xenon');
    expect(cq.getEnding(90, 80).id).toBe('ascension_corrupta');
  });

  it('valida recursos al craftear y rechaza recetas sin ingredientes suficientes', () => {
    const cq = new CraftingAndQuests();
    const survival = new SurvivalSystem({ hp: 40 });
    const weapons = new WeaponsSystem();

    // Empieza con 1 esencia_feérica y 1 hongo_vespero -> puede craftear tónico curativo
    expect(cq.canCraft('tonico_curativo')).toBe(true);
    const ok = cq.craft('tonico_curativo', survival, weapons);
    expect(ok.success).toBe(true);
    expect(survival.getHp()).toBeGreaterThan(40);

    // Ya no tiene ingredientes -> debe rechazar
    expect(cq.canCraft('tonico_curativo')).toBe(false);
    const fail = cq.craft('tonico_curativo', survival, weapons);
    expect(fail.success).toBe(false);

    // Recolectar materiales para mejorar Espada Rúnica a Tier 2
    cq.gatherResource('fragmento_rúnico', 2);
    cq.gatherResource('núcleo_gravitatorio', 1);
    const upgrade = cq.craft('mejora_espada', survival, weapons);
    expect(upgrade.success).toBe(true);
    expect(weapons.getWeaponTier('espada_runica')).toBe(2);
  });

  it('SaveSystem realiza ida y vuelta JSON y rechaza datos corruptos', () => {
    const storage = createMemoryStorage();
    const saver = new SaveSystem(storage);

    const payload: SaveData = {
      version: 1,
      savedAt: 1700000000000,
      playerPos: [12, 4.5, -8],
      activeWeapon: 'baculo_astral',
      activePower: 'telequinesis',
      weaponTiers: { espada_runica: 2, baculo_astral: 1, blaster_xenon: 1 },
      score: 650,
      survival: {
        hp: 82,
        maxHp: 100,
        stamina: 90,
        energy: 75,
        supplies: 55,
        corruption: 28,
      },
      collectedRelicIds: ['reliquia_bosque_feerico'],
      inventory: {
        esencia_feérica: 2,
        plasma_xenón: 3,
        hongo_vespero: 1,
        fragmento_rúnico: 1,
        núcleo_gravitatorio: 0,
      },
    };

    expect(saver.save(payload)).toBe(true);
    const loaded = saver.load();
    expect(loaded).not.toBeNull();
    expect(loaded!.activeWeapon).toBe('baculo_astral');
    expect(loaded!.score).toBe(650);
    expect(loaded!.collectedRelicIds).toEqual(['reliquia_bosque_feerico']);

    // JSON corrupto -> null sin excepciones
    storage.setItem('umbral_nexus_save_v1', '{not-valid-json');
    expect(saver.load()).toBeNull();

    // Esquema inválido -> null
    storage.setItem('umbral_nexus_save_v1', JSON.stringify({ version: 99, foo: 'bar' }));
    expect(saver.load()).toBeNull();
  });
});
