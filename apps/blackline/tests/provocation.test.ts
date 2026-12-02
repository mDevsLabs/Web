import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createProvocationMemory,
  isProvoked,
  noteAim,
  noteDamage,
  noteFactionKill,
  notePrime,
  noteShot,
  tickProvocation,
} from '../src/blackworld/provocation.ts';

test('la vue seule à 45 m ne rend pas un PNJ hostile', () => {
  const memory = createProvocationMemory();
  assert.equal(isProvoked(memory, 10, 45), false);
  assert.equal(noteAim(memory, 10, 0.2, 45, true), false);
  assert.equal(isProvoked(memory, 10.2, 45), false);
});

test('viser 1,5 s à moins de 22 m déclenche la provocation', () => {
  const memory = createProvocationMemory();
  assert.equal(noteAim(memory, 0, 0.6, 18, true), false);
  assert.equal(noteAim(memory, 0.6, 0.6, 18, true), false);
  assert.equal(noteAim(memory, 1.2, 0.5, 18, true), true);
  assert.equal(isProvoked(memory, 1.7, 18), true);
  assert.equal(memory.source, 'aim');
});

test('un tir à moins de 25 m avec ligne de vue provoque, un tir sans vue non', () => {
  const near = createProvocationMemory();
  assert.equal(noteShot(near, 2, 24.9, true), true);
  assert.equal(isProvoked(near, 3, 24.9), true);
  const blocked = createProvocationMemory();
  assert.equal(noteShot(blocked, 2, 24.9, false), false);
  assert.equal(isProvoked(blocked, 3, 24.9), false);
  const far = createProvocationMemory();
  assert.equal(noteShot(far, 2, 25, true), false);
});

test('dégâts, mort de faction et prime sont des provocations légitimes', () => {
  const damaged = createProvocationMemory();
  noteDamage(damaged, 4);
  assert.equal(isProvoked(damaged, 5, 80), true);
  const faction = createProvocationMemory();
  noteFactionKill(faction, 6);
  assert.equal(isProvoked(faction, 7, 80), true);
  const prime = createProvocationMemory();
  notePrime(prime, 8);
  assert.equal(isProvoked(prime, 9, 80), true);
});

test('le calme revient après 20 s, mais seulement si le joueur s’est éloigné à plus de 40 m', () => {
  const memory = createProvocationMemory();
  noteDamage(memory, 0);
  assert.equal(isProvoked(memory, 21, 39), true);
  assert.equal(isProvoked(memory, 21, 41), false);
  assert.equal(tickProvocation(memory, 21, 41), false);
  assert.equal(isProvoked(memory, 22, 41), false);
});

test('sans nouvelle provocation, la visée se dissipe après 8 s', () => {
  const memory = createProvocationMemory();
  noteAim(memory, 0, 1.5, 18, true);
  assert.equal(memory.aimTime, 1.5);
  tickProvocation(memory, 9, 18);
  assert.ok(memory.aimTime < 1.5);
});
