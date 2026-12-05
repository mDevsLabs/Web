import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Box3, Group } from 'three';
import { EAST_QUAY, eastQuayStations, renderEastQuay, WORLD_PARAPET } from '../src/blackworld/east-quay.ts';
import { Batch } from '../src/render/primitives.ts';

test('les stations du quai appartiennent chacune à un seul intervalle et restent stables', () => {
  const all = eastQuayStations(400, 500);
  assert.equal(all.length, 10);
  assert.deepEqual(all, eastQuayStations(400, 500));
  assert.deepEqual(all, [...eastQuayStations(400, 445), ...eastQuayStations(445, 500)]);
  assert.deepEqual(eastQuayStations(300, 400), []);
});

test('le quai reste contre le parapet et le LOD intermédiaire ne garde que les défenses', () => {
  const near = new Batch();
  const middle = new Batch();
  renderEastQuay(near, middle, 400, 500);
  const closeGroup = new Group();
  const middleGroup = new Group();
  near.finish(closeGroup);
  middle.finish(middleGroup);
  const bounds = new Box3().setFromObject(closeGroup);
  assert.ok(bounds.min.x > EAST_QUAY.wallX - WORLD_PARAPET.width / 2 - 0.01);
  assert.ok(bounds.min.y > EAST_QUAY.waterY);
  assert.ok(bounds.min.z >= EAST_QUAY.minZ && bounds.max.z <= EAST_QUAY.maxZ);
  assert.equal(middleGroup.children.length, 1);
  assert.ok(closeGroup.children.length <= 4);
});

test('aucun décor hors du tronçon pilote', () => {
  const near = new Batch();
  const middle = new Batch();
  renderEastQuay(near, middle, 0, 100);
  assert.equal(near.entries.size, 0);
  assert.equal(middle.entries.size, 0);
});
