import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import {
  mergeRemoteShopItems,
  normalizeCollection,
  purchase,
  SHOP_ITEMS,
  wallet,
} from '../lib/game/shop-catalog.js';
import { normalizeCareer } from '../lib/game/career.js';
import { applyPassStateFromServer } from '../src/blackworld/blackworld-pass.ts';
import {
  BACKUP_ROTATION_MIN_AGE_MS,
  readVault,
  writeVault,
} from '../src/save-vault.ts';
import { normalizeSettings } from '../src/settings-normalize.ts';
import { awardWeaponXP } from '../src/progression.ts';
import { allowedSkin, isSkinUnlocked } from '../src/skin-catalog.ts';
import {
  normalizeBlackWorldSave,
  normalizeProfile,
  normalizeQuestBook,
  recordMatch,
} from '../src/storage.ts';
import { evaluateAchievements } from '../src/quests/achievements.ts';
import { DEFAULT_PROFILE, type Profile } from '../src/types.ts';

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v); },
    removeItem: (k: string) => { map.delete(k); },
    raw: map,
  };
}

test('BL-01 : un achat distant inconnu du catalogue statique est préservé à la normalisation', () => {
  const remoteId = 'remote-exclusive-test-item';
  const savedCollection = { purchases: [remoteId], paid: { [remoteId]: 250 }, shot: 'standard', kill: 'none' };
  const normalized = normalizeCollection(savedCollection, 1000);
  assert.ok(normalized.purchases.includes(remoteId));
  assert.equal(normalized.paid?.[remoteId], 250);

  mergeRemoteShopItems([{
    id: remoteId,
    kind: 'skin',
    target: 'carbon',
    name: 'Skin Distant Test',
    price: 300,
  }]);
  const afterMerge = normalizeCollection(normalized, 1000);
  assert.ok(afterMerge.purchases.includes(remoteId));
  // Nettoyage du catalogue global.
  const idx = SHOP_ITEMS.findIndex((s) => s.id === remoteId);
  if (idx >= 0) SHOP_ITEMS.splice(idx, 1);
});

test('BL-02 : applyPassStateFromServer réconcilie balanceBw et les récompenses', () => {
  const profile: Profile = structuredClone(DEFAULT_PROFILE);
  profile.xp = 0;
  profile.blackworld = normalizeBlackWorldSave({ passMonth: '2026-12', passClaimedTiers: [] });
  applyPassStateFromServer(profile, {
    monthKey: '2026-12',
    claimedTiers: [1],
    balanceBw: 450,
    tiers: [{
      monthKey: '2026-12',
      tier: 1,
      costBw: 150,
      rewardKind: 'xp',
      rewardTarget: '200',
      rewardName: '+200 XP',
      rewardDescription: 'Test',
      boostKind: 'xp_mult',
      boostLabel: 'Boost XP',
      boostValue: 10,
      boostDurationMin: 30,
      color: '#52e6c8',
    }],
  });
  assert.deepEqual(profile.blackworld.passClaimedTiers, [1]);
  assert.equal(wallet(profile), 450);
  assert.equal(profile.xp, 200);
});

test('BL-03 : vault résiste aux écritures rapprochées, schémas futurs et payloads vides', () => {
  const st = memoryStorage();
  const base = Date.now();
  assert.equal(writeVault(st, 'p', { xp: 100 }, base), true);
  assert.equal(writeVault(st, 'p', { xp: 200 }, base + 10_000), true);
  const b1 = st.getItem('p:backup1');
  assert.ok(b1);
  // Écriture rapprochée : backup2 ne doit pas perdre l'ancienne génération avant l'âge minimal.
  assert.equal(writeVault(st, 'p', { xp: 300 }, base + 20_000), true);
  const b2 = st.getItem('p:backup2');
  assert.equal(writeVault(st, 'p', { xp: 400 }, base + 30_000), true);
  assert.equal(st.getItem('p:backup2'), b2);
  // Après dépassement de l'âge minimal, backup2 peut tourner.
  assert.equal(writeVault(st, 'p', { xp: 500 }, base + BACKUP_ROTATION_MIN_AGE_MS + 60_000), true);
  assert.notEqual(st.getItem('p:backup2'), null);
  // Payload vide refusé.
  assert.equal(writeVault(st, 'p', {}, base + BACKUP_ROTATION_MIN_AGE_MS + 70_000), false);
  // Schéma futur ignoré par readVault.
  st.setItem('p', JSON.stringify({ schemaVersion: 2, payload: JSON.stringify({ xp: 0 }) }));
  const recovered = readVault(st, 'p') as { xp?: number } | null;
  assert.ok(recovered && typeof recovered.xp === 'number' && recovered.xp > 0);
});

test('BL-05 : un article acheté reste acquis même après hausse de prix', () => {
  const item = SHOP_ITEMS.find((s) => s.id === 'shot-ion')!;
  const origPrice = item.price;
  try {
    const profile: Profile = { ...structuredClone(DEFAULT_PROFILE), xp: 0 };
    assert.equal(purchase(profile, item.id).ok, true);
    assert.equal(profile.collection?.paid?.[item.id], origPrice);
    item.price = origPrice + 5000;
    const reloaded = normalizeCollection(profile.collection, profile.xp);
    assert.ok(reloaded.purchases.includes(item.id));
  } finally {
    item.price = origPrice;
  }
});

