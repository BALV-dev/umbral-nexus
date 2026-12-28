import { describe, expect, it } from 'vitest';
import {
  AnimLODScheduler,
  CombatFrameMachine,
  DEFAULT_ATTACK_FRAMES,
  VerletSpringBone,
  computeLookAtWeights,
  criticalSpringAngleExact,
  criticalSpringExact,
  getAnimLODBand,
  nlerpQuat,
  slerpQuat,
  solveFABRIK,
  solveTwoBoneIK,
  type AnimVec3,
} from '../../src/animation';

function dist(a: AnimVec3, b: AnimVec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

describe('SpringMath', () => {
  it('criticalSpringExact es invariante respecto al timestep (1×0.1s vs 10×0.01s)', () => {
    const [x1, v1] = criticalSpringExact(0, 1.5, 5.0, 0.15, 0.1);

    let x2 = 0;
    let v2 = 1.5;
    for (let i = 0; i < 10; i++) {
      [x2, v2] = criticalSpringExact(x2, v2, 5.0, 0.15, 0.01);
    }

    expect(Math.abs(x1 - x2)).toBeLessThan(1e-4);
    expect(Math.abs(v1 - v2)).toBeLessThan(1e-4);
    expect(Number.isFinite(x1)).toBe(true);
    expect(Number.isFinite(v1)).toBe(true);
  });

  it('criticalSpringExact converge suavemente sin NaN incluso con halflife pequeño', () => {
    let x = -10;
    let v = 0;
    for (let i = 0; i < 120; i++) {
      [x, v] = criticalSpringExact(x, v, 3.5, 0.08, 1 / 60);
    }
    expect(Math.abs(x - 3.5)).toBeLessThan(1e-3);
    expect(Math.abs(v)).toBeLessThan(1e-3);
  });

  it('criticalSpringAngleExact toma siempre el arco más corto', () => {
    const from = Math.PI - 0.1;
    const to = -Math.PI + 0.1;
    const [next] = criticalSpringAngleExact(from, 0, to, 0.1, 0.05);
    // Debe avanzar cruzando ±PI (cerca de PI o -PI), no atravesando 0
    expect(Math.abs(next)).toBeGreaterThan(2.5);
  });

  it('slerpQuat y nlerpQuat toman el arco más corto y conservan norma unitaria', () => {
    const q0 = { x: 0, y: 0, z: 0, w: 1 };
    const q1 = { x: 0, y: -Math.sin(0.2), z: 0, w: -Math.cos(0.2) }; // mismo hemisferio opuesto
    const out = { x: 0, y: 0, z: 0, w: 1 };

    slerpQuat(q0, q1, 0.5, out);
    expect(Math.abs(Math.hypot(out.x, out.y, out.z, out.w) - 1)).toBeLessThan(1e-5);
    expect(out.w).toBeGreaterThan(0.9);

    nlerpQuat(q0, q1, 0.5, out);
    expect(Math.abs(Math.hypot(out.x, out.y, out.z, out.w) - 1)).toBeLessThan(1e-5);
    expect(out.w).toBeGreaterThan(0.9);
  });
});

describe('IKSolver', () => {
  it('solveTwoBoneIK preserva longitudes l1/l2 y alcanza objetivos válidos con error < 1e-4', () => {
    const root: AnimVec3 = { x: 0, y: 1.0, z: 0 };
    const mid: AnimVec3 = { x: 0, y: 0.55, z: -0.05 };
    const end: AnimVec3 = { x: 0, y: 0.12, z: 0 };
    const l1 = dist(root, mid);
    const l2 = dist(mid, end);
    const pole: AnimVec3 = { x: 0, y: 0, z: -1 };

    const targets: AnimVec3[] = [
      { x: 0, y: 0.3, z: -0.25 },
      { x: 0.1, y: 0.42, z: 0.15 },
      { x: -0.08, y: 0.25, z: -0.1 },
      { x: 0, y: 0.72, z: -0.4 },
    ];

    for (const target of targets) {
      const res = solveTwoBoneIK(root, mid, end, target, pole);
      expect(res.reachable).toBe(true);
      expect(Math.abs(dist(root, res.mid) - l1)).toBeLessThan(1e-5);
      expect(Math.abs(dist(res.mid, res.end) - l2)).toBeLessThan(1e-5);
      expect(dist(res.end, target)).toBeLessThan(1e-4);
    }
  });

  it('solveTwoBoneIK extiende en línea recta de forma segura si el objetivo es inalcanzable', () => {
    const root: AnimVec3 = { x: 0, y: 1.0, z: 0 };
    const mid: AnimVec3 = { x: 0, y: 0.5, z: 0 };
    const end: AnimVec3 = { x: 0, y: 0.0, z: 0 };
    const target: AnimVec3 = { x: 0, y: -5.0, z: 0 };

    const res = solveTwoBoneIK(root, mid, end, target, { x: 0, y: 0, z: -1 });
    expect(res.reachable).toBe(false);
    expect(Math.abs(dist(root, res.mid) - 0.5)).toBeLessThan(1e-5);
    expect(Math.abs(dist(res.mid, res.end) - 0.5)).toBeLessThan(1e-5);
    expect(Math.abs(res.end.y - 0.0)).toBeLessThan(1e-5);
    expect(Number.isFinite(res.mid.x)).toBe(true);
    expect(Number.isFinite(res.end.y)).toBe(true);
  });

  it('solveFABRIK converge < 1e-3 en <= 10 iteraciones para cadenas de 6 segmentos y maneja inalcanzables', () => {
    const lengths = [1.0, 0.9, 0.8, 0.7, 0.6, 0.5];
    const makeChain = (): AnimVec3[] => {
      const nodes: AnimVec3[] = [{ x: 0, y: 0, z: 0 }];
      let z = 0;
      for (const l of lengths) {
        z += l;
        nodes.push({ x: 0, y: 0, z });
      }
      return nodes;
    };

    // Alcanzable
    const chain = makeChain();
    const target: AnimVec3 = { x: 1.6, y: 0.8, z: 2.2 };
    const iters = solveFABRIK(chain, lengths, target, 10, 1e-3);
    expect(iters).toBeLessThanOrEqual(10);
    expect(dist(chain[chain.length - 1], target)).toBeLessThan(1e-3);
    for (let i = 0; i < lengths.length; i++) {
      expect(Math.abs(dist(chain[i], chain[i + 1]) - lengths[i])).toBeLessThan(1e-4);
    }

    // Inalcanzable: extensión recta sin NaN
    const farTarget: AnimVec3 = { x: 0, y: 20, z: 0 };
    solveFABRIK(chain, lengths, farTarget, 10, 1e-3);
    const totalLen = lengths.reduce((a, b) => a + b, 0);
    expect(Math.abs(chain[chain.length - 1].y - totalLen)).toBeLessThan(1e-4);
    expect(chain.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z))).toBe(true);
  });

  it('computeLookAtWeights distribuye yaw/pitch y atenúa detrás de la espalda', () => {
    const front = computeLookAtWeights(0.4, 0.2);
    expect(front.blend).toBeCloseTo(1, 5);
    expect(front.spine1Yaw + front.spine2Yaw + front.neckYaw + front.headYaw).toBeCloseTo(0.4, 5);
    expect(front.spine1Pitch + front.spine2Pitch + front.neckPitch + front.headPitch).toBeCloseTo(0.2, 5);

    const back = computeLookAtWeights(Math.PI, 0);
    expect(back.blend).toBe(0);
    expect(back.headYaw).toBe(0);
  });
});

