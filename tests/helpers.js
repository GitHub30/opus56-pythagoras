import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { Sim } from '../src/physics/sim.js';

let ready;
export async function makeSim(world, opts) {
  ready ??= RAPIER.init();
  await ready;
  return new Sim(RAPIER, { gravity: 980.665, dt: 0.001, bodies: [], ...world }, opts);
}

export const STEEL = 7.85, GLASS = 2.5, WOOD = 0.65;

export function ball(id, pos, r = 0.8, density = STEEL, extra = {}) {
  return { id, type: 'dynamic', pos, ball: { r, crr: 0, ...extra.ball }, canSleep: false, colliders: [{ shape: 'ball', r, density, mu: 0.6, e: 0, ...extra.col }] };
}

export const near = (a, b, tol) => Math.abs(a - b) <= tol * Math.abs(b);
