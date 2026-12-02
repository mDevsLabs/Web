import assert from 'node:assert/strict';
import test from 'node:test';
import type { LampPlacement } from '../src/blackworld/city-layout.ts';
import { lampHeadPosition, lampKey, pickNearestLamps, streetLightBudget } from '../src/blackworld/street-lights.ts';
import { windowOccupancy } from '../src/blackworld/world-time.ts';

const lamp = (x: number, z: number, rotY = 0): LampPlacement => ({ x, z, rotY, district: 'owl' });

test('Éclairage public : budget de lumières selon la qualité, aucune sur mobile', () => {
  assert.equal(streetLightBudget('ultra', false), 8);
  assert.equal(streetLightBudget('balanced', false), 4);
  assert.equal(streetLightBudget('performance', false), 0);
  assert.equal(streetLightBudget('ultra', true), 0);
});

test('Éclairage public : sélection des lampadaires intacts les plus proches', () => {
  const lamps = [lamp(50, 0), lamp(5, 0), lamp(-10, 0), lamp(2, 2), lamp(200, 0)];
  const broken = new Set([lampKey(2, 2)]);
  const picked = pickNearestLamps(lamps, { x: 0, z: 0 }, 2, (k) => broken.has(k));
  assert.deepEqual(
    picked.map((p) => p.lamp.x),
    [5, -10],
    'Le lampadaire brisé est ignoré, tri par distance'
  );
  assert.equal(pickNearestLamps(lamps, { x: 0, z: 0 }, 10, () => false).length, 4, 'Hors rayon ignoré');
  assert.equal(pickNearestLamps(lamps, { x: 0, z: 0 }, 0, () => false).length, 0);
});

test('Éclairage public : l’optique suit la rotation de la tête de lampadaire', () => {
  const p0 = lampHeadPosition(lamp(10, 10, 0));
  assert.ok(p0.x > 10 && Math.abs(p0.z - 10) < 1e-9 && p0.y > 6);
  const p90 = lampHeadPosition(lamp(10, 10, Math.PI / 2));
  assert.ok(Math.abs(p90.x - 10) < 1e-9 && p90.z < 10);
});

test('Fenêtres allumées : soirée pleine, creux nocturne, reprise au petit matin', () => {
  const at = (h: number, m = 0) => new Date(2026, 11, 2, h, m, 0);
  assert.equal(windowOccupancy(at(20)), 1);
  assert.equal(windowOccupancy(at(3)), 0.3);
  assert.ok(windowOccupancy(at(0, 30)) < 1 && windowOccupancy(at(0, 30)) > 0.3);
  assert.ok(windowOccupancy(at(6, 30)) > 0.3 && windowOccupancy(at(6, 30)) < 0.75);
});
