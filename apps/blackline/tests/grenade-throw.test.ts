import assert from 'node:assert/strict';
import test from 'node:test';
import {
  THROW_PIN,
  THROW_RECOVER,
  THROW_RELEASE,
  THROW_WINDUP,
  idleThrow,
  startThrow,
  stepThrow,
  throwPose,
} from '../src/game/grenade-throw.ts';

test('la séquence de lancer traverse dégoupillage, armement, relâchement et récupération', () => {
  let state = startThrow('smoke');
  assert.equal(state.phase, 'pin');
  assert.equal(state.kind, 'smoke');
  assert.equal(stepThrow(state, THROW_PIN - 0.01).state.phase, 'pin');
  let step = stepThrow(state, THROW_PIN);
  assert.equal(step.state.phase, 'windup');
  assert.equal(step.release, false);
  step = stepThrow(step.state, THROW_WINDUP);
  assert.equal(step.state.phase, 'release');
  assert.equal(step.release, true);
  step = stepThrow(step.state, THROW_RELEASE);
  assert.equal(step.state.phase, 'recover');
  step = stepThrow(step.state, THROW_RECOVER);
  assert.equal(step.state.phase, 'idle');
  assert.equal(step.finished, true);
  assert.equal(step.state.kind, null);
});

test('le relâchement n’est signalé qu’une seule fois par lancer', () => {
  let state = startThrow('frag');
  let releases = 0;
  for (let i = 0; i < 120; i++) {
    const step = stepThrow(state, 1 / 60);
    if (step.release) releases++;
    state = step.state;
  }
  assert.equal(releases, 1);
  assert.equal(idleThrow().phase, 'idle');
  assert.equal(stepThrow(idleThrow(), 1).release, false);
});

test('la pose montre la main, la goupille puis fait disparaître la grenade au relâchement', () => {
  const pin = throwPose({ phase: 'pin', kind: 'frag', time: THROW_PIN * 0.25 });
  const release = throwPose({ phase: 'release', kind: 'frag', time: THROW_RELEASE * 0.5 });
  assert.equal(pin.handVisible, true);
  assert.equal(pin.grenadeVisible, true);
  assert.ok(pin.pin > 0 && pin.pin < 1);
  assert.equal(release.grenadeVisible, false);
  assert.equal(release.handVisible, true);
  assert.equal(throwPose(idleThrow()).handVisible, false);
});