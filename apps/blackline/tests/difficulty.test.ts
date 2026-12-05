import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BLACKWORLD_DIFFICULTIES,
  difficultyProfile,
  normalizeBlackWorldDifficulty,
  scaleEnemyCount,
  scaleReward,
  scaleShopPrice,
  scaleTimeLimit,
  scaleVehicleHealth,
} from '../src/blackworld/difficulty.ts';
import { normalizeCollection, purchase, SHOP_ITEMS, wallet } from '../lib/game/shop-catalog.js';
import { ShootoutDirector } from '../src/blackworld/shootout-director.ts';
import { normalizeBlackWorldSave } from '../src/storage.ts';

test('une difficulté inconnue ou absente retombe sur Normal', () => {
  for (const v of [undefined, null, '', 'regular', 'HARD', 3, {}]) assert.equal(normalizeBlackWorldDifficulty(v), 'normal');
  for (const d of BLACKWORLD_DIFFICULTIES) assert.equal(normalizeBlackWorldDifficulty(d), d);
});

test('Normal ne change aucune valeur de base', () => {
  assert.equal(scaleReward(85, 'normal'), 85);
  assert.equal(scaleShopPrice(1200, 'normal'), 1200);
  assert.equal(scaleTimeLimit(210, 'normal'), 210);
  assert.equal(scaleEnemyCount(4, 'normal'), 4);
  assert.equal(scaleVehicleHealth(100, 'normal'), 100);
});

test('Difficile multiplie les récompenses par 1,5 et durcit le reste', () => {
  assert.equal(scaleReward(100, 'hard'), 150);
  assert.ok(scaleShopPrice(1000, 'hard') > 1000);
  assert.ok(scaleTimeLimit(210, 'hard') < 210);
  assert.ok(scaleEnemyCount(4, 'hard') > 4);
  assert.ok(scaleVehicleHealth(100, 'hard') < 100);
  assert.ok(difficultyProfile('hard').reactionMult < 1 && difficultyProfile('hard').enemySpreadMult < 1);
});

test('Facile allège la pression sans jamais produire de valeurs absurdes', () => {
  assert.ok(scaleShopPrice(1000, 'easy') < 1000);
  assert.ok(scaleTimeLimit(210, 'easy') > 210);
  assert.equal(scaleEnemyCount(1, 'easy'), 1);
  assert.equal(scaleShopPrice(0, 'easy'), 0);
  assert.equal(scaleReward(-10, 'hard'), 0);
  assert.ok(difficultyProfile('easy').maxCombatants < difficultyProfile('hard').maxCombatants);
});

test('la difficulté est conservée dans la sauvegarde BlackWorld et nettoyée si invalide', () => {
  assert.equal(normalizeBlackWorldSave({ difficulty: 'hard' }).difficulty, 'hard');
  assert.equal(normalizeBlackWorldSave({ difficulty: 'cheat' }).difficulty, 'normal');
  assert.equal(normalizeBlackWorldSave(undefined).difficulty, 'normal');
});

test('Normal garde les valeurs exactes et Difficile majore toujours au pas', () => {
  assert.equal(scaleReward(45, 'normal', 10), 45);
  assert.equal(scaleReward(15, 'hard'), 25);
  assert.equal(scaleReward(3, 'hard'), 5);
});

test("le directeur de fusillades applique durée, cibles et primes de la difficulté", () => {
  const evs = BLACKWORLD_DIFFICULTIES.map((d) => {
    const director = new ShootoutDirector();
    director.difficulty = d;
    return director.triggerEvent({ x: 0, y: 0, z: 0 }, 'owl', 'ambush');
  });
  const [easy, normal, hard] = evs;
  assert.ok(easy.duration > normal.duration && normal.duration > hard.duration);
  assert.ok(easy.targetCount <= normal.targetCount && normal.targetCount < hard.targetCount);
  assert.ok(hard.rewardBw > normal.rewardBw && hard.rewardXp > normal.rewardXp);
  assert.equal(easy.rewardBw, normal.rewardBw);
  for (const ev of evs) assert.equal(ev.remaining, ev.duration);
});

test('la boutique facture le prix ajusté et le mémorise sans pouvoir être truquée', () => {
  const item = SHOP_ITEMS.find((s) => s.id === 'weapon-shotgun')!;
  const profile = { xp: 4000, collection: { purchases: [], shot: 'standard', kill: 'none' } as never };
  const before = wallet(profile);
  const easyPrice = scaleShopPrice(item.price, 'easy');
  assert.equal(purchase(profile, item.id, easyPrice).ok, true);
  assert.equal(wallet(profile), before - easyPrice);
  // Changer de difficulté ensuite ne modifie pas le solde déjà dépensé.
  const reloaded = { xp: 4000, collection: normalizeCollection(JSON.parse(JSON.stringify(profile.collection)), 4000) };
  assert.equal(wallet(reloaded), before - easyPrice);
  // Prix truqué dans la sauvegarde : borné au tarif Facile.
  const forged = normalizeCollection({ purchases: [item.id], paid: { [item.id]: 0 } }, 4000);
  assert.equal(forged.paid?.[item.id], easyPrice);
  // Ancien achat sans prix mémorisé : prix de base, forme inchangée.
  assert.deepEqual(normalizeCollection({ purchases: [item.id] }, 4000), { purchases: [item.id], shot: 'standard', kill: 'none' });
});
