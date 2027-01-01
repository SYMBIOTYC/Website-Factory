import test from 'node:test';
import assert from 'node:assert/strict';
import { canTransition, assertTransition, RUN_STATES } from '../src/run-state.js';

test('run state transitions allow only the pipeline sequence', () => {
  assert.equal(canTransition('REQUESTED', 'SPECIFIED'), true);
  assert.equal(canTransition('SPECIFIED', 'IMPLEMENTING'), true);
  assert.equal(canTransition('READY_FOR_RELEASE', 'DEPLOYED'), true);
  assert.equal(canTransition('REQUESTED', 'DEPLOYED'), false);
  assert.equal(canTransition('DEPLOYED', 'FAILED'), false);
});

test('assertTransition throws for invalid transitions', () => {
  assert.doesNotThrow(() => assertTransition('REQUESTED', 'SPECIFIED'));
  assert.throws(() => assertTransition('REQUESTED', 'DEPLOYED'), /Invalid run transition/);
});

test('run state constants are frozen', () => {
  assert.equal(Object.isFrozen(RUN_STATES), true);
});