describe('VerletSpringBone', () => {
  it('conserva longitud de segmentos, responde a gravedad y evita NaN en teletransporte', () => {
    const chain = new VerletSpringBone({
      nodeCount: 5,
      segmentLength: 0.25,
      restDirection: { x: 0, y: 0, z: 1 },
      drag: 0.08,
      iterations: 4,
    });
    const anchor: AnimVec3 = { x: 0, y: 2, z: 0 };
    chain.reset(anchor);

    for (let i = 0; i < 40; i++) {
      chain.step(anchor, 1 / 60, { x: 0, y: -9.81, z: 0 }, anchor);
    }

    // Bajo gravedad, la punta debe caer por debajo del ancla
    expect(chain.positions[4].y).toBeLessThan(anchor.y - 0.5);
    for (let i = 0; i < 4; i++) {
      expect(Math.abs(dist(chain.positions[i], chain.positions[i + 1]) - 0.25)).toBeLessThan(0.02);
    }

    // Teletransporte brusco -> reset limpio y finito
    const farAnchor: AnimVec3 = { x: 50, y: 10, z: -40 };
    chain.step(farAnchor, 1 / 60, { x: 0, y: -9.81, z: 0 }, farAnchor);
    expect(dist(chain.positions[0], farAnchor)).toBeLessThan(1e-5);
    expect(chain.positions.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z))).toBe(true);
  });
});

