import assert from 'node:assert/strict';
import test from 'node:test';
import { AIRCRAFT_CATALOG, computeAircraftDamage } from '../src/blackworld/aerial-traffic.ts';
import { getBlackowlCity } from '../src/blackworld/city-generator.ts';
import { DISTRICT_IDS } from '../src/blackworld/districts.ts';
import { MissionManager } from '../src/blackworld/missions.ts';
import { pickNextRoutine } from '../src/blackworld/npc-routines.ts';
import { createBlackworldNpcVisual } from '../src/blackworld/npc-visuals.ts';
import {
  CARPET_TOP_Y,
  INTERACTION_PAD_TOP_Y,
  INTERIOR_FLOOR_TOP_Y,
} from '../src/blackworld/shop-decor.ts';
import { chunkEdgeDistance, chunkTier } from '../src/blackworld/visual-lod.ts';
import {
  applyPropImpulse,
  createDynamicPropBody,
  pendulumSway,
  sampleWind,
  stepDynamicProp,
} from '../src/blackworld/wind-physics.ts';
import { WorldNavigation } from '../src/blackworld/world-navigation.ts';
import { circleBlocked, distance, seeded } from '../src/math.ts';
import { advanceWalkPhase, computeGaitPose, resolveGaitStyle } from '../src/render/character-gait.ts';
import { disposeModel } from '../src/render/primitives.ts';
import { getBushPrototype, getPinePrototype, getTreePrototype } from '../src/render/vegetation.ts';
import { normalizeBlackWorldSave } from '../src/storage.ts';
import { WEAPONS } from '../src/types.ts';

test('Bug du tapis corrigé : séparation verticale stricte entre sol, tapis et pad d’interaction', () => {
  assert.ok(CARPET_TOP_Y - INTERIOR_FLOOR_TOP_Y >= 0.025, 'Le tapis doit dominer le sol sans Z-fighting');
  assert.ok(INTERACTION_PAD_TOP_Y - CARPET_TOP_Y >= 0.015, 'Le pad [E] doit dominer les tapis sans Z-fighting');
});

test('Bug des cubes LOD corrigé : un chunk à 10 m du joueur reste en LOD0 (distance au bord AABB)', () => {
  // Joueur en x=291, z=61 face au chunk centré en (350, 50) : bord à 9 m
  const edge = chunkEdgeDistance(291, 61, 350, 50, 50);
  assert.ok(edge <= 10, `distance au bord attendue <= 10 m, obtenu ${edge}`);
  assert.equal(chunkTier(edge, undefined, 68, 185), 'detail');
  // Un chunk lointain centré en (450, 450) a bien un bord > 105 m
  const farEdge = chunkEdgeDistance(0, 0, 450, 450, 50);
  assert.ok(farEdge > 500);
});

test('Navigation PNJ globale : trajets inter-quartiers (> 150 m) et inclusion propre des nœuds', () => {
  const city = getBlackowlCity();
  const nav = new WorldNavigation(city.navNodes);
  // Vérifie qu'un chemin depuis l'intérieur d'un îlot vers un autre quartier comporte plusieurs waypoints
  const path = nav.path({ x: -44, z: 54 }, { x: 300, z: 62 }, city.map.props);
  assert.ok(path.length >= 4, `trajet trop court (${path.length} étapes)`);

  // Sur 40 tirages de routines, une part importante cible des trajets longue distance (> 140 m)
  const rand = seeded(2026);
  let longTrips = 0;
  for (let i = 0; i < 40; i++) {
    const routine = pickNextRoutine('citizen', i, { x: -44, z: 54 }, city, rand, []);
    if (distance({ x: -44, z: 54 }, routine.goal) > 140) longTrips++;
  }
  assert.ok(longTrips >= 8, `Seulement ${longTrips}/40 trajets longue distance trouvés`);
});

