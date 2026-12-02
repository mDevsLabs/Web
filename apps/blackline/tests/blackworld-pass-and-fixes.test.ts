import assert from 'node:assert/strict';
import test from 'node:test';
import {
  mergeRemoteShopItems,
  SHOP_ITEMS,
  STARTING_BW,
  wallet,
  XP_PER_BW,
} from '../lib/game/shop-catalog.js';
import {
  buildLocalMonthlyPassTiers,
  claimedTiersForMonth,
  formatPassMonthLabel,
  getActiveBoosts,
  PASS_TIER_COST_BW,
  PASS_TOTAL_TIERS,
  unlockPassTierLocal,
} from '../src/blackworld/blackworld-pass.ts';
import { getBlackowlCity } from '../src/blackworld/city-generator.ts';
import {
  ALL_CITIZEN_IDENTITIES,
  NEW_FEATURED_NPCS_V2,
  SECURITY_AND_DEFENDER_IDENTITIES,
} from '../src/blackworld/npc-identities.ts';
import { HOUSE_INTERACTION_POINTS } from '../src/blackworld/player-house-interactions.ts';
import { PLAYER_HOUSE_LOT } from '../src/blackworld/player-house-layout.ts';
import { PERSONAL_VEHICLES } from '../src/blackworld/vehicle-catalog.ts';
import { unstickActorFromProps } from '../src/character-physics.ts';
import { circleBlocked } from '../src/math.ts';
import { normalizeSettings } from '../src/settings-normalize.ts';
import type { Box, Profile } from '../src/types.ts';

test('BlackWorld Pass : 50 paliers/mois, 150 BW/étape, Mois+Année sans numéro de saison, séquentiel et réinitialisé chaque mois', () => {
  const tiers = buildLocalMonthlyPassTiers('2026-11');
  assert.equal(tiers.length, PASS_TOTAL_TIERS);
  assert.equal(PASS_TOTAL_TIERS, 50);
  assert.equal(PASS_TIER_COST_BW, 150);
  for (const t of tiers) {
    assert.equal(t.costBw, 150);
    assert.ok(t.rewardName.length > 0);
    assert.ok(t.boostLabel.length > 0);
  }
  const label = formatPassMonthLabel('2026-11');
  assert.equal(label, 'Novembre 2026');
  assert.equal(/saison/i.test(label), false);

  const profile: Profile = {
    xp: 400,
    kills: 0,
    deaths: 0,
    wins: 0,
    matches: 0,
    bestWave: 0,
    bestStreak: 0,
    weapon: 'ar',
  };
  const startWallet = wallet(profile);
  assert.equal(startWallet, STARTING_BW + Math.floor(400 / XP_PER_BW));

  // Déblocage séquentiel strict : impossible de sauter directement au palier 2
  const skip = unlockPassTierLocal(profile, 2, new Date('2026-11-15T10:00:00Z'));
  assert.equal(skip.ok, false);

  // Palier 1 valide : coûte 150 BW et active un boost
  const t1 = unlockPassTierLocal(profile, 1, new Date('2026-11-15T10:00:00Z'));
  assert.equal(t1.ok, true);
  assert.deepEqual(claimedTiersForMonth(profile, '2026-11'), [1]);
  assert.ok(getActiveBoosts(profile, Date.parse('2026-11-15T10:05:00Z')).length >= 1);

  // Changement de mois : réinitialisation automatique pour 2026-12
  assert.deepEqual(claimedTiersForMonth(profile, '2026-12'), []);
});

test('Économie BW & boutique : nouveaux objets réalistes intégrés et fusion distante', () => {
  assert.equal(STARTING_BW, 600);
  assert.equal(XP_PER_BW, 2);
  assert.ok(SHOP_ITEMS.length >= 50);
  assert.ok(SHOP_ITEMS.some((i) => i.id === 'vehicle-touring-v6'));
  assert.ok(SHOP_ITEMS.some((i) => i.id === 'boost-bw-25'));
  assert.ok(PERSONAL_VEHICLES.some((v) => v.id === 'scooter_300'));
  assert.ok(PERSONAL_VEHICLES.some((v) => v.id === 'gt8_coupe'));

  const added = mergeRemoteShopItems([
    {
      id: 'boost-test-admin',
      kind: 'boost',
      target: 'bw_mult_25',
      name: 'BOOST TEST ADMIN',
      subtitle: 'Admin',
      price: 120,
      rarity: 'BOOST',
      color: '#52e6c8',
      description: 'Test ajout admin',
    },
  ]);
  assert.equal(added, 1);
  const idx = SHOP_ITEMS.findIndex((i) => i.id === 'boost-test-admin');
  if (idx >= 0) SHOP_ITEMS.splice(idx, 1);
});

test('15 nouveaux PNJ complets : identités uniques sans doublons dans les pools', () => {
  assert.equal(NEW_FEATURED_NPCS_V2.length, 15);
  const all = [...ALL_CITIZEN_IDENTITIES, ...SECURITY_AND_DEFENDER_IDENTITIES];
  const ids = new Set(all.map((n) => n.id));
  assert.equal(ids.size, all.length, 'Chaque PNJ doit posséder un identifiant unique');
  for (const npc of NEW_FEATURED_NPCS_V2) {
    assert.ok(npc.firstName && npc.lastName && npc.profession && npc.bio);
  }
});

test('Collision bancs pivotés & déblocage PNJ hors décor (unstickActorFromProps)', () => {
  const city = getBlackowlCity();
  const rotatedBenches = city.map.props.filter(
    (p) => p.kind === 'bench' && p.rotY !== undefined && Math.abs(Math.sin(p.rotY)) > 0.5
  );
  assert.ok(rotatedBenches.length > 0, 'Des bancs pivotés à ±90° doivent exister autour des ronds-points');
  for (const bench of rotatedBenches) {
    assert.equal(bench.obb, true, 'Les bancs pivotés doivent utiliser obb: true');
  }

  const boxes: Box[] = [{ x: 10, z: 10, w: 2.2, d: 0.8, h: 0.85 }];
  const stuckPos = { x: 10, y: 0, z: 10 };
  assert.equal(circleBlocked(stuckPos, 0.38, boxes, 0, 1.63), true);
  const freed = unstickActorFromProps(stuckPos, 0.38, boxes, 200, 200, 1.63);
  assert.equal(circleBlocked(freed, 0.38, boxes, 0, 1.63), false);
});

test('Villa du joueur : nouvelles interactions et réglages téléphone mode clair + chemin permanent', () => {
  const kinds = new Set(HOUSE_INTERACTION_POINTS.map((p) => p.kind));
  assert.equal(kinds.has('home_safe'), true);
  assert.equal(kinds.has('garage_workbench'), true);
  assert.equal(kinds.has('living_stereo'), true);
  assert.equal(kinds.has('security_panel'), true);
  assert.ok(PLAYER_HOUSE_LOT.drivewayDelivery);

  const sLight = normalizeSettings({ phoneTheme: 'light', showHomeRoute: false });
  assert.equal(sLight.phoneTheme, 'light');
  assert.equal(sLight.showHomeRoute, false);
  const sDef = normalizeSettings({});
  assert.equal(sDef.phoneTheme, 'dark');
  assert.equal(sDef.showHomeRoute, true);
});
