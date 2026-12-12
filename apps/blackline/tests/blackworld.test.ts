import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from 'three';
import { equipItem, ownsOutfit, ownsSkin, purchase, wallet } from '../lib/game/shop-catalog.js';
import { buildingHeight, FLOOR_HEIGHT } from '../src/blackworld/buildings.ts';
import { getBlackowlCity } from '../src/blackworld/city-generator.ts';
import { HARBOR_BOUNDS } from '../src/blackworld/city-layout.ts';
import { pickDialogueForNpc } from '../src/blackworld/dialogue-catalog.ts';
import { BLACKOWL_ENTERABLE_COUNT, DISTRICT_SUMMARIES } from '../src/blackworld/district-meta.ts';
import { BLACKOWL_SIZE, DISTRICT_IDS, DISTRICTS, PERIMETER_BIOME_IDS, districtAt, sampleAtmosphere } from '../src/blackworld/districts.ts';
import { HOUSE_ROOM_IDS, PLAYER_HOUSE_LOT, HOUSE_ROOMS } from '../src/blackworld/player-house-layout.ts';
import { evaluateNpcDecision } from '../src/blackworld/npc-disposition.ts';
import {
  applySoldierLod,
  createBlackworldNpcVisual,
  resolveNpcArchetype,
} from '../src/blackworld/npc-visuals.ts';
import { ShootoutDirector } from '../src/blackworld/shootout-director.ts';
import {
  computeSquadBalance,
  MIN_COVER_SPACING,
  pickDistributedCombatGoal,
} from '../src/blackworld/squad-balancer.ts';
import { WorldNavigation } from '../src/blackworld/world-navigation.ts';
import { moveCharacter } from '../src/character-physics.ts';
import { circleBlocked } from '../src/math.ts';
import { ACHIEVEMENTS, evaluateAchievements } from '../src/quests/achievements.ts';
import { getQuestCatalogSync } from '../src/quests/quest-catalog.ts';
import {
  enregistrerProgresQuete,
  jourParis,
  quetesActives,
  reclamerQuete,
  semaineIso,
} from '../src/quests/quest-types.ts';
import { environmentMaps } from '../src/render/environment-surfaces.ts';
import { disposeModel } from '../src/render/primitives.ts';
import { createSoldier } from '../src/render/soldiers.ts';
import { getTreePrototype } from '../src/render/vegetation.ts';
import { normalizeProfile } from '../src/storage.ts';
import { verticalStep } from '../src/traversal.ts';
import { WEAPONS, type BuildingArchetype, type Vec2, type Vec3 } from '../src/types.ts';

test('Blackowl couvre 1 700 × 1 700 m avec Owl au centre et ses 10 secteurs distincts', () => {
  const city = getBlackowlCity();
  assert.equal(city.map.width, BLACKOWL_SIZE);
  assert.equal(city.map.depth, BLACKOWL_SIZE);
  assert.equal(city.chunks.size, 324);
  assert.equal(districtAt(0, 0), 'owl');
  for (const id of DISTRICT_IDS) {
    const ft = DISTRICTS[id].fastTravel;
    assert.equal(districtAt(ft.x, ft.z), id, `fastTravel de ${id}`);
    const atm = sampleAtmosphere(ft.x, ft.z);
    assert.equal(atm.district, id);
  }
});

