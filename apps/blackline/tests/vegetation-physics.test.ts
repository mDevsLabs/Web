import assert from 'node:assert/strict';
import test from 'node:test';
import { getBlackowlCity } from '../src/blackworld/city-generator.ts';
import { flavorColliders, planDistrictFlavor } from '../src/blackworld/flavor-layout.ts';
import { visible } from '../src/math.ts';

test('le plan du mobilier de quartier est déterministe', () => {
  const city = getBlackowlCity();
  for (const ch of city.chunks.values()) {
    assert.deepEqual(planDistrictFlavor(ch), planDistrictFlavor(ch));
  }
});

test('chaque haie dessinée a un collider exact qui bloque corps et balles', () => {
  const city = getBlackowlCity();
  let hedges = 0;
  for (const ch of city.chunks.values()) {
    for (const it of planDistrictFlavor(ch)) {
      if (it.type !== 'hedge') continue;
      hedges++;
      const col = city.map.props.find(
        (p) => p.kind === 'bush' && p.x === it.x && p.z === it.z && p.w === it.w && p.d === it.d
      );
      assert.ok(col, `haie sans collider en (${it.x.toFixed(1)}, ${it.z.toFixed(1)})`);
      assert.equal(col.passBullets, undefined);
      assert.ok(col.h >= 1);
      // Un tir à hauteur de hanche à travers la haie est arrêté.
      const alongX = it.w >= it.d;
      const a = alongX ? { x: it.x, y: 0.7, z: it.z - 1.5 } : { x: it.x - 1.5, y: 0.7, z: it.z };
      const b = alongX ? { x: it.x, y: 0.7, z: it.z + 1.5 } : { x: it.x + 1.5, y: 0.7, z: it.z };
      assert.equal(visible(a, b, [col]), false);
    }
  }
  assert.ok(hedges > 0, 'la ville doit contenir des haies');
});

test('tout le mobilier solide du plan est présent dans les colliders de la carte', () => {
  const city = getBlackowlCity();
  const keys = new Set(city.map.props.map((p) => `${p.kind}:${p.x}:${p.z}:${p.w}:${p.d}`));
  for (const ch of city.chunks.values()) {
    for (const col of flavorColliders(planDistrictFlavor(ch), ch.district)) {
      assert.ok(keys.has(`${col.kind}:${col.x}:${col.z}:${col.w}:${col.d}`), `${col.kind} absent de la carte`);
      assert.equal(col.collisionOnly, true);
    }
  }
});
