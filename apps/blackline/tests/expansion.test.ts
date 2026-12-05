import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { obscuredBySmoke, createActor } from '../src/ai.ts';
import { inspectPose, meleeSlashPose, reloadPose } from '../src/combat-motion.ts';
import { shotSpread } from '../src/aim.ts';
import { blacklineLogo, blackworldLogo } from '../src/ui/brand-logos.ts';
import { buildingInteraction } from '../src/blackworld/buildings-data.ts';
import { normalizeLoadout } from '../lib/game/career.js';
import { ownsWeapon, SHOP_ITEMS } from '../lib/game/shop-catalog.js';
import { WEAPON_IDS } from '../lib/game/weapon-progress.js';
import { WEAPONS } from '../src/types.ts';
import { weaponGraphic } from '../src/ui/weapon-graphic.ts';
import { homeMarkup } from '../src/ui/pages/home.ts';
import { classicMarkup } from '../src/ui/pages/classic.ts';
import { shopMarkup } from '../src/ui/pages/shop.ts';
import { guideMarkup } from '../src/ui/pages/guide.ts';
import { DISTRICT_IDS, PERIMETER_BIOME_IDS, URBAN_DISTRICT_IDS } from '../src/blackworld/districts.ts';
import { hudMarkup } from '../src/ui/hud-markup.ts';
import { Game } from '../src/game.ts';
import { normalizeProfile } from '../src/storage.ts';
import { DEFAULT_SETTINGS } from '../src/types.ts';

test('les nouvelles armes et gadgets étendent le catalogue sans casser l’alignement', () => {
  for (const id of ['burst', 'pdw', 'revolver', 'launcher', 'knife']) {
    assert.ok(WEAPONS.some((w) => w.id === id), `Arme manquante : ${id}`);
    assert.ok(WEAPON_IDS.includes(id), `WEAPON_IDS manquant : ${id}`);
    assert.ok(weaponGraphic(id).includes('<svg'), `SVG manquant : ${id}`);
  }
  assert.equal(ownsWeapon({ purchases: [] }, 'knife'), true);
  assert.ok(SHOP_ITEMS.some((i) => i.id === 'weapon-launcher'));
  const loadout = normalizeLoadout(['ar', 'smoke', 'flash', 'armor', 'knife'], { purchases: [] });
  assert.deepEqual(loadout, ['ar', 'smoke', 'flash', 'armor', 'knife']);
});

test('les logos SVG, poses tactiques, fumigènes et interactions étendues fonctionnent', () => {
  assert.ok(blackworldLogo('mark').includes('brand-svg--bw'));
  assert.ok(blacklineLogo('mark').includes('brand-svg--bl'));
  assert.equal(reloadPose(0.85, true).boltZ, 0);
  assert.ok(inspectPose(0.5).yaw > 0.3);
  assert.ok(Math.abs(meleeSlashPose(0.35).yaw) > 0.1);
  assert.ok(shotSpread(0.01, 1, 0, true, true, true, true, 0) < shotSpread(0.01, 1, 0, true, true, false, false, 0.8));

  const smoke = [{ x: 0, y: 1, z: 0, radius: 4, bornAt: 0 }];
  assert.equal(obscuredBySmoke({ x: -10, y: 1.5, z: 0 }, { x: 10, y: 1.5, z: 0 }, smoke, 2), true);
  assert.equal(obscuredBySmoke({ x: -10, y: 1.5, z: 12 }, { x: 10, y: 1.5, z: 12 }, smoke, 2), false);

  const a = createActor(1, 'T', 0, WEAPONS[0]);
  assert.equal(a.armor, 0);

  const office = buildingInteraction({
    id: 'off-1', name: 'BUREAUX TEST', archetype: 'office', district: 'owl',
    x: 0, z: 0, w: 16, d: 16, floors: 2, enterable: true,
    palette: { facade: 0xffffff, trim: 0x222222, accent: 0xd4b464, roof: 0x333333 },
    facadeStyle: 'glass',
  });
  assert.equal(office?.kind, 'bounty_terminal');

  const cryo = buildingInteraction({
    id: 'cryo-1', name: 'STATION CRYO', archetype: 'cryo_lab', district: 'givremur',
    x: 20, z: 0, w: 16, d: 16, floors: 2, enterable: true,
    palette: { facade: 0xffffff, trim: 0x222222, accent: 0x8be2ff, roof: 0x333333 },
    facadeStyle: 'ice',
  });
  assert.equal(cryo?.kind, 'supply_cache');
});