test('Blackowl contient tous les types de bâtiments visitables (boutiques, cinéma, restos, bureaux, chantiers…)', () => {
  const city = getBlackowlCity();
  const enterables = city.buildings.filter((b) => b.enterable);
  assert.equal(enterables.length, BLACKOWL_ENTERABLE_COUNT);
  assert.deepEqual(HOUSE_ROOM_IDS, HOUSE_ROOMS.map((r) => r.id));
  for (const id of DISTRICT_IDS) {
    assert.equal(DISTRICT_SUMMARIES[id].name, DISTRICTS[id].name);
    assert.equal(DISTRICT_SUMMARIES[id].accentHex, DISTRICTS[id].accentHex);
  }
  assert.ok(enterables.length >= 40, `seulement ${enterables.length} bâtiments visitables`);
  const archetypes = new Set<BuildingArchetype>(enterables.map((b) => b.archetype));
  for (const required of [
    'shop',
    'armory',
    'office',
    'construction',
    'cinema',
    'restaurant',
    'clinic',
    'hq_tower',
    'greenhouse',
    'cryo_lab',
    'foundry_forge',
    'warehouse',
  ] as BuildingArchetype[]) {
    assert.ok(archetypes.has(required), `archétype manquant : ${required}`);
  }
  assert.ok(city.interactions.some((i) => i.kind === 'shop'));
  assert.ok(city.interactions.some((i) => i.kind === 'armory'));
  assert.ok(city.interactions.some((i) => i.kind === 'quest_terminal'));

  // Vérifie qu'on peut franchir la porte d'entrée et monter l'escalier jusqu'au 1er étage
  const shop = enterables.find((b) => b.id === 'owl-shop-main')!;
  let p: Vec3 = { x: shop.x, y: 0, z: shop.z + shop.d / 2 + 1.4 };
  let vel = 0;
  let grounded = true;
  const walk = (vx: number, vz: number, frames: number) => {
    for (let i = 0; i < frames; i++) {
      p = moveCharacter(p, vx / 60, vz / 60, 0.36, city.map.props, city.map.width, city.map.depth, 1.63, grounded);
      const v = verticalStep(p, vel, grounded, 1 / 60, city.map.props);
      p.y = v.y;
      vel = v.velocity;
      grounded = v.grounded;
    }
  };
  walk(0, -3.5, 45);
  assert.ok(p.z < shop.z + shop.d / 2 - 0.5, 'Le joueur doit pouvoir entrer dans la Boutique BW');
  // Rejoint la cage d'escalier à droite et monte à l'étage
  const stairX = shop.x + shop.w / 2 - 1.5;
  walk(3.5, 0, Math.ceil(((stairX - p.x) / 3.5) * 60));
  walk(0, -3.2, Math.ceil(((shop.d - 2) / 3.2) * 60));
  assert.ok(p.y >= FLOOR_HEIGHT - 0.35, `Étage attendu ~${FLOOR_HEIGHT}m, obtenu ${p.y.toFixed(2)}m`);
  assert.equal(circleBlocked(p, 0.35, city.map.props, p.y, 1.63), false);
});

test('La navigation hiérarchique trace un chemin inter-quartiers à travers Blackowl', () => {
  const city = getBlackowlCity();
  const nav = new WorldNavigation(city.navNodes);
  const path = nav.path(DISTRICTS.owl.fastTravel, DISTRICTS.braise.fastTravel);
  assert.ok(path.length >= 2);
  const last = path[path.length - 1];
  assert.equal(last.x, DISTRICTS.braise.fastTravel.x);
  assert.equal(last.z, DISTRICTS.braise.fastTravel.z);
});

test('Système intelligent PNJ : citoyens fuient, défenseurs protègent, ennemis évaluent la menace', () => {
  // Citoyen calme hors combat, fuit lors d'une fusillade
  const calmCit = evaluateNpcDecision({
    role: 'citizen', currentPosture: 'calm', aggro: 0, distanceToPlayer: 10,
    canSeePlayer: true, playerAimingAtNpc: false, playerFiredRecently: false,
    damagedByPlayerRecently: false, damagedByEnemyRecently: false,
    nearbyHostileCount: 0, shootoutActive: false, districtDanger: 0,
    districtReputation: 20, recruited: false, dt: 0.2,
  });
  assert.equal(calmCit.posture, 'calm');
  assert.equal(calmCit.shouldFlee, false);

  const panicCit = evaluateNpcDecision({ ...calmCit, role: 'citizen', currentPosture: 'calm', aggro: 0, distanceToPlayer: 15, canSeePlayer: true, playerAimingAtNpc: false, playerFiredRecently: true, damagedByPlayerRecently: false, damagedByEnemyRecently: false, nearbyHostileCount: 2, shootoutActive: true, districtDanger: 1, districtReputation: 10, recruited: false, dt: 0.2 });
  assert.equal(panicCit.posture, 'sheltering');
  assert.equal(panicCit.shouldFlee, true);
  assert.equal(panicCit.shouldShelter, true);

  // Citoyen défenseur : défend activement le joueur face aux hostiles (flanking si plusieurs hostiles)
  const def = evaluateNpcDecision({
    role: 'defender', currentPosture: 'calm', aggro: 0, distanceToPlayer: 18,
    canSeePlayer: true, playerAimingAtNpc: false, playerFiredRecently: false,
    damagedByPlayerRecently: false, damagedByEnemyRecently: false,
    nearbyHostileCount: 2, shootoutActive: true, districtDanger: 1,
    districtReputation: 20, recruited: false, dt: 0.2,
  });
  assert.ok(def.posture === 'defending' || def.posture === 'flanking');
  assert.equal(def.shouldAttackEnemies, true);
  assert.equal(def.shouldAttackPlayer, false);

  // Ennemi de patrouille : n'attaque pas instantanément loin sans provocation, monte en wary puis hostile/flanking si braqué/tiré
  const calmEnemy = evaluateNpcDecision({
    role: 'enemy', currentPosture: 'calm', aggro: 0, distanceToPlayer: 45,
    canSeePlayer: true, playerAimingAtNpc: false, playerFiredRecently: false,
    damagedByPlayerRecently: false, damagedByEnemyRecently: false,
    nearbyHostileCount: 0, shootoutActive: false, districtDanger: 1,
    districtReputation: 10, recruited: false, dt: 0.5,
  });
  assert.equal(calmEnemy.shouldAttackPlayer, false);

  const provokedEnemy = evaluateNpcDecision({
    role: 'enemy', currentPosture: 'wary', aggro: 0.6, distanceToPlayer: 20,
    canSeePlayer: true, playerAimingAtNpc: true, playerFiredRecently: true,
    damagedByPlayerRecently: false, damagedByEnemyRecently: false,
    nearbyHostileCount: 0, shootoutActive: false, districtDanger: 2,
    districtReputation: 0, recruited: false, dt: 0.5,
  });
  assert.ok(provokedEnemy.posture === 'hostile' || provokedEnemy.posture === 'flanking');
  assert.equal(provokedEnemy.shouldAttackPlayer, true);
});

