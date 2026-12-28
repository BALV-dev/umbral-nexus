import { afterEach, describe, expect, it } from 'vitest';
import { Layer, PhysicsWorld } from '../../src/physics';
import {
  DEFAULT_DECOY_ENTITY_ID,
  FactionAI,
  ManipulationSystem,
  checkLineOfSight,
  createAIAgent,
  evaluatePerception,
  type ActorSnapshot,
} from '../../src/ai';

let world: PhysicsWorld | null = null;

afterEach(() => {
  if (world) {
    world.dispose();
    world = null;
  }
});

function makePlayerActor(
  pos: { x: number; y: number; z: number },
  forward = { x: 0, y: 0, z: -1 },
  entityId = 1,
): ActorSnapshot {
  return {
    entityId,
    faction: 'jugador',
    position: { ...pos },
    forward: { ...forward },
    hp: 100,
    maxHp: 100,
    isAlive: true,
  };
}

describe('Perception (Jolt castRay LOS, sigilo y señuelo)', () => {
  it('detecta al jugador con LOS despejada y queda bloqueada por un muro estático Jolt', async () => {
    world = await PhysicsWorld.create({ debug: true });

    const agent = createAIAgent({
      id: 'goblin_1',
      entityId: 10,
      faction: 'duendes',
      homePosition: { x: 0, y: 0, z: 0 },
      position: { x: 0, y: 0, z: 0 },
      visionRange: 30,
      visionFovDeg: 120,
      hearingRange: 5,
    });
    agent.forward = { x: 0, y: 0, z: 1 };

    const player = makePlayerActor({ x: 0, y: 0, z: 15 });

    // Sin obstáculos: LOS despejada
    world.optimizeBroadPhase();
    const clear = evaluatePerception(world, agent, [player], { playerEntityId: player.entityId });
    expect(clear.visible).toBe(true);
    expect(clear.losBlocked).toBe(false);
    expect(clear.targetEntityId).toBe(player.entityId);

    // Colocar una pared estática NON_MOVING entre el duende (z=0) y el jugador (z=15)
    world.createBox(
      { x: 6, y: 4, z: 0.5 },
      {
        entityId: 500,
        position: { x: 0, y: 2, z: 7.5 },
        motionType: 'static',
        layer: Layer.NON_MOVING,
      },
    );
    world.optimizeBroadPhase();

    expect(
      checkLineOfSight(world, { x: 0, y: 1.4, z: 0 }, { x: 0, y: 1.1, z: 15 }, undefined, player.entityId),
    ).toBe(false);

    const blocked = evaluatePerception(world, agent, [player], { playerEntityId: player.entityId }, 1 / 60);
    expect(blocked.visible).toBe(false);
    expect(blocked.losBlocked).toBe(true);
  });

  it('Velo de Ilusión reduce drásticamente el rango de detección', async () => {
    world = await PhysicsWorld.create({ debug: true });

    const agent = createAIAgent({
      id: 'goblin_stealth',
      entityId: 11,
      faction: 'duendes',
      homePosition: { x: 0, y: 0, z: 0 },
      visionRange: 28,
      hearingRange: 4,
    });
    agent.forward = { x: 0, y: 0, z: 1 };

    // A 12 m: visible sin ilusión, invisible con Velo de Ilusión (28 * 0.25 = 7 m)
    const player = makePlayerActor({ x: 0, y: 0, z: 12 });
    world.optimizeBroadPhase();

    const normal = evaluatePerception(world, agent, [player], {
      playerEntityId: player.entityId,
      playerIllusionActive: false,
    });
    expect(normal.visible).toBe(true);

    // Reset de memoria
    agent.alertTimer = 0;
    agent.confidence = 0;
    agent.perceivedTargetId = null;

    const veiled = evaluatePerception(world, agent, [player], {
      playerEntityId: player.entityId,
      playerIllusionActive: true,
    });
    expect(veiled.visible).toBe(false);
    expect(veiled.heard).toBe(false);
  });

  it('el señuelo holográfico desvía el foco de percepción de la IA', async () => {
    world = await PhysicsWorld.create({ debug: true });

    const agent = createAIAgent({
      id: 'beast_decoy',
      entityId: 12,
      faction: 'bestias',
      homePosition: { x: 0, y: 0, z: 0 },
      visionRange: 25,
    });
    agent.forward = { x: 0, y: 0, z: 1 };

    const player = makePlayerActor({ x: 0, y: 0, z: 8 });
    const decoyPos = { x: 8, y: 0, z: 6 };
    world.optimizeBroadPhase();

    const perc = evaluatePerception(world, agent, [player], {
      playerEntityId: player.entityId,
      playerIllusionActive: true,
      decoyPosition: decoyPos,
      decoyEntityId: DEFAULT_DECOY_ENTITY_ID,
      decoyRadius: 28,
    });
    expect(perc.isDecoy).toBe(true);
    expect(perc.targetEntityId).toBe(DEFAULT_DECOY_ENTITY_ID);
    expect(perc.targetPosition?.x).toBeCloseTo(8, 2);
  });

  it('decae exponencialmente confidence cuando se pierde LOS', async () => {
    world = await PhysicsWorld.create({ debug: true });
    const agent = createAIAgent({
      id: 'scout',
      entityId: 13,
      faction: 'duendes',
      homePosition: { x: 0, y: 0, z: 0 },
    });
    agent.confidence = 1.0;
    agent.alertTimer = 4.5;

    const farPlayer = makePlayerActor({ x: 100, y: 0, z: 100 });
    const after = evaluatePerception(world, agent, [farPlayer], {}, 3.0);
    expect(after.visible).toBe(false);
    expect(after.confidence).toBeLessThan(0.6);
    expect(after.confidence).toBeGreaterThan(0);
  });
});

