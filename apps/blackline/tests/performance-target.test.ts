import assert from 'node:assert/strict';
import test from 'node:test';
import { adaptiveFloor, targetFPS } from '../src/game/performance-policy.ts';
import { DEFAULT_SETTINGS } from '../src/types.ts';

test('la cible FPS est plafonnée à la fréquence réelle de l’écran', () => {
  assert.equal(targetFPS('playing', DEFAULT_SETTINGS, false, 60), 60);
  assert.equal(targetFPS('playing', DEFAULT_SETTINGS, false, 59.94), 59.94);
  assert.equal(targetFPS('playing', DEFAULT_SETTINGS, false, 90), 90);
  assert.equal(targetFPS('playing', DEFAULT_SETTINGS, false, 120), 120);
  assert.equal(targetFPS('playing', DEFAULT_SETTINGS, false, 144), 140);
  assert.equal(targetFPS('playing', DEFAULT_SETTINGS, false, 240), 140);
  assert.equal(targetFPS('playing', { ...DEFAULT_SETTINGS, batterySaver: true }, false, 144), 30);
  assert.equal(targetFPS('menu', DEFAULT_SETTINGS, false, 60), 15);
  assert.equal(targetFPS('playing', DEFAULT_SETTINGS, true, 60), 0);
});

test('le plancher de résolution suit la règle AGENTS n°7 (75 % desktop / 70 % mobile / 50 % Performance)', () => {
  assert.equal(adaptiveFloor(false, 'ultra'), 0.75);
  assert.equal(adaptiveFloor(false, 'balanced'), 0.75);
  assert.equal(adaptiveFloor(true, 'auto'), 0.7);
  assert.equal(adaptiveFloor(false, 'performance'), 0.5);
  assert.equal(adaptiveFloor(true, 'performance'), 0.5);
});