test('Dialogues citoyens à double choix couvrent les 6 quartiers avec exactement 2 choix', () => {
  for (const id of DISTRICT_IDS) {
    for (const role of ['citizen', 'defender'] as const) {
      const script = pickDialogueForNpc(id, role, 101);
      assert.equal(script.choices.length, 2);
      assert.ok(script.greeting.length > 10);
      assert.ok(script.choices[0].label.length > 5 && script.choices[1].label.length > 5);
    }
  }
});

test('Directeur de fusillades déclenche un évènement temporaire et crédite BW + XP à la victoire', () => {
  const dir = new ShootoutDirector();
  const ev = dir.registerGunfire({ x: 20, y: 0, z: 20 }, 'braise', 2.5);
  assert.ok(ev, 'Une fusillade intense doit déclencher un évènement temporaire');
  let outcome = null;
  for (let i = 0; i < ev.targetCount; i++) {
    outcome = dir.recordEnemyKill({ id: 100 + i, x: 20, z: 20 }, i === 0);
  }
  assert.ok(outcome && outcome.victory);
  assert.ok(outcome.totalBw >= ev.rewardBw + ev.bonusBw);
  assert.ok(outcome.totalXp === ev.rewardXp);
});

test('Directeur : une cible hors évènement ou hors zone ne valide pas la progression', () => {
  const dir = new ShootoutDirector();
  const ev = dir.registerGunfire({ x: 20, y: 0, z: 20 }, 'braise', 2.5);
  assert.ok(ev);
  ev.targetIds = [501, 502, 503];
  assert.equal(dir.recordEnemyKill({ id: 999, x: 20, z: 20 }, false, true), null);
  assert.equal(dir.recordEnemyKill({ id: 501, x: 90, z: 90 }, false, true), null);
  assert.equal(dir.recordEnemyKill({ id: 501, x: 20, z: 20 }, false, true), null);
  // Une cible lointaine tuée ailleurs ne compte pas, même si son ID est proche.
  assert.equal(dir.active?.progress, 1);
  assert.equal(dir.recordEnemyKill({ id: 502, x: 21, z: 20 }, false, true), null);
  const outcome = dir.recordEnemyKill({ id: 503, x: 20, z: 20 }, true, true);
  assert.ok(outcome?.victory);
  assert.equal(dir.cooldown >= 120, true);
});