describe('FactionAI (HFSM/Utility por facción)', () => {
  it('duendes flanquean en manada, fingen rendición (30% HP + trust>40), traicionan de cerca y huyen (<20% HP)', async () => {
    world = await PhysicsWorld.create({ debug: true });
    world.optimizeBroadPhase();

    const ai = new FactionAI();
    const manip = new ManipulationSystem({ trust: 65 });

    // 1. Flanqueo en manada
    const g1 = createAIAgent({
      id: 'g1',
      entityId: 20,
      faction: 'duendes',
      homePosition: { x: 0, y: 0, z: 0 },
      position: { x: -2, y: 0, z: 0 },
      hp: 60,
      maxHp: 60,
    });
    const g2 = createAIAgent({
      id: 'g2',
      entityId: 21,
      faction: 'duendes',
      homePosition: { x: 0, y: 0, z: 0 },
      position: { x: 2, y: 0, z: 0 },
      hp: 60,
      maxHp: 60,
    });
    g1.forward = { x: 0, y: 0, z: 1 };
    g2.forward = { x: 0, y: 0, z: 1 };

    const player = makePlayerActor({ x: 0, y: 0, z: 8 });
    const packOut = ai.step(world, [g1, g2], [player], { playerEntityId: player.entityId }, manip, 1 / 60);
    expect(packOut[0].state).toBe('flank');
    expect(packOut[1].state).toBe('flank');

    const summary = ai.getAIStateSummary();
    expect(summary.flank).toBe(2);

    // 2. Falsa rendición a 30% HP con trust > 40
    g1.hp = 18; // 30% de 60
    const surrenderOut = ai.step(world, [g1], [player], { playerEntityId: player.entityId }, manip, 1 / 60);
    expect(surrenderOut[0].state).toBe('false_surrender');
    expect(surrenderOut[0].speechBubble).toContain('Piedad');

    // 3. Traición cuando el jugador se acerca (< 3.8 m)
    const closePlayer = makePlayerActor({ x: -1, y: 0, z: 1 });
    const betrayOut = ai.step(
      world,
      [g1],
      [closePlayer],
      { playerEntityId: closePlayer.entityId },
      manip,
      1 / 60,
    );
    expect(betrayOut[0].state).toBe('betray');
    expect(betrayOut[0].shouldBetray).toBe(true);
    expect(manip.getDeceptionAlerts()).toBeGreaterThan(0);

    // 4. Huida cuando HP < 20%
    g1.hp = 6; // 10% de 60
    const fleeOut = ai.step(
      world,
      [g1],
      [closePlayer],
      { playerEntityId: closePlayer.entityId },
      manip,
      1 / 60,
    );
    expect(fleeOut[0].state).toBe('flee');
  });

  it('OVNI escanea con LOS, cambia a abduct y provoca conflicto emergente con duendes', async () => {
    world = await PhysicsWorld.create({ debug: true });
    world.optimizeBroadPhase();

    const ai = new FactionAI();
    const manip = new ManipulationSystem({ trust: 50 });

    const ufo = createAIAgent({
      id: 'ufo_1',
      entityId: 40,
      faction: 'xenon_alien',
      homePosition: { x: 0, y: 12, z: 0 },
      position: { x: 0, y: 12, z: 0 },
      visionRange: 45,
      isUFO: true,
      isAirborne: true,
    });
    ufo.forward = { x: 0, y: 0, z: 1 };

    const player = makePlayerActor({ x: 0, y: 0, z: 18 });

    // Primer tick: escaneo con LOS
    const scanOut = ai.step(world, [ufo], [player], { playerEntityId: player.entityId }, manip, 0.2);
    expect(scanOut[0].state).toBe('scan');

    // Mantener escaneo > 1.2 s -> cambia a abduct
    let abductState = scanOut[0].state;
    for (let i = 0; i < 10; i++) {
      const res = ai.step(world, [ufo], [player], { playerEntityId: player.entityId }, manip, 0.2);
      abductState = res[0].state;
    }
    expect(abductState).toBe('abduct');

    // Duende debajo del OVNI entra en conflicto/pánico y suma bono de manipulación
    const campGoblin = createAIAgent({
      id: 'gob_camp',
      entityId: 41,
      faction: 'duendes',
      homePosition: { x: 0, y: 0, z: 5 },
      position: { x: 0, y: 0, z: 5 },
      hp: 60,
      maxHp: 60,
    });
    const ufoSnapshot: ActorSnapshot = {
      entityId: ufo.entityId,
      faction: 'xenon_alien',
      position: { ...ufo.position },
      forward: { ...ufo.forward },
      hp: ufo.hp,
      maxHp: ufo.maxHp,
      isAlive: true,
      isUFO: true,
      isAirborne: true,
    };

    const gOut = ai.step(
      world,
      [campGoblin],
      [ufoSnapshot, player],
      { playerEntityId: player.entityId },
      manip,
      1 / 60,
    );
    expect(['alert', 'flee']).toContain(gOut[0].state);
    expect(manip.getSnapshot().baitBonusScore).toBeGreaterThanOrEqual(150);
  });

  it('bestia carga en radio territorial y huye si está aturdida', async () => {
    world = await PhysicsWorld.create({ debug: true });
    world.optimizeBroadPhase();

    const ai = new FactionAI();
    const beast = createAIAgent({
      id: 'wolf_1',
      entityId: 60,
      faction: 'bestias',
      homePosition: { x: 0, y: 0, z: 0 },
      position: { x: 0, y: 0, z: 0 },
    });
    beast.forward = { x: 0, y: 0, z: 1 };

    const player = makePlayerActor({ x: 0, y: 0, z: 9 });
    const charge = ai.step(world, [beast], [player], { playerEntityId: player.entityId }, null, 1 / 60);
    expect(charge[0].state).toBe('charge');

    beast.staggered = true;
    const flee = ai.step(world, [beast], [player], { playerEntityId: player.entityId }, null, 1 / 60);
    expect(flee[0].state).toBe('flee');
  });
});