test('Missions guidées (12 chapitres), 6 missions de quartier, nouveaux objectifs & grades progressent correctement', () => {
  const city = getBlackowlCity();
  const mm = new MissionManager(city);
  mm.init([], 0, 'owl');
  assert.equal(mm.campaign.length, 12);
  assert.equal(mm.sideMissions.length, 6);
  assert.equal(mm.active?.def.id, 'camp-1-owl');
  assert.ok(mm.availableContracts.length >= 6);

  // Étape 1 : atteindre la Tour Owl
  const step1Pos = mm.activeTargetPos()!;
  const adv = mm.step(0.1, step1Pos, 'owl-hq');
  assert.equal(adv?.kind, 'step_advanced');
  assert.equal(mm.currentStep()?.kind, 'dialogue');

  // Étape 2 : dialogue citoyen → complète Chapitre 1 avec grade Or et enchaîne Chapitre 2
  const done = mm.recordEvent('dialogue', 1);
  assert.equal(done?.kind, 'completed');
  assert.equal(done?.mission.id, 'camp-1-owl');
  assert.equal(done?.grade, 'gold');
  assert.ok((done?.totalBw ?? 0) > done!.mission.rewardBw);
  assert.ok(mm.completedCampaignIds.has('camp-1-owl'));
  assert.equal(mm.active?.def.id, 'camp-2-sylva');

  // Mission secondaire avec scan d'indices interactif [E]
  const sideOwl = mm.selectSideMission('side-owl-lanterns');
  assert.ok(sideOwl);
  const clue1 = mm.activeTargetPos()!;
  assert.ok(mm.canInteractObjective(clue1), 'L’invite [E] doit apparaître sur le 1er indice');
  assert.equal(mm.tryInteractObjective(clue1), null);
  const clue2 = mm.activeTargetPos()!;
  assert.ok(distance(clue1, clue2) > 1, 'La balise doit passer au 2e indice non scanné');
  const step2Adv = mm.tryInteractObjective(clue2);
  assert.equal(step2Adv?.kind, 'step_advanced');
  const sideDone = mm.recordEvent('dialogue', 1);
  assert.equal(sideDone?.kind, 'completed');
  assert.ok(mm.completedSideIds.has('side-owl-lanterns'));

  // Contrat d'interception aérienne + sauvegarde grades/missions secondaires
  const airContract = mm.availableContracts.find((c) => c.steps.some((s) => s.kind === 'down_aircraft'))!;
  assert.ok(airContract);
  mm.acceptContract(airContract.id);
  const airDone = mm.recordEvent('down_aircraft', 1);
  assert.equal(airDone?.kind, 'completed');
  assert.equal(mm.contractsCompleted, 1);

  const saved = normalizeBlackWorldSave({
    completedMissions: [...mm.completedCampaignIds],
    completedSideMissions: [...mm.completedSideIds],
    missionGrades: mm.missionGrades,
    contractsCompleted: mm.contractsCompleted,
  });
  assert.ok(saved.completedSideMissions?.includes('side-owl-lanterns'));
  assert.equal(saved.missionGrades?.['camp-1-owl'], 'gold');
});

test('Trafic aérien destructible : catalogue avions/hélicoptères, multiplicateurs et primes', () => {
  assert.ok(AIRCRAFT_CATALOG.airliner.rewardBw >= 200);
  assert.ok(AIRCRAFT_CATALOG.jet.rewardBw >= 200);
  assert.ok(AIRCRAFT_CATALOG.helicopter.canRetaliate);
  assert.equal(AIRCRAFT_CATALOG.airliner.canRetaliate, false);
  assert.ok(computeAircraftDamage(50, 'marksman') > computeAircraftDamage(50, 'ar'));
  assert.ok(computeAircraftDamage(50, 'launcher', true) > computeAircraftDamage(50, 'marksman'));
});

test('Espaces comblés (stade foot, basket, handball, tennis, skatepark, jeux enfants), végétation variée & gratte-ciels', () => {
  const city = getBlackowlCity();
  const kinds = new Set(city.recreationZones.map((z) => z.kind));
  for (const required of [
    'football_stadium',
    'basketball_court',
    'handball_court',
    'tennis_court',
    'playground',
    'skatepark',
    'fitness_park',
    'courtyard_park',
  ] as const) {
    assert.ok(kinds.has(required), `Zone de loisirs manquante : ${required}`);
  }

  // Aucune zone de loisirs ne doit empiéter sur une route
  for (const rz of city.recreationZones) {
    for (const r of city.roads) {
      const overlap =
        Math.abs(rz.x - r.x) < (rz.w + r.w) / 2 - 0.05 &&
        Math.abs(rz.z - r.z) < (rz.d + r.d) / 2 - 0.05;
      assert.equal(overlap, false, `La zone ${rz.id} empiète sur une chaussée`);
    }
  }

  // Gratte-ciels (>= 10 étages) et formes architecturales variées présents
  const skyscrapers = city.buildings.filter((b) => b.archetype === 'skyscraper' || b.floors >= 10);
  assert.ok(skyscrapers.length >= 8, `Seulement ${skyscrapers.length} gratte-ciels trouvés`);
  const shapes = new Set(city.buildings.map((b) => b.shape).filter(Boolean));
  for (const s of ['stepped_tower', 'cylinder_tower', 'podium_tower', 'l_shape', 'gable_roof'] as const) {
    assert.ok(shapes.has(s), `Forme architecturale manquante : ${s}`);
  }

  // Variété de végétation (feuillus 2 silhouettes, conifères, buissons) + prototypes 3D valides
  const treeKinds = new Set(city.trees.map((t) => t.kind ?? 'deciduous'));
  assert.ok(treeKinds.has('deciduous') && treeKinds.has('pine') && treeKinds.has('bush'));
  assert.ok(getTreePrototype('owl', 1).leavesGeometry.attributes.position.count > 100);
  assert.ok(getPinePrototype('givremur').leavesGeometry.attributes.position.count > 50);
  assert.ok(getBushPrototype('owl').leavesGeometry.attributes.position.count > 50);
});