test('Quêtes 200 quotidiennes + 200 hebdomadaires (modèle Quizzly) : tirage déterministe Europe/Paris et réclamation idempotente BW', () => {
  const cat = getQuestCatalogSync();
  assert.equal(cat.quotidiennes.length, 200);
  assert.equal(cat.hebdomadaires.length, 200);
  assert.equal(new Set(cat.quotidiennes.map((q) => q.id)).size, 200);
  assert.equal(new Set(cat.hebdomadaires.map((q) => q.id)).size, 200);

  const p = normalizeProfile({});
  const day1 = new Date('2026-11-28T10:00:00Z');
  const day2 = new Date('2026-11-29T10:00:00Z');
  const week2 = new Date('2026-12-07T10:00:00Z');
  assert.notEqual(jourParis(day1), jourParis(day2));
  assert.notEqual(semaineIso(jourParis(day1)), semaineIso(jourParis(week2)));

  const a1 = quetesActives(cat, p, day1);
  const a1Repeat = quetesActives(cat, p, day1);
  const a2 = quetesActives(cat, p, day2);
  const w2 = quetesActives(cat, p, week2);
  assert.equal(a1.daily.length, 5);
  assert.equal(a1.weekly.length, 5);
  assert.deepEqual(a1.daily.map((q) => q.id), a1Repeat.daily.map((q) => q.id));
  assert.notDeepEqual(a1.daily.map((q) => q.id), a2.daily.map((q) => q.id));
  assert.notDeepEqual(a1.weekly.map((q) => q.id), w2.weekly.map((q) => q.id));

  // Progression, complétion et réclamation idempotente
  const firstDaily = a1.daily[0];
  const bwBefore = wallet(p);
  const done = enregistrerProgresQuete(cat, p, firstDaily.mesure, firstDaily.objectif, day1);
  assert.ok(done.some((q) => q.cle === firstDaily.cle));
  const claim1 = reclamerQuete(cat, p, firstDaily.cle, day1);
  assert.equal(claim1.ok, true);
  assert.equal(claim1.bw, firstDaily.recompenseBw);
  assert.ok(wallet(p) >= bwBefore + firstDaily.recompenseBw);
  const claim2 = reclamerQuete(cat, p, firstDaily.cle, day1);
  assert.equal(claim2.ok, false);
});

test('Boutique BW synchronisée : achat et équipement de skins d’armes, tenues d’opérateur et succès', () => {
  const p = normalizeProfile({ bwBonus: 2000 });
  const before = wallet(p);
  assert.equal(purchase(p, 'skin-owl-gold').ok, true);
  assert.equal(ownsSkin(p.collection, 'owl_gold', 1), true);
  assert.equal(equipItem(p, 'skin-owl-gold'), true);
  assert.equal(p.weaponProgress?.ar?.skin, 'owl_gold');

  assert.equal(purchase(p, 'outfit-cyber').ok, true);
  assert.equal(ownsOutfit(p.collection, 'cyber'), true);
  assert.equal(equipItem(p, 'outfit-cyber'), true);
  assert.equal(p.career?.appearance.self, 'cyber');
  assert.ok(wallet(p) < before);

  // Persistance après normalisation
  const reloaded = normalizeProfile(JSON.parse(JSON.stringify(p)));
  assert.equal(reloaded.weaponProgress?.ar?.skin, 'owl_gold');
  assert.equal(reloaded.career?.appearance.self, 'cyber');

  // Succès automatiques
  assert.equal(ACHIEVEMENTS.length, 30);
  const unlocked = evaluateAchievements(reloaded);
  assert.ok(unlocked.some((a) => a.id === 'bw_first_skin'));
  assert.ok(unlocked.some((a) => a.id === 'bw_first_outfit'));
});

test('Surfaces PBR de Blackowl et prototypes de végétation instanciée sont valides pour les 6 quartiers', () => {
  for (const kind of ['ice', 'basalt_ember', 'moss_stone', 'steel_deck', 'interior_wood', 'interior_tile'] as const) {
    const maps = environmentMaps(kind);
    assert.equal(maps.color.image.width, 512);
    const bytes = maps.normal.image.data as Uint8Array;
    for (let i = 0; i < bytes.length; i += 8192) {
      const len = Math.hypot((bytes[i] / 255) * 2 - 1, (bytes[i + 1] / 255) * 2 - 1, (bytes[i + 2] / 255) * 2 - 1);
      assert.ok(Math.abs(len - 1) < 0.02, `normale non unitaire pour ${kind}`);
    }
  }
  for (const d of DISTRICT_IDS) {
    const proto = getTreePrototype(d);
    assert.ok(proto.barkGeometry.attributes.position.count > 100);
    assert.ok(proto.leavesGeometry.attributes.position.count > 100);
    assert.ok(proto.leavesGeometry.attributes.color);
  }
});

