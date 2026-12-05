import assert from 'node:assert/strict';
import test from 'node:test';
import { scopeClassFor, scopeOpticSize, scopeReticleSvg } from '../src/ui/scope-reticles.ts';

test('les deux snipers utilisent la classe sniper, les autres armes le réflexe', () => {
  assert.equal(scopeClassFor('dmr'), 'sniper');
  assert.equal(scopeClassFor('marksman'), 'sniper');
  for (const id of ['ar', 'smg', 'shotgun', 'pistol', 'revolver', 'lmg', 'burst', 'pdw', 'launcher', 'knife']) {
    assert.equal(scopeClassFor(id), 'reflex', id);
  }
});

test('chaque sniper reçoit un réticule distinct : chevrons pour le SR-25, BDC pour le S-96', () => {
  const dmr = scopeReticleSvg('dmr');
  const marksman = scopeReticleSvg('marksman');
  assert.ok(dmr.startsWith('<g>') && dmr.endsWith('</g>'));
  assert.ok(dmr.includes('M92 114L100 122L108 114'));
  assert.ok(marksman.includes('M92 114L100 122L108 114') === false);
  for (const label of ['100', '200', '300']) assert.ok(marksman.includes(`>${label}</text>`), label);
});

test('le style de réticule et la taille optique restent bornés', () => {
  const reflex = scopeReticleSvg('ar', 'cross');
  assert.ok(reflex.includes('M100 72V92'));
  assert.ok(scopeReticleSvg('ar', 'circle').includes('r="9"'));
  assert.equal(scopeOpticSize('marksman', 25), 25);
  assert.equal(scopeOpticSize('ar', 40), 34);
  assert.equal(scopeOpticSize('pistol', 22), 22);
});