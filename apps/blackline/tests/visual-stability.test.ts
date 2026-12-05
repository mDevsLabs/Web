import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LinearFilter, Texture } from 'three';
import { applyTextureAnisotropy } from '../src/render/texture-filtering.ts';
import { snapShadowAnchor } from '../src/blackworld/shadow-snap.ts';
import { streamingLead } from '../src/blackworld/visual-lod.ts';
import { stepAdaptiveResolution } from '../src/game/performance-policy.ts';

test('la résolution exige quatre mesures lentes consécutives et respecte le plancher', () => {
  const sample = (scale: number, streak: number, fps: number) => stepAdaptiveResolution(scale, streak, fps, 60, .75);
  assert.deepEqual(sample(.8, 3, 54), { scale: .8, streak: 0 });
  assert.deepEqual(sample(.8, -8, 40), { scale: .8, streak: 1 });
  assert.deepEqual(sample(.8, 2, 40), { scale: .8, streak: 3 });
  assert.deepEqual(sample(.8, 3, 40), { scale: .75, streak: 0 });
  assert.ok(Math.abs(stepAdaptiveResolution(.9, 3, 40, 60, .5).scale - .85) < 1e-9);
  assert.deepEqual(sample(.75, 0, 40), { scale: .75, streak: 0 });
});

test('la résolution remonte après douze mesures fluides sans dépasser le natif', () => {
  assert.deepEqual(stepAdaptiveResolution(.95, 3, 60, 60, .75), { scale: .95, streak: -1 });
  assert.deepEqual(stepAdaptiveResolution(.95, -10, 60, 60, .75), { scale: .95, streak: -11 });
  assert.deepEqual(stepAdaptiveResolution(.95, -11, 60, 60, .75), { scale: 1, streak: 0 });
  assert.ok(Math.abs(stepAdaptiveResolution(.8, -11, 60, 60, .75).scale - .85) < 1e-9);
});

test('l’ancre se cale sur les deux axes de la lumière sans changer sa profondeur', () => {
  const texel = .125;
  const light = { x: 0, y: 1, z: 1 };
  const anchor = snapShadowAnchor(2.07, 3.04, light, texel);
  const onGrid = (value: number) => Math.abs(value / texel - Math.round(value / texel)) < 1e-10;
  assert.ok(onGrid(anchor.x));
  assert.ok(onGrid((anchor.y - anchor.z) / Math.SQRT2));
  assert.ok(Math.abs(anchor.y + anchor.z - 3.04) < 1e-10);
});

test('le streaming anticipe un trajet rapide sans anticiper la marche ni un téléport', () => {
  assert.deepEqual(streamingLead(.4, 0, .1), { x: 0, z: 0 });
  assert.deepEqual(streamingLead(0, -2, .1), { x: 0, z: -21 });
  assert.deepEqual(streamingLead(10, 0, .1), { x: 60, z: 0 });
  assert.deepEqual(streamingLead(13, 0, .1), { x: 0, z: 0 });
});

test('l’anisotropie respecte le palier sans toucher aux textures sans mipmaps', () => {
  const surface = new Texture();
  const overlay = new Texture();
  overlay.minFilter = LinearFilter;
  applyTextureAnisotropy([surface, overlay], 'balanced');
  assert.equal(surface.anisotropy, 4);
  assert.equal(overlay.anisotropy, 1);
  const version = surface.version;
  applyTextureAnisotropy([surface, overlay], 'balanced');
  assert.equal(surface.version, version);
});