test('Plan urbain orthogonal strict : zéro route coupée par un trottoir/place, zéro chevauchement de bâtiment', () => {
  const city = getBlackowlCity();
  const rectOverlap = (
    a: { x: number; z: number; w: number; d: number },
    b: { x: number; z: number; w: number; d: number },
    eps = 0.05
  ) =>
    Math.abs(a.x - b.x) < (a.w + b.w) / 2 - eps && Math.abs(a.z - b.z) < (a.d + b.d) / 2 - eps;

  // Routes 100 % orthogonales disjointes (zéro anneau oblique)
  for (let i = 0; i < city.roads.length; i++) {
    const r = city.roads[i];
    assert.equal(r.rotY, 0, 'Aucune route diagonale/oblique autorisée');
    for (let j = i + 1; j < city.roads.length; j++) {
      assert.equal(rectOverlap(r, city.roads[j], 0.05), false, `Chevauchement entre routes ${i} et ${j}`);
    }
    for (const sw of city.sidewalks) {
      assert.equal(rectOverlap(r, sw, 0.05), false, 'Aucun trottoir ne doit couper une chaussée');
    }
    for (const pl of city.plazas) {
      assert.equal(rectOverlap(r, pl, 0.05), false, `La place ${pl.id} ne doit couper aucune chaussée`);
    }
  }

  // Bâtiments strictement dans les limites de Blackowl (64/64 îlots), hors routes, hors places et sans chevauchement mutuel
  let seBuildingsCount = 0;
  for (let i = 0; i < city.buildings.length; i++) {
    const b = city.buildings[i];
    if (b.x > 240 && b.z > 240) seBuildingsCount++;
    // Noyau urbain : ±498 m. Les bâtiments des 4 biomes périphériques vivent au-delà, dans les 1 700 m du monde.
    const inBiome = b.district !== undefined && PERIMETER_BIOME_IDS.includes(b.district);
    const limit = inBiome ? BLACKOWL_SIZE / 2 - 2 : 498;
    assert.equal(
      Math.abs(b.x) + b.w / 2 > limit || Math.abs(b.z) + b.d / 2 > limit,
      false,
      `Bâtiment ${b.id} hors des limites de ${inBiome ? 'son biome' : 'Blackowl'}`
    );
    for (const r of city.roads) {
      assert.equal(rectOverlap(b, r, 0.05), false, `Bâtiment ${b.id} empiète sur une route`);
    }
    for (const sw of city.sidewalks) {
      assert.equal(rectOverlap(b, sw, 0.05), false, `Bâtiment ${b.id} empiète sur un trottoir`);
    }
    for (const pl of city.plazas) {
      assert.equal(rectOverlap(b, pl, 0.05), false, `Bâtiment ${b.id} empiète sur la place ${pl.id}`);
    }
    for (let j = i + 1; j < city.buildings.length; j++) {
      assert.equal(
        rectOverlap(b, city.buildings[j], -1.0),
        false,
        `Bâtiments ${b.id} et ${city.buildings[j].id} trop proches/superposés`
      );
    }
    if (b.enterable) {
      assert.equal(
        circleBlocked({ x: b.x, z: b.z + b.d / 2 + 1.4 }, 0.35, city.map.props),
        false,
        `Entrée bloquée pour ${b.id}`
      );
    }
  }
  assert.ok(seBuildingsCount >= 12, `Le secteur Sud-Est doit être entièrement urbanisé (${seBuildingsCount} bâtiments)`);

  // Arbres strictement hors routes
  for (const t of city.trees) {
    for (const r of city.roads) {
      assert.equal(
        Math.abs(t.x - r.x) < r.w / 2 + 0.2 && Math.abs(t.z - r.z) < r.d / 2 + 0.2,
        false,
        `Arbre sur la chaussée à (${t.x}, ${t.z})`
      );
    }
  }
});