test('BL-10 : normalizeQuestBook élague les anciennes périodes et normalizeAchievements filtre le catalogue', () => {
  const now = new Date('2026-12-19T10:00:00Z');
  const book = normalizeQuestBook({
    entries: {
      'daily:2026-12-19:bw-qd-001': { progress: 1, claimed: false },
      'daily:2020-01-01:bw-qd-001': { progress: 5, claimed: true },
      'weekly:2020-W01:bw-qh-001': { progress: 5, claimed: true },
    },
    activeDays: {
      '2020-W01': ['2020-01-01'],
      '2026-W51': ['2026-12-19'],
    },
  }, now);
  assert.equal('daily:2026-12-19:bw-qd-001' in book.entries, true);
  assert.equal('daily:2020-01-01:bw-qd-001' in book.entries, false);
  assert.equal('weekly:2020-W01:bw-qh-001' in book.entries, false);
  assert.equal('2020-W01' in book.activeDays, false);
  const p = normalizeProfile({ achievements: { fake_id_999: { unlockedAt: 123, claimed: true } } });
  assert.equal('fake_id_999' in (p.achievements ?? {}), false);
});

test('BL-12 & BL-15 & BL-16 : avatar, dates calendrier, npcMemory, skins, entrées non finies', () => {
  // avatarUrl protocol-relative rejeté et longueur bornée
  assert.equal(normalizeSettings({ avatarUrl: '//evil.example/a.png' }).avatarUrl, undefined);
  assert.equal(normalizeSettings({ avatarUrl: 'https://example.com/' + 'a'.repeat(2100) }).avatarUrl, undefined);
  // Date calendrier invalide rejetée
  assert.equal(normalizeCareer({ rewards: { daily: '9999-99-99' } }).rewards.daily, '');
  // npcMemory filtré avant slice(0, 64)
  const mem: Record<string, number> = {};
  for (let i = 0; i < 64; i++) mem[`bad-${i}`] = 0;
  mem['good-entry'] = 3;
  assert.equal(normalizeBlackWorldSave({ npcMemory: mem }).npcMemory['good-entry'], 3);
  // Réputation défaut districts récents = 10
  assert.equal(normalizeBlackWorldSave({}).reputation.foret_est, 10);
  // Succès importé claimed:false crédité
  const p: Profile = {
    ...structuredClone(DEFAULT_PROFILE),
    matches: 3,
    blackworld: normalizeBlackWorldSave({ discoveredDistricts: ['owl', 'sylva'] }),
    achievements: { bw_classic_vet: { unlockedAt: 1000, claimed: false } },
  };
  const unlocked = evaluateAchievements(p, 2000);
  assert.ok(unlocked.some((a) => a.id === 'bw_classic_vet'));
  assert.equal(p.achievements?.bw_classic_vet.claimed, true);
  // BL-15 : cohérence allowedSkin / isSkinUnlocked sans collection
  assert.equal(isSkinUnlocked('carbon', 20), false);
  assert.equal(allowedSkin('carbon', 20), 'factory');
  // BL-16 : deltas non finis ignorés + bestStreak intégré
  const book = { ar: { xp: 500, kills: 10, headshots: 2, equipped: [] as [], progressVersion: 2 as const, power: 0 } };
  awardWeaponXP(book, 'ar', Number.NaN);
  assert.equal(book.ar.xp, 500);
  const mp: Profile = { ...structuredClone(DEFAULT_PROFILE), xp: 100, bestStreak: 2 };
  recordMatch(mp, { mode: 'tdm', map: 'harbor', victory: true, kills: 5, deaths: 1, score: 10, teamScore: [10, 5], xp: Number.NaN, wave: 1, bestStreak: 7 } as any);
  assert.equal(mp.xp, 100);
  assert.equal(mp.bestStreak, 7);
});

test('BL-14 : intégrité des catalogues JSON de quêtes (ids uniques, mesures connues, objectifs > 0)', () => {
  const daily = JSON.parse(readFileSync(new URL('../src/quests/quotidiennes.json', import.meta.url), 'utf8'));
  const weekly = JSON.parse(readFileSync(new URL('../src/quests/hebdomadaires.json', import.meta.url), 'utf8'));
  assert.equal(daily.length, 200);
  assert.equal(weekly.length, 200);
  const ids = new Set<string>();
  for (const q of [...daily, ...weekly]) {
    assert.ok(typeof q.id === 'string' && q.id.length > 0);
    assert.equal(ids.has(q.id), false, `ID dupliqué : ${q.id}`);
    ids.add(q.id);
    assert.ok(typeof q.mesure === 'string' && q.mesure.length > 0);
    assert.ok(typeof q.objectif === 'number' && Number.isFinite(q.objectif) && q.objectif > 0);
  }
});
