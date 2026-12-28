import { afterEach, describe, expect, it } from 'vitest';
import {
  CombatFrameMachine,
  VerletSpringBone,
  clamp,
  computeLookAtWeights,
  normalizeQuat,
  solveFABRIK,
  solveTwoBoneIK,
} from '../../src/animation';
import {
  FactionAI,
  ManipulationSystem,
  createAIAgent,
  evaluatePerception,
} from '../../src/ai';
import { PIDController, PlayerController, UFOFleet } from '../../src/entities';
import {
  CraftingAndQuests,
  PowersSystem,
  SurvivalSystem,
  WeaponsSystem,
  validateSaveData,
} from '../../src/gameplay';
import { FIXED_DT, Layer, PhysicsWorld } from '../../src/physics';

let world: PhysicsWorld | null = null;

afterEach(() => {
  if (world) {
    world.dispose();
    world = null;
  }
});

describe('Regresiones R2 — Combate a distancia, handles obsoletos, guardado, IA y seguridad numérica', () => {
  it('blaster_xenon y baculo_astral impactan TargetableEntity vivos y respetan oclusión Jolt (M1)', async () => {
    world = await PhysicsWorld.create({ debug: true });
    const survival = new SurvivalSystem();
    const weapons = new WeaponsSystem();

    const target = {
      entityId: 4242,
      position: { x: 0, y: 1.0, z: -12 },
      radius: 1.1,
      height: 1.8,
      hp: 100,
    };

    // 1. Blaster Xenón hitscan sin obstáculo -> impacta al objetivo
    const bRes = weapons.attack(
      world,
      survival,
      { x: 0, y: 1.9, z: 0 },
      { x: 0, y: 0, z: -1 },
      { weaponId: 'blaster_xenon', targets: [target] },
    );
    expect(bRes.executed).toBe(true);
    expect(bRes.hitEntityIds).toEqual([4242]);
    expect(bRes.damageDealt).toBeGreaterThan(0);
    expect(bRes.beam?.hit).toBe(true);
    expect(bRes.beam?.entityId).toBe(4242);

    // 2. Muro estático entre tirador y objetivo -> ocluye el impacto
    const wall = world.createBox(
      { x: 4, y: 4, z: 0.5 },
      {
        entityId: 9001,
        position: { x: 0, y: 2, z: -6 },
        layer: Layer.NON_MOVING,
        motionType: 'static',
      },
    );
    const occluded = weapons.attack(
      world,
      survival,
      { x: 0, y: 1.9, z: 0 },
      { x: 0, y: 0, z: -1 },
      { weaponId: 'blaster_xenon', targets: [target] },
    );
    expect(occluded.hitEntityIds).not.toContain(4242);
    expect(occluded.beam?.entityId).toBe(9001);
    world.removeAndDestroyBody(wall);

    // 3. Báculo Astral proyectil -> impacta objetivo vivo durante update()
    const cast = weapons.attack(
      world,
      survival,
      { x: 0, y: 1.9, z: 0 },
      { x: 0, y: 0, z: -1 },
      { weaponId: 'baculo_astral', targets: [target] },
    );
    expect(cast.executed).toBe(true);
    expect(weapons.getActiveProjectileCount()).toBe(1);

    let projHitTarget = false;
    for (let i = 0; i < 40; i++) {
      world.step(FIXED_DT, 1);
      const hits = weapons.update(world, FIXED_DT, [target]);
      if (hits.some((h) => h.entityId === 4242)) {
        projHitTarget = true;
        break;
      }
    }
    expect(projHitTarget).toBe(true);
    expect(weapons.getActiveProjectileCount()).toBe(0);

    weapons.dispose(world);
  });

  it('PowersSystem, WeaponsSystem y UFOFleet sobreviven a cuerpos Jolt destruidos (challenger_1 #2)', async () => {
    world = await PhysicsWorld.create({ debug: true });
    const survival = new SurvivalSystem();
    const powers = new PowersSystem();
    const weapons = new WeaponsSystem();
    const ufoFleet = new UFOFleet(world, 6000);

    // Telequinesis sobre cuerpo posteriormente destruido
    const box = world.createBox(
      { x: 0.6, y: 0.6, z: 0.6 },
      {
        entityId: 60,
        position: { x: 0, y: 2, z: -4 },
        layer: Layer.MOVING,
        motionType: 'dynamic',
        mass: 10,
      },
    );
    const grab = powers.activate(
      'telequinesis',
      world,
      survival,
      null,
      { x: 0, y: 2, z: 0 },
      { x: 0, y: 0, z: -1 },
    );
    expect(grab.grabbedEntityId).toBe(60);
    expect(world.hasBody(box)).toBe(true);

    world.removeAndDestroyBody(box);
    expect(world.hasBody(box)).toBe(false);

    expect(() =>
      powers.update(world!, null, { x: 0, y: 2, z: 0 }, { x: 0, y: 0, z: -1 }, FIXED_DT),
    ).not.toThrow();
    expect(powers.getGrabbedEntityId()).toBeNull();

    // Volver a probar releaseGrabbed() y lanzamiento con handle obsoleto
    const box2 = world.createBox(
      { x: 0.6, y: 0.6, z: 0.6 },
      {
        entityId: 61,
        position: { x: 0, y: 2, z: -4 },
        layer: Layer.MOVING,
        motionType: 'dynamic',
        mass: 10,
      },
    );
    powers.activate('telequinesis', world, survival, null, { x: 0, y: 2, z: 0 }, { x: 0, y: 0, z: -1 });
    world.removeAndDestroyBody(box2);
    expect(() => powers.releaseGrabbed(world!)).not.toThrow();
    expect(powers.getGrabbedEntityId()).toBeNull();

    // Proyectil destruido externamente
    weapons.attack(world, survival, { x: 0, y: 2, z: 0 }, { x: 0, y: 0, z: -1 }, { weaponId: 'baculo_astral' });
    const projPose = weapons.getProjectilePoses()[0];
    const projHandle = world.getBodyHandleByEntityId(projPose.entityId)!;
    world.removeAndDestroyBody(projHandle);
    expect(() => weapons.update(world!, FIXED_DT)).not.toThrow();
    expect(weapons.getActiveProjectileCount()).toBe(0);

    // Rayo tractor OVNI sobre prop destruido externamente
    const prop = world.createBox(
      { x: 0.5, y: 0.5, z: 0.5 },
      {
        entityId: 777,
        position: { x: 130, y: 4, z: -110 },
        layer: Layer.MOVING,
        motionType: 'dynamic',
        mass: 10,
      },
    );
    ufoFleet.setDynamicProps([{ entityId: 777, body: prop, kind: 'crate' }]);
    world.removeAndDestroyBody(prop);
    expect(() => ufoFleet.stepTractorBeams()).not.toThrow();

    ufoFleet.dispose();
    weapons.dispose(world);
  });

  it('SaveSystem rechaza datos corruptos y ManipulationSystem preserva unlockedKnowledge (M4 / #1)', () => {
    const manip = new ManipulationSystem();
    const outcome = manip.applyDialogueChoice('offer_grizk_bridge', 'grizk_reveal_bluff');
    expect(outcome.knowledgeGranted).toBe('mapa_hueco_duendes');
    expect(manip.hasKnowledge('mapa_hueco_duendes')).toBe(true);

    const manipSaved = manip.toSaveState();
    expect(manipSaved.unlockedKnowledge).toContain('mapa_hueco_duendes');

    const baseSave = {
      version: 1 as const,
      savedAt: 1700000000,
      playerPos: [0, 5, 0] as [number, number, number],
      activeWeapon: 'espada_runica' as const,
      activePower: 'telequinesis' as const,
      weaponTiers: { espada_runica: 1 as const, baculo_astral: 1 as const, blaster_xenon: 1 as const },
      score: 100,
      survival: { hp: 80, maxHp: 100, stamina: 90, energy: 70, supplies: 60, corruption: 10 },
      collectedRelicIds: ['reliquia_bosque_feerico'],
      inventory: {
        esencia_feérica: 1,
        plasma_xenón: 2,
        hongo_vespero: 1,
        fragmento_rúnico: 0,
        núcleo_gravitatorio: 0,
      },
      manipulation: manipSaved,
    };

    expect(validateSaveData(baseSave)).toBe(true);

    // Casos corruptos que deben ser rechazados
    expect(validateSaveData({ ...baseSave, savedAt: -1 })).toBe(false);
    expect(validateSaveData({ ...baseSave, survival: { ...baseSave.survival, hp: 0 } })).toBe(false);
    expect(validateSaveData({ ...baseSave, survival: { ...baseSave.survival, hp: -10 } })).toBe(false);
    expect(validateSaveData({ ...baseSave, survival: { ...baseSave.survival, hp: 150 } })).toBe(false);
    expect(validateSaveData({ ...baseSave, survival: { ...baseSave.survival, corruption: 150 } })).toBe(false);
    expect(validateSaveData({ ...baseSave, survival: { ...baseSave.survival, stamina: -5 } })).toBe(false);
    expect(validateSaveData({ ...baseSave, inventory: { ...baseSave.inventory, esencia_feérica: 1.5 } })).toBe(false);
    expect(
      validateSaveData({
        ...baseSave,
        manipulation: {
          ...manipSaved,
          factions: {
            ...manipSaved.factions,
            duendes: { ...manipSaved.factions.duendes, diplomacy: 'godmode' },
          },
        },
      }),
    ).toBe(false);
    expect(
      validateSaveData({
        ...baseSave,
        manipulation: { ...manipSaved, deceptionAlerts: NaN },
      }),
    ).toBe(false);

    // Ida y vuelta de unlockedKnowledge + saneamiento defensivo en loadSaveState()
    const restored = new ManipulationSystem();
    restored.loadSaveState(manipSaved);
    expect(restored.hasKnowledge('mapa_hueco_duendes')).toBe(true);

    restored.loadSaveState({
      ...manipSaved,
      trust: Infinity,
      debt: -Infinity,
      deceptionAlerts: NaN,
      baitBonusScore: -50,
      factions: {
        ...manipSaved.factions,
        duendes: {
          ...manipSaved.factions.duendes,
          trust: 9999,
          suspicion: -999,
          debt: NaN,
          diplomacy: 'godmode' as never,
          truceRemainingSec: -10,
          knownLiesCount: NaN,
        },
      },
    });
    expect(restored.getTrust()).toBe(100);
    expect(restored.getDebt()).toBe(-100);
    expect(restored.getDeceptionAlerts()).toBe(0);
    expect(restored.getFactionRelation('duendes').trust).toBe(100);
    expect(restored.getFactionRelation('duendes').suspicion).toBe(0);
    expect(restored.getFactionRelation('duendes').diplomacy).not.toBe('godmode');
  });

  it('FactionAI mantiene histéresis de pánico OVNI, filtra threat NaN y respeta diplomacia (M3 / #4 / #11)', async () => {
    world = await PhysicsWorld.create({ debug: true });
    const ai = new FactionAI();
    const manip = new ManipulationSystem();
    const goblin = createAIAgent({
      id: 'goblin_test',
      entityId: 3016,
      faction: 'duendes',
      homePosition: { x: 0, y: 0, z: 0 },
      hp: 25,
      maxHp: 55,
    });

    // applyCrossFactionThreat ignora NaN
    ai.applyCrossFactionThreat([goblin], 999, goblin.entityId, NaN);
    expect(goblin.threatTable[999]).toBeUndefined();

    // Percepción respeta tregua/alianza
    const percTruce = evaluatePerception(
      world,
      goblin,
      [
        {
          entityId: 1001,
          faction: 'jugador',
          position: { x: 0, y: 0, z: -5 },
          forward: { x: 0, y: 0, z: 1 },
          hp: 100,
          maxHp: 100,
          isAlive: true,
        },
      ],
      { playerEntityId: 1001, diplomacy: { duendes: 'truce' } },
      FIXED_DT,
    );
    expect(percTruce.visible).toBe(false);
    expect(percTruce.heard).toBe(false);

    // Oscilar un OVNI justo sobre el umbral de 26 m durante 600 ticks -> transiciones muy acotadas
    let transitions = 0;
    let prev = goblin.state;
    for (let t = 0; t < 600; t++) {
      const ufoX = 26 + Math.sin(t * 0.25) * 2.0; // cruza 24..28 m constantemente
      const outs = ai.step(
        world,
        [goblin],
        [
          {
            entityId: 6000,
            faction: 'xenon_alien',
            position: { x: ufoX, y: 14, z: 0 },
            forward: { x: 0, y: 0, z: 1 },
            hp: 200,
            maxHp: 200,
            isAlive: true,
            isUFO: true,
          },
          {
            entityId: 1001,
            faction: 'jugador',
            position: { x: 200, y: 0, z: 200 }, // lejos: no auto-dispara bait bonus!
            forward: { x: 0, y: 0, z: -1 },
            hp: 100,
            maxHp: 100,
            isAlive: true,
          },
        ],
        { playerEntityId: 1001 },
        manip,
        FIXED_DT,
      );
      if (outs[0].state !== prev) {
        transitions++;
        prev = outs[0].state;
      }
    }
    expect(transitions).toBeLessThan(10);
    expect(manip.getSnapshot().baitBonusScore).toBe(0);
  });

  it('Guardas numéricas NaN/Infinity y bloqueo de mejora Tier 3 (challenger_1 #3/#5/#6/#7/#8/#9/#10)', async () => {
    // SpringMath clamp & normalizeQuat
    expect(clamp(NaN, -5, 10)).toBe(-5);
    expect(clamp(-Infinity, -5, 10)).toBe(-5);
    expect(clamp(Infinity, -5, 10)).toBe(10);
    expect(normalizeQuat({ x: NaN, y: 0, z: 0, w: 1 })).toEqual({ x: 0, y: 0, z: 0, w: 1 });

    // CombatFrames & Manipulation decoy
    const cf = new CombatFrameMachine();
    cf.triggerHitstop(NaN);
    cf.triggerHitstop(Infinity);
    expect(cf.getHitstopRemaining()).toBe(0);

    const manip = new ManipulationSystem({ debt: Infinity });
    expect(manip.getDebt()).toBe(100);
    manip.triggerIllusionDecoy(Infinity);
    expect(manip.isIllusionActive()).toBe(false);
    manip.triggerIllusionDecoy(NaN);
    expect(manip.isIllusionActive()).toBe(false);

    // IK & Verlet
    const ik = solveTwoBoneIK(
      { x: 0, y: 1, z: 0 },
      { x: 0, y: 0.5, z: 0 },
      { x: 0, y: 0, z: 0 },
      { x: NaN, y: 0, z: 0 },
      { x: 0, y: 0, z: 1 },
    );
    expect(Number.isFinite(ik.mid.x) && Number.isFinite(ik.end.x)).toBe(true);
    expect(solveFABRIK([{ x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }], [NaN], { x: 0, y: 1, z: 0 })).toBe(0);
    const la = computeLookAtWeights(NaN, NaN);
    expect(la.blend).toBe(0);
    expect(Number.isFinite(la.headYaw)).toBe(true);
    const vb = new VerletSpringBone({ nodeCount: 3, segmentLength: NaN });
    expect(Number.isFinite(vb.lengths[0])).toBe(true);

    // PIDController
    const pid = new PIDController({ kp: 10, ki: 2, kd: 4 });
    expect(pid.step(NaN, 5, FIXED_DT)).toBe(0);
    expect(Number.isFinite(pid.step(14, 10, FIXED_DT))).toBe(true);

    // SurvivalSystem
    const survInf = new SurvivalSystem({ maxHp: 100, hp: Infinity });
    expect(survInf.getHp()).toBe(100);
    expect(survInf.isDead()).toBe(false);
    expect(survInf.spendEnergy(Infinity)).toBe(false);
    expect(survInf.spendStamina(Infinity)).toBe(false);

    // CraftingAndQuests: gatherResource y bloqueo Tier 3
    const cq = new CraftingAndQuests();
    cq.gatherResource('esencia_feérica', NaN);
    cq.gatherResource('plasma_xenón', Infinity);
    cq.gatherResource('hongo_vespero', -5);
    expect(Number.isFinite(cq.getScore())).toBe(true);
    expect(cq.getResourceCount('esencia_feérica')).toBe(1);
    expect(cq.getResourceCount('plasma_xenón')).toBe(1);

    const weapons = new WeaponsSystem();
    weapons.setWeaponTiers({ espada_runica: 3, baculo_astral: 1, blaster_xenon: 1 });
    cq.gatherResource('fragmento_rúnico', 2);
    cq.gatherResource('núcleo_gravitatorio', 1);
    expect(cq.canCraft('mejora_espada', weapons)).toBe(false);
    const wasted = cq.craft('mejora_espada', survInf, weapons);
    expect(wasted.success).toBe(false);
    expect(cq.getResourceCount('fragmento_rúnico')).toBe(2);
    expect(cq.getResourceCount('núcleo_gravitatorio')).toBe(1);

    // PhysicsWorld & PlayerController
    world = await PhysicsWorld.create({ debug: true });
    world.createBox(
      { x: 10, y: 0.5, z: 10 },
      { entityId: 1, position: { x: 0, y: -0.5, z: 0 }, layer: Layer.NON_MOVING, motionType: 'static' },
    );
    expect(() => world!.createBox({ x: 0, y: 0, z: 0 }, { entityId: 903 })).toThrow();
    const dyn = world.createSphere(0.5, { entityId: 904, position: { x: 0, y: 5, z: 0 } });
    expect(() => world!.setLinearVelocity(dyn, { x: NaN, y: 0, z: 0 })).toThrow();

    const player = new PlayerController(world, { position: { x: 0, y: 2, z: 0 } });
    player.setGravityFactor(NaN);
    expect(Number.isFinite(player.getGravityFactor())).toBe(true);
    player.applyKnockback({ x: 0, y: 1, z: 0 }, 200);
    player.update(FIXED_DT, {
      moveX: 0,
      moveZ: 0,
      cameraYaw: 0,
      sprint: false,
      crouch: false,
      jump: false,
      dodge: false,
    });
    expect(player.getVelocity().y).toBeLessThanOrEqual(28.01);
    player.dispose();
  });
});