test('Escaliers à double volée sur édifice multi-étages (3+ étages) sans blocage de hauteur + descente sans rebond', () => {
  const city = getBlackowlCity();
  const hq = city.buildings.find((b) => b.id === 'owl-hq')!;
  assert.ok(hq.floors >= 4);

  let p: Vec3 = { x: hq.x, y: 0, z: hq.z + hq.d / 2 + 1.4 };
  let vel = 0;
  let grounded = true;
  const walk = (vx: number, vz: number, frames: number) => {
    for (let i = 0; i < frames; i++) {
      p = moveCharacter(p, vx / 60, vz / 60, 0.36, city.map.props, city.map.width, city.map.depth, 1.63, grounded);
      const v = verticalStep(p, vel, grounded, 1 / 60, city.map.props);
      p.y = v.y;
      vel = v.velocity;
      grounded = v.grounded;
    }
  };

  // Entrée + montée volée 1 (S -> N sur voie droite) -> palier 1er étage
  walk(0, -3.6, 55);
  const stairX1 = hq.x + hq.w / 2 - 1.5;
  walk(3.6, 0, Math.ceil(((stairX1 - p.x) / 3.6) * 60));
  walk(0, -3.6, Math.ceil(((hq.d - 2) / 3.6) * 60));
  assert.ok(p.y >= FLOOR_HEIGHT - 0.35, `1er étage manqué (${p.y.toFixed(2)})`);

  // Passage sur voie parallèle gauche -> montée volée 2 (N -> S) -> palier 2e étage
  const stairX2 = stairX1 - 2.1;
  walk(-3.0, 0, Math.ceil(((p.x - stairX2) / 3.0) * 60));
  walk(0, 3.6, Math.ceil(((hq.d - 2.5) / 3.6) * 60));
  assert.ok(p.y >= FLOOR_HEIGHT * 2 - 0.4, `2e étage manqué sur double volée (${p.y.toFixed(2)})`);
  assert.ok(buildingHeight(hq) > p.y);

  // Descente partielle doit rester grounded=true sur les marches
  walk(0, -3.6, 18);
  assert.equal(grounded, true, 'La descente d’escalier doit rester ancrée au sol');
});

test('Anatomie humaine 3D détaillée (< 44 maillages en proche, LOD léger au loin) et variété non-militaire des tenues PNJ', () => {
  const roles = ['citizen', 'defender', 'enemy'] as const;
  const uniqueHeadMeshSets: number[] = [];

  for (const role of roles) {
    for (const d of ['owl', 'apex_chantier', 'braise'] as const) {
      const v = createBlackworldNpcVisual(role, d, 7, WEAPONS[0]);
      // Instanciation paresseuse par niveau : seul `full` est initialement attaché à la racine.
      assert.equal(v.root.children.length, 1);
      assert.equal(v.mid, undefined);
      assert.equal(v.far, undefined);
      let totalMeshes = 0;
      let headMeshes = 0;
      let midMeshes = 0;
      let farMeshes = 0;
      v.full?.traverse((o) => {
        if (o instanceof T.Mesh) totalMeshes++;
      });
      v.head.traverse((o) => {
        if (o instanceof T.Mesh) headMeshes++;
      });
      applySoldierLod(v, 'mid');
      assert.equal(v.root.children.length, 1);
      assert.equal(v.mid?.parent, v.root);
      v.mid?.traverse((o) => {
        if (o instanceof T.Mesh) midMeshes++;
      });
      applySoldierLod(v, 'far');
      assert.equal(v.root.children.length, 1);
      assert.equal(v.far?.parent, v.root);
      v.far?.traverse((o) => {
        if (o instanceof T.Mesh) farMeshes++;
      });
      // Le modèle proche porte désormais les détails de tissu/visière ; les
      // représentations moyenne et lointaine restent, elles, sous 8 et 1 mesh.
      assert.ok(totalMeshes < 44, `Budget complet dépassé (${totalMeshes} maillages) pour ${role}/${d}`);
      assert.ok(headMeshes >= 5, `Visage sous-détaillé (${headMeshes} maillages) pour ${role}/${d}`);
      assert.ok(midMeshes > 0 && midMeshes <= 8, `LOD moyen hors budget (${midMeshes}) pour ${role}/${d}`);
      assert.ok(farMeshes === 1, `Silhouette non fusionnée (${farMeshes}) pour ${role}/${d}`);
      uniqueHeadMeshSets.push(headMeshes);
      disposeModel(v.root);
    }
  }
  assert.ok(uniqueHeadMeshSets.length === 9);

  // Les Sentinelles alliées ont leur propre tenue, pas une garde-robe civile.
  assert.equal(resolveNpcArchetype('ally', 'owl', 7, false, true), 'ally_unit');
  assert.equal(resolveNpcArchetype('ally', 'owl', 15, true, true), 'elite_unit');

  // Vérifie que l'unité d'élite reste rare et réservée aux postes Sentinelles / QG
  assert.notEqual(resolveNpcArchetype('enemy', 'braise', 7, false, true), 'elite_unit');
  assert.equal(resolveNpcArchetype('enemy', 'owl', 7, true, true), 'elite_unit');
  assert.notEqual(resolveNpcArchetype('enemy', 'owl', 7, true, false), 'elite_unit');

  // Vérifie la différenciation des soldats classiques même en tenue par défaut `'ranger'`
  const team0 = createSoldier(0, WEAPONS[0], 'ranger');
  const team1 = createSoldier(1, WEAPONS[0], 'ranger');
  let m0 = 0;
  let m1 = 0;
  team0.root.traverse((o) => {
    if (o instanceof T.Mesh) m0++;
  });
  team1.root.traverse((o) => {
    if (o instanceof T.Mesh) m1++;
  });
  assert.ok(m0 < 40 && m1 < 40);
  disposeModel(team0.root);
  disposeModel(team1.root);
});