test('PNJ réalistes : genoux articulés, démarches fluides et morphologie variée', () => {
  const v = createBlackworldNpcVisual('citizen', 'owl', 11, WEAPONS[0], 'executive');
  assert.ok(v.leftKnee && v.rightKnee, 'Les genoux articulés doivent exister sur les PNJ');
  assert.ok((v.heightScale ?? 1) >= 0.93 && (v.heightScale ?? 1) <= 1.07);
  disposeModel(v.root);

  const style = resolveGaitStyle('executive', 'calm');
  assert.equal(style, 'brisk');
  const p1 = advanceWalkPhase(0, 3.2, 0.25, style);
  assert.ok(p1 > 0.5);
  const pose = computeGaitPose(p1, 3.2, style, false, 11, 2.0);
  assert.ok(pose.leftKneeX <= 0 && pose.rightKneeX <= 0, 'Les genoux doivent fléchir anatomiquement vers l’arrière');
  assert.ok(pose.midBobY > 0, 'Le LOD moyen doit garder une oscillation de marche');
});

test('Décoration paysagère complète (contenants, plantes grimpantes, éclairages, points d’eau, sculptures, claustras) sans overlap', () => {
  const city = getBlackowlCity();
  const l = city.landscape;

  // Vérifie tous les matériaux de pots/bacs demandés
  const planterMats = new Set(l.planters.map((p) => p.material));
  for (const m of ['terracotta', 'concrete', 'metal', 'ceramic', 'recycled_plastic'] as const) {
    assert.ok(planterMats.has(m), `Matériau de contenant manquant : ${m}`);
  }

  // Plantes grimpantes & murs végétaux
  const climbKinds = new Set(l.climbing.map((c) => c.kind));
  for (const k of ['ivy', 'clematis', 'green_wall', 'hanging_planter'] as const) {
    assert.ok(climbKinds.has(k), `Végétation murale/grimpante manquante : ${k}`);
  }

  // Bordures & pas japonais
  const walkKinds = new Set(l.walkways.map((w) => w.kind));
  for (const k of ['stepping_stones', 'gravel_path', 'stone_border'] as const) {
    assert.ok(walkKinds.has(k), `Allée/bordure manquante : ${k}`);
  }

  // Éclairage & ambiance
  const lightKinds = new Set(l.lights.map((lt) => lt.kind));
  for (const k of ['string_lights', 'lantern_post', 'lantern_ground', 'photophore', 'bollard', 'spotlight'] as const) {
    assert.ok(lightKinds.has(k), `Éclairage d’ambiance manquant : ${k}`);
  }

  // Points d'eau multi-matériaux (pierre naturelle, métal, résine)
  const waterMats = new Set(l.waterFeatures.map((wf) => wf.material));
  for (const m of ['natural_stone', 'metal', 'resin'] as const) {
    assert.ok(waterMats.has(m), `Matériau de fontaine/bassin manquant : ${m}`);
  }
  assert.ok(l.waterFeatures.length >= 8);

  // Accessoires décoratifs : sculptures, carillons, nichoirs, mangeoires, claustras, panneaux, tapis
  const accKinds = new Set(l.accessories.map((a) => a.kind));
  for (const k of [
    'sculpture_corten',
    'sculpture_metal',
    'sculpture_wood',
    'sculpture_ceramic',
    'wind_chime',
    'bird_feeder',
    'birdhouse',
    'claustra',
    'deco_panel',
    'outdoor_rug',
  ] as const) {
    assert.ok(accKinds.has(k), `Accessoire décoratif manquant : ${k}`);
  }

  // Aucune jardinière ni fontaine ne doit empiéter sur une chaussée ou bloquer une porte
  for (const p of l.planters) {
    for (const r of city.roads) {
      const onRoad = Math.abs(p.x - r.x) < r.w / 2 + 0.1 && Math.abs(p.z - r.z) < r.d / 2 + 0.1;
      assert.equal(onRoad, false, `Jardinière sur chaussée à (${p.x}, ${p.z})`);
    }
  }
  for (const b of city.buildings) {
    if (!b.enterable) continue;
    assert.equal(
      circleBlocked({ x: b.x, z: b.z + b.d / 2 + 1.4 }, 0.35, city.map.props),
      false,
      `Porte bloquée après ajout des décors pour ${b.id}`
    );
  }
});

test('Vent léger par quartier & micro-physique des petits accessoires décoratifs', () => {
  for (const d of DISTRICT_IDS) {
    const w = sampleWind(12.5, 40, -60, d);
    assert.ok(w.strength >= 0.2 && w.strength <= 1.5);
    assert.ok(Math.abs(Math.hypot(w.dirX, w.dirZ) - 1) < 1e-4);
    const sway = pendulumSway(12.5, 40, -60, w);
    assert.ok(Number.isFinite(sway.rx) && Number.isFinite(sway.rz));
  }

  const pot = createDynamicPropBody(1, 'small_pot', 10, 0.05, 10);
  assert.equal(pot.sleeping, true);
  applyPropImpulse(pot, 5, 3, -2, 1.0);
  assert.equal(pot.sleeping, false);
  for (let i = 0; i < 180; i++) stepDynamicProp(pot, 1 / 60);
  assert.ok(pot.y >= 0.05 && Math.hypot(pot.x - 10, pot.z - 10) > 0.2);
  assert.equal(pot.sleeping, true, 'L’accessoire doit finir par se stabiliser au sol');
});
