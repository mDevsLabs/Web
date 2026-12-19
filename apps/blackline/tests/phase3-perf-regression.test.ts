import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from 'three';
import { angleDiff, rayBox } from '../src/math.ts';
import { Navigation } from '../src/navigation.ts';
import { AutoQualityGovernor } from '../src/game/auto-quality.ts';
import { FramePacer } from '../src/game/frame-pacer.ts';
import { TouchInput } from '../src/input.ts';
import { invalidateSpatialGrid, nearBoxes } from '../src/spatial.ts';
import { finishMaterial, disposeSurfaceCaches } from '../src/surfaces.ts';
import { simplifyMaterials, disposeSimplifiedMaterials } from '../src/render/material-simplify.ts';

test('BL-29 : simplifyMaterials retire normalMap sur Lambert', () => {
  const mat = new T.MeshStandardMaterial({ color: 0xffffff });
  mat.normalMap = new T.DataTexture(new Uint8Array(4), 1, 1);
  const mesh = new T.Mesh(new T.BoxGeometry(), mat);
  simplifyMaterials(mesh);
  assert.ok(mesh.material instanceof T.MeshLambertMaterial);
  assert.equal((mesh.material as T.MeshLambertMaterial).normalMap, null);
  disposeSimplifiedMaterials();
});

test('BL-30 : rayBox et angleDiff donnent des résultats exacts sans allocation', () => {
  const box = { x: 0, z: 10, w: 4, d: 4, h: 4 };
  const hit = rayBox({ x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: 1 }, box, 50);
  assert.equal(hit, 8);
  assert.equal(rayBox({ x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: -1 }, box, 50), null);
  assert.ok(Math.abs(angleDiff(Math.PI * 0.9, -Math.PI * 0.9) - (-Math.PI * 0.2)) < 1e-6);
});

test('BL-31 : Navigation réutilise ses tampons et produit un chemin valide', () => {
  const nav = new Navigation(40, 40, [{ x: 0, z: 0, w: 4, d: 2, h: 3 }]);
  const p1 = nav.path({ x: -8, z: -8 }, { x: 8, z: 8 });
  const p2 = nav.path({ x: -8, z: -8 }, { x: 8, z: 8 });
  assert.ok(p1.length > 0);
  assert.deepEqual(p1, p2);
});

test('BL-34 : AutoQualityGovernor peut remonter au-delà du plafond calibré après longue fluidité', () => {
  const gov = new AutoQualityGovernor('performance', 'performance');
  let raised: string | null = null;
  for (let i = 0; i < gov.raiseDelay * 4; i++) {
    raised = gov.sample(60, 60, false, true);
  }
  assert.equal(raised, 'balanced');
  assert.equal(gov.ceiling, 'balanced');
});

test('BL-39 : TouchInput maintient firing/gas/brake par compteurs', () => {
  const touch = new TouchInput();
  touch.begin(1, 'fire', { x: 0, y: 0 });
  touch.begin(2, 'fire', { x: 5, y: 5 });
  assert.equal(touch.firing, true);
  touch.release(1);
  assert.equal(touch.firing, true);
  touch.release(2);
  assert.equal(touch.firing, false);
});

test('BL-40 : nearBoxes renvoie une copie sur < 80 boîtes et invalidateSpatialGrid rafraîchit', () => {
  const small = [{ x: 0, z: 0, w: 2, d: 2, h: 2 }];
  const copy = nearBoxes(small, { x: 0, z: 0 }, 5);
  assert.notEqual(copy, small);
  const large = Array.from({ length: 90 }, (_, i) => ({ x: i * 10, z: 0, w: 2, d: 2, h: 2 }));
  assert.equal(nearBoxes(large, { x: 0, z: 0 }, 3).length, 1);
  large[0].x = 500;
  invalidateSpatialGrid(large);
  assert.equal(nearBoxes(large, { x: 0, z: 0 }, 3).length, 0);
});

test('BL-42 : finishMaterial ne mute pas le matériau source', () => {
  const base = new T.MeshStandardMaterial({ color: 0x334455, metalness: 0.7, roughness: 0.3 });
  const finished = finishMaterial(base, 'metal');
  assert.notEqual(finished, base);
  assert.equal(base.map, null);
  assert.ok(finished.map !== null);
  disposeSurfaceCaches();
});

test('BL-47 : FramePacer renvoie un délai > 0 lorsque la cible basse est éloignée', () => {
  const pacer = new FramePacer();
  pacer.due(0, 15);
  pacer.rendered(0);
  assert.ok(pacer.delay(5) > 0);
});