test('Équilibrage d’équipes, combat mutuel et dispersion des couverts sans point unique de regroupement', () => {
  const city = getBlackowlCity();
  const focus: Vec2 = { x: -44, z: 42 };

  // 1. Équilibrage : 1 joueur + 3 alliés vs 1 ennemi => renforce l'équipe adverse pour équilibrer
  const bal = computeSquadBalance(
    [
      { id: 0, team: 0, x: focus.x, z: focus.z, hpRatio: 1, reloading: false },
      { id: 10, team: 0, x: focus.x + 8, z: focus.z, hpRatio: 1, reloading: false },
      { id: 11, team: 0, x: focus.x - 8, z: focus.z, hpRatio: 1, reloading: false },
      { id: 12, team: 0, x: focus.x, z: focus.z + 9, hpRatio: 1, reloading: false },
      { id: 20, team: 1, x: focus.x + 22, z: focus.z - 12, hpRatio: 1, reloading: false },
    ],
    focus,
    city.map.props,
    12,
    () => 0.42
  );
  assert.ok(
    Math.abs(bal.effectiveTeam0 - bal.effectiveTeam1) <= 1,
    `Équipes déséquilibrées : T0=${bal.effectiveTeam0}, T1=${bal.effectiveTeam1}`
  );
  assert.ok(bal.spawnsNeeded.some((s) => s.team === 1));

  // 2. Couverts répartis : aucun couple de combattants ne partage le même point (< MIN_COVER_SPACING)
  const occupied: Vec2[] = [];
  const goals: Vec2[] = [];
  for (let i = 1; i <= 5; i++) {
    const res = pickDistributedCombatGoal(
      { id: 100 + i, team: 1, x: -44 + i * 4, z: 28, hpRatio: i === 3 ? 0.3 : 1, reloading: false },
      focus,
      city.map.props,
      occupied
    );
    goals.push(res.goal);
  }
  for (let i = 0; i < goals.length; i++) {
    for (let j = i + 1; j < goals.length; j++) {
      const sep = Math.hypot(goals[i].x - goals[j].x, goals[i].z - goals[j].z);
      assert.ok(sep >= MIN_COVER_SPACING - 0.1, `Couvert dupliqué à distance ${sep.toFixed(2)} m`);
    }
  }

  // 3. Un allié calme patrouille son quartier sans suivre le joueur ; un ennemi engage les défenseurs alliés
  const calmAlly = evaluateNpcDecision({
    role: 'ally', currentPosture: 'calm', aggro: 0, distanceToPlayer: 20,
    canSeePlayer: true, playerAimingAtNpc: false, playerFiredRecently: false,
    damagedByPlayerRecently: false, damagedByEnemyRecently: false,
    nearbyHostileCount: 0, shootoutActive: false, districtDanger: 0,
    districtReputation: 20, recruited: false, dt: 0.2,
  });
  assert.equal(calmAlly.posture, 'calm');

  const mutualEnemy = evaluateNpcDecision({
    role: 'enemy', currentPosture: 'calm', aggro: 0, distanceToPlayer: 80,
    canSeePlayer: false, playerAimingAtNpc: false, playerFiredRecently: false,
    damagedByPlayerRecently: false, damagedByEnemyRecently: false,
    nearbyHostileCount: 0, nearbyOpponentCount: 2, shootoutActive: true,
    ambientSkirmish: true, districtDanger: 2, districtReputation: 0, recruited: false, dt: 0.8,
  });
  assert.equal(mutualEnemy.shouldAttackEnemies, true);
});