describe('CombatFrameMachine', () => {
  it('avanza startup -> active -> recovery -> idle y pausa durante hitstop', () => {
    const fsm = new CombatFrameMachine();
    const seen: string[] = [];
    fsm.onEvent((ev) => {
      if (ev.type === 'phase') seen.push(ev.phase);
    });

    const started = fsm.start(DEFAULT_ATTACK_FRAMES.espada_runica_1);
    expect(started).toBe(true);
    expect(fsm.getPhase()).toBe('startup');

    // Pasar a active (startup = 0.08)
    fsm.update(0.09);
    expect(fsm.getPhase()).toBe('active');
    expect(fsm.isActiveHitbox()).toBe(true);

    // Disparar hitstop de 0.06s -> debe congelar la fase en active
    fsm.triggerHitstop(0.06);
    expect(fsm.isHitstopActive()).toBe(true);
    expect(fsm.isActiveHitbox()).toBe(false);
    fsm.update(0.05, true);
    expect(fsm.getPhase()).toBe('active');
    expect(fsm.isHitstopActive()).toBe(true);

    // Termina hitstop y continúa a recovery -> idle
    fsm.update(0.02, true);
    expect(fsm.isHitstopActive()).toBe(false);
    fsm.update(0.2);
    expect(fsm.getPhase()).toBe('recovery');
    fsm.update(0.3);
    expect(fsm.getPhase()).toBe('idle');

    expect(seen).toEqual(['startup', 'active', 'recovery', 'idle']);
  });
});

describe('AnimLODScheduler', () => {
  it('clasifica distancias en LOD0..LOD3 y throttlea actualizaciones por banda', () => {
    expect(getAnimLODBand(5, true)).toBe(0);
    expect(getAnimLODBand(35, true)).toBe(1);
    expect(getAnimLODBand(80, true)).toBe(2);
    expect(getAnimLODBand(150, true)).toBe(3);
    expect(getAnimLODBand(5, false)).toBe(3);

    const sched = new AnimLODScheduler(undefined, 3, 8);
    let updatesLod0 = 0;
    let updatesLod1 = 0;
    let updatesLod2 = 0;
    let updatesLod3 = 0;

    for (let f = 0; f < 24; f++) {
      sched.beginFrame();
      if (sched.evaluate(0, 10, true, true).update) updatesLod0++;
      if (sched.evaluate(0, 35, true, true).update) updatesLod1++;
      if (sched.evaluate(0, 80, true, true).update) updatesLod2++;
      if (sched.evaluate(0, 150, true, true).update) updatesLod3++;
    }

    expect(updatesLod0).toBe(24);
    expect(updatesLod1).toBe(8);
    expect(updatesLod2).toBe(3);
    expect(updatesLod3).toBe(0);
  });
});