test('les textes de dimensions et mentions de synchronisation ont bien été retirés de l’UI', () => {
  const profile = normalizeProfile({});
  const fakeUi = { profile, config: { mode: 'blackworld' as const, map: 'blackowl' as const, difficulty: 'regular' as const, bots: 7, weapon: 'ar', duration: 0 }, mobile: false, settings: DEFAULT_SETTINGS } as any;
  const pages = homeMarkup(fakeUi) + classicMarkup(fakeUi) + shopMarkup(profile);
  assert.equal(/1\s*000\s*×\s*1\s*000/.test(pages), false);
  assert.equal(/synchronis/i.test(pages), false);
  assert.equal(/8K \/ 140 FPS|100 % PNJ|EUROPE\/PARIS|QUIZZLY/i.test(pages), false);

  const host = readFileSync(new URL('../../../components/blackline/blackline-host.tsx', import.meta.url), 'utf8');
  assert.equal(host.includes('Synchronisé avec Vibe, Quizzly'), false);
});

test('l’accueil BlackWorld est épuré et les 6 quartiers vivent dans le guide divisé en deux parties', () => {
  const profile = normalizeProfile({});
  const fakeUi = { profile, config: { mode: 'blackworld' as const, map: 'blackowl' as const, difficulty: 'regular' as const, bots: 7, weapon: 'ar', duration: 0 }, mobile: false, settings: DEFAULT_SETTINGS } as any;
  const home = homeMarkup(fakeUi);
  assert.equal(home.includes('BLACKWORLD 2.1'), false);
  assert.equal(home.includes('MÉTROPOLE BLACKOWL'), false);
  assert.equal(home.includes('ARCHÉTYPES'), false);
  assert.equal(home.includes('bw-districts-grid'), false);

  const bwGuide = guideMarkup(profile, DEFAULT_SETTINGS, false, 'blackworld', 0);
  assert.ok(bwGuide.includes('data-guide-tab="blackworld"'));
  assert.ok(bwGuide.includes('data-guide-tab="blackline"'));
  assert.ok(bwGuide.includes(`LES ${DISTRICT_IDS.length} SECTEURS &amp; BIOMES DE BLACKOWL`));
  assert.equal((bwGuide.match(/class="bw-district-card/g) ?? []).length, DISTRICT_IDS.length);
  assert.equal(DISTRICT_IDS.length, URBAN_DISTRICT_IDS.length + PERIMETER_BIOME_IDS.length);

  const blGuide = guideMarkup(profile, DEFAULT_SETTINGS, false, 'blackline', 0);
  assert.ok(blGuide.includes('GUIDE BLACKLINE'));
  assert.equal(blGuide.includes('bw-districts-grid'), false);
});

test('le HUD BlackWorld affiche uniquement le score personnel en haut à droite sans boîte alpha vide', () => {
  const bwHud = hudMarkup(DEFAULT_SETTINGS, false, '', true);
  assert.ok(bwHud.includes('class="hud bw-active"'));
  assert.ok(bwHud.includes('id="bw-personal-score"'));
  assert.ok(bwHud.includes('id="bw-score-points"'));
  assert.ok(bwHud.includes('id="bw-score-kills"'));
  assert.equal(bwHud.includes('hud-alpha'), false);

  const classicHud = hudMarkup(DEFAULT_SETTINGS, false, '', false);
  assert.ok(classicHud.includes('class="hud classic-active"'));
});

test('les actions tactiques du moteur (mode tir, inspection, plaque d’armure, ordres) fonctionnent', () => {
  const events: Array<{ type: string; data: unknown }> = [];
  const player = createActor(0, 'TEST', 0, WEAPONS[0], true);
  const game = Object.assign(Object.create(Game.prototype), {
    state: 'playing',
    config: { mode: 'tdm' },
    player,
    fireModes: new Map(),
    burstQueue: 0,
    inspectTime: 0,
    armorCount: 1,
    aimDown: false,
    playerOrder: 'assault',
    audio: { ui() {}, armorPlate() {} },
    hooks: { event(type: string, data: unknown) { events.push({ type, data }); } },
  }) as Game;

  game.cycleFireMode();
  assert.ok(game.fireModes.has(player.weapon.id));
  game.inspectWeapon();
  assert.ok(game.inspectTime > 0);
  game.useArmor();
  assert.equal(player.armor, 50);
  assert.equal(game.armorCount, 0);
  game.useArmor();
  assert.equal(player.armor, 50);
  game.setSquadOrder('hold');
  assert.equal(game.playerOrder, 'hold');
  assert.ok(events.length >= 3);
});
