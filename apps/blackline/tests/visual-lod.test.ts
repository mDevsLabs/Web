import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BUILDING_LOD,
  NPC_LOD,
  chunkTier,
  visualTier,
} from '../src/blackworld/visual-lod.ts';

test('LOD PNJ : complet < 20 m, simplifié 20–60 m, silhouette 60–170 m, disparition au-delà', () => {
  assert.equal(visualTier(0, undefined, NPC_LOD), 'full');
  assert.equal(visualTier(19.9, undefined, NPC_LOD), 'full');
  assert.equal(visualTier(20, undefined, NPC_LOD), 'mid');
  assert.equal(visualTier(59.9, undefined, NPC_LOD), 'mid');
  assert.equal(visualTier(60, undefined, NPC_LOD), 'far');
  assert.equal(visualTier(170, undefined, NPC_LOD), 'far');
  assert.equal(visualTier(170.1, undefined, NPC_LOD), 'cull');
  assert.equal(visualTier(Number.NaN, undefined, NPC_LOD), 'cull');
});

test('LOD PNJ : l’hystérésis de 12 % supprime le scintillement 19 ↔ 21 m', () => {
  // En complet, on reste complet jusqu’à 22,4 m.
  assert.equal(visualTier(21, 'full', NPC_LOD), 'full');
  assert.equal(visualTier(22.4, 'full', NPC_LOD), 'full');
  assert.equal(visualTier(22.5, 'full', NPC_LOD), 'mid');
  // En simplifié, il faut redescendre sous 17,6 m pour redevenir complet.
  assert.equal(visualTier(19, 'mid', NPC_LOD), 'mid');
  assert.equal(visualTier(18, 'mid', NPC_LOD), 'mid');
  assert.equal(visualTier(17.5, 'mid', NPC_LOD), 'full');
  // La frontière 60 m est également stable.
  assert.equal(visualTier(61, 'mid', NPC_LOD), 'mid');
  assert.equal(visualTier(62, 'mid', NPC_LOD), 'mid');
  assert.equal(visualTier(58, 'far', NPC_LOD), 'far');
  assert.equal(visualTier(52.7, 'far', NPC_LOD), 'mid');
});

test('LOD bâtiments : détail sous 90 m, enveloppe sous 300 m, skyline au-delà', () => {
  assert.equal(visualTier(89.9, undefined, BUILDING_LOD), 'full');
  assert.equal(visualTier(90, undefined, BUILDING_LOD), 'mid');
  assert.equal(visualTier(299, undefined, BUILDING_LOD), 'mid');
  assert.equal(visualTier(300, undefined, BUILDING_LOD), 'far');
  assert.equal(visualTier(521, undefined, BUILDING_LOD), 'cull');
});

test('LOD chunks : construction et affichage suivent les mêmes bandes avec hystérésis', () => {
  assert.equal(chunkTier(0, undefined, 90, 300), 'detail');
  assert.equal(chunkTier(89.9, undefined, 90, 300), 'detail');
  assert.equal(chunkTier(90, undefined, 90, 300), 'shell');
  assert.equal(chunkTier(299, undefined, 90, 300), 'shell');
  assert.equal(chunkTier(300, undefined, 90, 300), 'far');
  assert.equal(chunkTier(421, undefined, 90, 300), 'cull');
  // On ne repasse pas en détail à 89,5 m si on était déjà en enveloppe.
  assert.equal(chunkTier(89.5, 'shell', 90, 300), 'shell');
  assert.equal(chunkTier(80, 'shell', 90, 300), 'detail');
  assert.equal(chunkTier(301, 'shell', 90, 300), 'shell');
});