describe('ManipulationSystem', () => {
  it('aplica elecciones de diálogo en español mutando ejes, diplomacia y alertas de engaño', () => {
    const manip = new ManipulationSystem();
    const grizk = manip.getOfferById('offer_grizk_bridge');
    expect(grizk).toBeDefined();
    expect(grizk!.npcName).toContain('Grizk');

    const prevAlerts = manip.getDeceptionAlerts();
    const outcome = manip.applyDialogueChoice('offer_grizk_bridge', 'grizk_reveal_bluff');

    expect(outcome.deceptionDetected).toBe(true);
    expect(outcome.diplomacy).toBe('truce');
    expect(manip.getDeceptionAlerts()).toBe(prevAlerts + 1);
    expect(manip.getFactionRelation('duendes').trust).toBeGreaterThan(50);
    expect(manip.getFactionRelation('duendes').debt).toBe(25);
    expect(manip.hasKnowledge('mapa_hueco_duendes')).toBe(true);

    // Elección corrupta de Aetherion aumenta corrupción
    const prevCorr = manip.getCorruption();
    const aeth = manip.applyDialogueChoice('offer_aetherion_equation', 'aetherion_accept');
    expect(aeth.corruption).toBeGreaterThan(prevCorr);
  });

  it('baitFactionConflict otorga bono y actualiza feed en español; evaluateBetrayalUtility es determinista', () => {
    const manip = new ManipulationSystem();
    const res = manip.baitFactionConflict('xenon_alien', 'duendes', 'Cráter del OVNI');
    expect(res.bonusScore).toBe(150);
    expect(manip.getDiplomacy('duendes')).toBe('hostile');
    expect(manip.getSnapshot().alertFeed.some((m) => m.includes('MANIPULACIÓN FACCIONAL'))).toBe(true);

    // Con poca confianza, deuda negativa, poca vida y corrupción alta -> traición segura
    manip.applyDialogueChoice('offer_grizk_bridge', 'grizk_trust_truce');
    const betrayal = manip.evaluateBetrayalUtility('duendes', 0.25, 80, 0.1);
    expect(betrayal.utility).toBeGreaterThan(0.55);
    expect(betrayal.shouldBetray).toBe(true);
  });
});
