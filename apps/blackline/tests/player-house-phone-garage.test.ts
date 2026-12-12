import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from 'three';
import {
  assignGarageSlot,
  ownedVehicles,
  ownsVehicle,
  purchase,
  setPersonalVehicleChoice,
  SHOP_ITEMS,
  wallet,
} from '../lib/game/shop-catalog.js';
import type { BuildingMaterials } from '../src/blackworld/buildings.ts';
import { BuildingDoorSystem, buildBuildingDoorSpecs } from '../src/blackworld/building-doors.ts';
import { getBlackowlCity } from '../src/blackworld/city-generator.ts';
import {
  defaultHouseLights,
  FUTURE_CHAPTERS,
  HOUSE_INTERACTION_POINTS,
  nearestHouseInteraction,
  PHONE_CONTACTS,
  PLAYER_MAILBOX_ENTRIES,
  RADIO_STATIONS,
} from '../src/blackworld/player-house-interactions.ts';
import {
  buildPlayerHouseColliders,
  crossesPlayerHousePerimeter,
  getPlayerHouseGlassPanels,
  getPlayerHouseStairRailingSpec,
  getPlayerHouseStructureBoxes,
  getPlayerHouseSupportSurfaces,
  HOUSE_FLOOR_HEIGHT,
  HOUSE_GROUND_Y,
  HOUSE_ROOMS,
  HOUSE_STAIR_SPEC,
  HOUSE_UPPER_Y,
  HOUSE_WALL_SWITCHES,
  isInPlayerDriveway,
  PLAYER_HOUSE_ID,
  PLAYER_HOUSE_LOT,
  roomAtHousePosition,
} from '../src/blackworld/player-house-layout.ts';
import { PlayerHouseDynamicRig, renderPlayerHouseMeshes } from '../src/blackworld/player-house-meshes.ts';
import { PlayerHousePhysicsWorld } from '../src/blackworld/player-house-physics.ts';
import { WorldNavigation } from '../src/blackworld/world-navigation.ts';
import { traceShot } from '../src/game/targeting.ts';
import { Batch } from '../src/render/primitives.ts';
import {
  DEFAULT_PERSONAL_VEHICLE,
  normalizeGarageSlots,
  PERSONAL_VEHICLES,
  personalVehicleById,
  VEHICLE_COLOR_PALETTE,
} from '../src/blackworld/vehicle-catalog.ts';
import {
  formatHours,
  formatRealWorldClock,
  NIGHT_DAY_FACTOR,
  realTimeDayFactor,
  solarTimes,
  worldPhaseLabel,
} from '../src/blackworld/world-time.ts';
import { moveCharacter } from '../src/character-physics.ts';
import { circleBlocked } from '../src/math.ts';
import { normalizeBlackWorldSave, normalizeProfile } from '../src/storage.ts';
import { verticalStep } from '../src/traversal.ts';
import type { Vec3 } from '../src/types.ts';

test('Villa du joueur : remplace owl-res-s dans Owl, sans collision parasite sur le terrain ou l’allée', () => {
  const city = getBlackowlCity();
  assert.equal(
    city.buildings.some((b) => b.id === 'owl-res-s'),
    false,
    'owl-res-s doit être remplacé par la villa du joueur'
  );
  const villa = city.buildings.find((b) => b.id === PLAYER_HOUSE_ID);
  assert.ok(villa, 'La villa du joueur doit exister dans Blackowl');
  assert.equal(villa.archetype, 'player_house');
  assert.equal(villa.district, 'owl');
  assert.equal(villa.enterable, true);

  // Aucun arbre générique ni mobilier urbain générique ne doit encombrer l'allée ou les emplacements garage
  for (const b of PLAYER_HOUSE_LOT.garageBays) {
    assert.equal(circleBlocked({ x: b.x, z: b.z }, 0.9, city.map.props, 0.2, 1.5), false, `${b.label} dégagée`);
  }
  for (let z = 90; z <= 116; z += 1.5) {
    assert.equal(
      circleBlocked({ x: PLAYER_HOUSE_LOT.driveway.x, z }, 1.1, city.map.props, 0.2, 1.5),
      false,
      `allée carrossable libre à z=${z}`
    );
  }
  assert.equal(isInPlayerDriveway(PLAYER_HOUSE_LOT.driveway.x, 105), true);
  assert.equal(isInPlayerDriveway(0, 0), false);
});

test('Villa 2 étages : circulation à pied dans toutes les pièces du RDC, montée escalier et accès complet à l’étage', () => {
  const city = getBlackowlCity();
  // Ouvre la porte virtuelle du garage pour tester également la voie dégagée, puis ferme
  const garageDoorProp = city.map.props.find((p) => p.kind === 'garage_door');
  assert.ok(garageDoorProp, 'Le collider dynamique de porte de garage doit exister');

  let p: Vec3 = { x: 87.5, y: 0, z: 113.5 };
  let vel = 0;
  let grounded = true;

  const walkTo = (tx: number, tz: number, maxSteps = 260, label = '') => {
    for (let i = 0; i < maxSteps; i++) {
      const dx = tx - p.x;
      const dz = tz - p.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.28) return;
      const speed = 3.6;
      const vx = (dx / dist) * speed;
      const vz = (dz / dist) * speed;
      p = moveCharacter(p, vx / 60, vz / 60, 0.34, city.map.props, city.map.width, city.map.depth, 1.63, grounded);
      const v = verticalStep(p, vel, grounded, 1 / 60, city.map.props);
      p.y = v.y;
      vel = v.velocity;
      grounded = v.grounded;
    }
    const rem = Math.hypot(tx - p.x, tz - p.z);
    assert.ok(rem < 0.6, `Impossible d'atteindre ${label || `(${tx}, ${tz})`}, reste ${rem.toFixed(2)} m (actuel=${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)})`);
  };

  // Trottoir Sud -> chemin d'entrée devant boîte aux lettres -> Hall d'entrée
  walkTo(87.5, 95.0, 400, 'perron');
  walkTo(87.5, 88.2, 220, 'hall entrée');
  assert.equal(roomAtHousePosition(p)?.id, 'entree');

  // Salon (RDC SO) puis Cuisine (RDC NO)
  walkTo(80.6, 87.2, 240, 'salon');
  assert.equal(roomAtHousePosition(p)?.id, 'salon');
  walkTo(85.15, 87.2, 220, 'retour hall');
  walkTo(85.15, 78.0, 240, 'devant cuisine');
  walkTo(81.5, 78.0, 200, 'cuisine');
  assert.equal(roomAtHousePosition(p)?.id, 'cuisine');

  // Arsenal (RDC NE) puis Garage (RDC SE)
  walkTo(85.15, 78.0, 200, 'sortie cuisine');
  walkTo(85.15, 75.2, 160, 'passage nord hall');
  walkTo(89.85, 75.2, 180, 'palier nord-est RDC');
  walkTo(89.85, 78.0, 140, 'devant arsenal');
  walkTo(93.6, 78.0, 200, 'arsenal');
  assert.equal(roomAtHousePosition(p)?.id, 'arsenal');
  walkTo(89.85, 78.0, 180, 'retour hall Est');
  walkTo(89.85, 84.8, 220, 'devant porte garage');
  walkTo(92.4, 84.8, 180, 'garage');
  assert.equal(roomAtHousePosition(p)?.id, 'garage');

  // Escalier central -> 1er étage
  walkTo(89.85, 84.8, 180, 'sortie garage');
  walkTo(87.5, 84.8, 180, 'pied escalier');
  walkTo(87.5, 75.3, 300, 'haut escalier');
  assert.ok(p.y >= HOUSE_UPPER_Y - 0.25, `Le joueur doit atteindre l'étage (${HOUSE_UPPER_Y}m), obtenu ${p.y.toFixed(2)}m`);

  // Couloir Ouest -> Chambre & Sport puis Chambre principale
  walkTo(84.7, 75.3, 160, 'palier NO');
  walkTo(84.7, 78.0, 140, 'devant chambre sport');
  walkTo(80.5, 78.0, 180, 'chambre sport');
  assert.equal(roomAtHousePosition(p)?.id, 'chambre_sport');
  walkTo(84.7, 78.0, 180, 'sortie chambre sport');
  walkTo(84.7, 85.0, 240, 'devant chambre principale');
  walkTo(80.5, 85.0, 180, 'chambre principale');
  assert.equal(roomAtHousePosition(p)?.id, 'chambre');

  // Bureau puis Balcon Sud
  walkTo(84.7, 85.0, 180, 'sortie chambre');
  walkTo(87.5, 85.0, 140, 'couloir sud bureau');
  walkTo(87.5, 88.6, 220, 'bureau');
  assert.equal(roomAtHousePosition(p)?.id, 'bureau');
  walkTo(87.5, 92.8, 180, 'balcon bureau');
  assert.ok(p.y >= HOUSE_UPPER_Y - 0.25);

  // Couloir Est -> Dressing puis Salle de bain
  walkTo(87.5, 85.0, 220, 'retour galerie mezzanine');
  walkTo(90.3, 85.0, 140, 'devant dressing');
  walkTo(93.6, 85.0, 160, 'dressing boutique');
  assert.equal(roomAtHousePosition(p)?.id, 'dressing');
  walkTo(90.3, 85.0, 160, 'sortie dressing');
  walkTo(90.3, 78.0, 220, 'devant salle de bain');
  walkTo(95.5, 78.0, 180, 'salle de bain');
  assert.equal(roomAtHousePosition(p)?.id, 'salle_de_bain');
});

test('Physique 3D de la maison : gravité, pose sur meubles, prise/lancer, onde de choc et réinitialisation', () => {
  const impacts: number[] = [];
  const physics = new PlayerHousePhysicsWorld((_pos, intensity) => {
    impacts.push(intensity);
  });
  assert.ok(physics.props.length >= 30, 'La maison doit contenir au moins 30 objets physiques');

  const mug = physics.props.find((pr) => pr.id === 'hp-mug-salon')!;
  const homeY = mug.home.y;
  // Lâche la tasse au-dessus du sol dégagé du salon : elle doit tomber jusqu'au sol du RDC
  mug.x = 76.2;
  mug.z = 84.5;
  mug.y = 1.6;
  mug.vy = 0;
  for (let i = 0; i < 60; i++) {
    physics.step(0.025, { x: 0, y: 0, z: 0 }, { vx: 0, vz: 0 }, 0, true);
  }
  assert.ok(Math.abs(mug.y - HOUSE_GROUND_Y) < 0.05, `Attendu sur sol RDC ${HOUSE_GROUND_Y}, obtenu ${mug.y}`);
  assert.ok(impacts.length > 0, 'Un rebond doit émettre une vibration/son d’impact');

  // Prise en main puis lancer physique
  const grab = physics.toggleGrab(mug.id, 0);
  assert.equal(grab?.action, 'grabbed');
  assert.equal(physics.getHeld()?.id, mug.id);
  physics.step(0.04, { x: 87.5, y: 0.08, z: 88.0 }, { vx: 0, vz: 0 }, 0, true);
  const dropped = physics.releaseHeld(0, 8.0);
  assert.equal(dropped?.action, 'dropped');
  assert.equal(physics.getHeld(), null);
  assert.ok(mug.vz < -5, 'Un lancer vers yaw=0 doit propulser vers -Z');

  // Impulsion par souffle / tir
  const crate = physics.props.find((pr) => pr.room === 'arsenal')!;
  const beforeVx = crate.vx;
  const hitCount = physics.impulseAt({ x: crate.x + 0.5, y: crate.y, z: crate.z }, 4.5, 9.0);
  assert.ok(hitCount >= 1);
  assert.notEqual(crate.vx, beforeVx);

  // Remise en ordre complète
  physics.resetAll();
  const resetMug = physics.props.find((pr) => pr.id === 'hp-mug-salon')!;
  assert.equal(resetMug.y, homeY);
  assert.equal(resetMug.vx, 0);
});

test('Interactions de la villa, boîte aux lettres & chapitres futurs', () => {
  const kinds = new Set(HOUSE_INTERACTION_POINTS.map((p) => p.kind));
  for (const expected of [
    'mailbox',
    'garage_door',
    'garage_manage',
    'light_switch',
    'kitchen_fridge',
    'kitchen_sink',
    'living_tv',
    'armory_bench',
    'office_pc',
    'master_bed',
    'gym_rack',
    'bathroom_shower',
    'dressing_boutique',
  ] as const) {
    assert.ok(kinds.has(expected), `Point d'interaction manquant : ${expected}`);
  }
  const mailPt = nearestHouseInteraction(PLAYER_HOUSE_LOT.mailbox);
  assert.equal(mailPt?.kind, 'mailbox');
  assert.ok(PLAYER_MAILBOX_ENTRIES.length >= 3);
  assert.ok(PLAYER_MAILBOX_ENTRIES.every((m) => m.rewardBw > 0 && m.rewardXp > 0));

  const lights = defaultHouseLights();
  assert.equal(Object.keys(lights).length, HOUSE_ROOMS.length);
  assert.ok(FUTURE_CHAPTERS.length >= 3);
  assert.deepEqual(FUTURE_CHAPTERS.map((c) => c.number), [5, 6, 7, 8]);
  assert.ok(FUTURE_CHAPTERS.every((c) => c.number > 4 && c.title.length > 0 && c.teaser.length > 0 && c.prerequisite.length > 0));
});

test('Boutique véhicules (voitures & motos), sélection véhicule personnel et garage 2 places', () => {
  assert.ok(PERSONAL_VEHICLES.some((v) => v.category === 'car'));
  assert.ok(PERSONAL_VEHICLES.some((v) => v.category === 'motorcycle'));
  assert.ok(VEHICLE_COLOR_PALETTE.length >= 6);
  assert.equal(ownsVehicle(undefined, DEFAULT_PERSONAL_VEHICLE), true);
  assert.equal(ownsVehicle(undefined, 'moto_viper'), false);

  const vehicleShopItems = SHOP_ITEMS.filter((s) => s.kind === 'vehicle');
  assert.equal(vehicleShopItems.length, 12);

  const profile = normalizeProfile({
    xp: 20_000, // 5 000 + 400 = 5 400 BW pour acheter voitures & motos
    bwBonus: 0,
    weapon: 'ar',
  });
  const startWallet = wallet(profile);
  const rCar = purchase(profile, 'vehicle-sentinel-gt');
  const rMoto = purchase(profile, 'vehicle-moto-viper');
  assert.equal(rCar.ok, true);
  assert.equal(rMoto.ok, true);
  assert.ok(wallet(profile) < startWallet);

  const owned = ownedVehicles(profile.collection);
  assert.deepEqual(owned.sort(), ['citadine', 'moto_viper', 'sentinel_gt']);

  // Affectation du véhicule personnel et des 2 emplacements physiques du garage
  assert.equal(setPersonalVehicleChoice(profile, 'moto_viper'), true);
  assert.equal(setPersonalVehicleChoice(profile, 'solaris_x'), false, 'Impossible de choisir un véhicule non possédé');
  assert.equal(assignGarageSlot(profile, 0, 'sentinel_gt'), true);
  assert.equal(assignGarageSlot(profile, 1, 'moto_viper'), true);
  assert.equal(assignGarageSlot(profile, 0, 'solaris_x'), false);

  const normalizedSlots = normalizeGarageSlots(
    ['sentinel_gt', 'moto_viper'],
    owned,
    'moto_viper'
  );
  assert.deepEqual(normalizedSlots, ['sentinel_gt', 'moto_viper']);
  assert.equal(personalVehicleById('moto_viper').category, 'motorcycle');

  // Persistance BlackWorldSave
  const saved = normalizeBlackWorldSave(
    {
      ...profile.blackworld,
      personalVehicle: 'moto_viper',
      garageSlots: ['sentinel_gt', 'moto_viper'],
      garageDoorOpen: false,
      timeMode: "night", // ancien champ : doit être ignoré
      mailboxClaimed: ['mail-welcome-owl'],
      bankHistory: [{ label: 'Test', delta: -650, at: 1000 }],
      houseLights: { salon: false, garage: true },
      vehicleColors: { moto_viper: 0xc93b32 },
    },
    profile.collection
  );
  assert.equal(saved.personalVehicle, 'moto_viper');
  assert.deepEqual(saved.garageSlots, ['sentinel_gt', 'moto_viper']);
  assert.equal(saved.garageDoorOpen, false);
  assert.equal('timeMode' in saved, false, 'Le mode horaire manuel est retiré des sauvegardes');
  assert.deepEqual(saved.mailboxClaimed, ['mail-welcome-owl']);
  assert.equal(saved.bankHistory?.length, 1);
  assert.equal(saved.houseLights?.salon, false);
  assert.equal(saved.vehicleColors?.moto_viper, 0xc93b32);
});

test('Horloge réelle : cycle jour/nuit astronomique selon l’heure locale et la saison (France)', () => {
  // Les dates sont construites en heure locale de la machine de test.
  const winterNight = new Date(2026, 11, 2, 23, 0, 0);
  const winterSixAm = new Date(2026, 11, 2, 6, 0, 0);
  const winterNoon = new Date(2026, 11, 2, 13, 0, 0);
  const summerNoon = new Date(2026, 5, 21, 14, 0, 0);
  const summerMidnight = new Date(2026, 5, 21, 1, 30, 0);

  assert.ok(Math.abs(realTimeDayFactor(winterNight) - NIGHT_DAY_FACTOR) < 0.005, '23 h en hiver : pleine nuit');
  assert.equal(worldPhaseLabel(winterNight), 'NUIT');
  assert.ok(realTimeDayFactor(summerMidnight) < 0.2);
  assert.ok(realTimeDayFactor(winterNoon) > 0.85, 'Midi en hiver : plein jour');
  assert.ok(realTimeDayFactor(summerNoon) > realTimeDayFactor(winterNoon), 'Le soleil d’été est plus haut');
  assert.equal(worldPhaseLabel(summerNoon), 'JOUR');

  const tz = -winterNoon.getTimezoneOffset() / 60;
  if (tz === 1) {
    // Machine en heure de Paris : horaires réalistes attendus.
    const winter = solarTimes(winterSixAm);
    assert.ok(winter.sunrise > 8 && winter.sunrise < 8.75, `Lever hivernal ~8 h 30, obtenu ${formatHours(winter.sunrise)}`);
    assert.ok(winter.sunset > 16.75 && winter.sunset < 17.5, `Coucher hivernal ~17 h, obtenu ${formatHours(winter.sunset)}`);
    const summer = solarTimes(summerNoon);
    assert.ok(summer.sunrise > 5.75 && summer.sunrise < 6.75, `Lever estival ~6 h, obtenu ${formatHours(summer.sunrise)}`);
    assert.ok(summer.sunset > 21.5 && summer.sunset < 22.4, `Coucher estival ~22 h, obtenu ${formatHours(summer.sunset)}`);
    assert.equal(worldPhaseLabel(winterSixAm), 'NUIT', '6 h en décembre : il fait encore nuit');
  }

  // Aube et crépuscule encadrent bien le lever et le coucher, quel que soit le fuseau.
  const t = solarTimes(summerNoon);
  assert.ok(t.dawn < t.sunrise && t.sunrise < t.solarNoon && t.solarNoon < t.sunset && t.sunset < t.dusk);
  const mid = (a: number) => new Date(2026, 5, 21, Math.floor(a), Math.round((a % 1) * 60), 0);
  assert.equal(worldPhaseLabel(mid((t.dawn + t.sunrise) / 2)), 'AUBE');
  assert.equal(worldPhaseLabel(mid((t.sunset + t.dusk) / 2)), 'CRÉPUSCULE');

  assert.equal(formatHours(8.5), '08:30');
  const clk = formatRealWorldClock(winterNoon);
  assert.equal(clk.shortTime, '13:00');
  assert.equal(clk.time, '13:00:00');
  assert.ok(clk.dayName.length >= 4 && clk.dateLabel.includes('2026'));
});

test('Portes vitrées de la villa (entrée + balcon), interrupteurs 11 zones & places assises', () => {
  const city = getBlackowlCity();
  const specs = buildBuildingDoorSpecs(city.buildings);
  const frontDoor = specs.find((s) => s.id === `door-${PLAYER_HOUSE_ID}`);
  const balconyDoor = specs.find((s) => s.id === `door-${PLAYER_HOUSE_ID}-balcon`);
  assert.ok(frontDoor && frontDoor.style === 'villa_glass', 'La villa doit disposer d’une porte d’entrée vitrée interactive');
  assert.ok(balconyDoor && balconyDoor.y === HOUSE_UPPER_Y && balconyDoor.style === 'villa_glass', 'Le balcon du 1er étage doit disposer de sa porte-fenêtre');

  const doors = new BuildingDoorSystem(city.buildings);
  const frontIdx = specs.indexOf(frontDoor);
  const balconyIdx = specs.indexOf(balconyDoor);
  assert.equal(doors.getColliders()[frontIdx].solid, true);
  assert.equal(doors.getColliders()[balconyIdx].solid, true);
  const promptRdc = doors.nearestDoor({ x: frontDoor.x, y: 0.08, z: frontDoor.z + 1.0 });
  const promptUpper = doors.nearestDoor({ x: balconyDoor.x, y: HOUSE_UPPER_Y, z: balconyDoor.z + 1.0 });
  assert.equal(promptRdc?.id, frontDoor.id);
  assert.equal(promptUpper?.id, balconyDoor.id);
  assert.equal(doors.nearestDoor({ x: frontDoor.x, y: HOUSE_UPPER_Y, z: frontDoor.z + 1.0 })?.id, balconyDoor.id);
  assert.equal(doors.toggleDoor(frontDoor.id)?.open, true);
  for (let i = 0; i < 30; i++) doors.update(0.05, { x: frontDoor.x, y: 0.08, z: frontDoor.z + 1.0 });
  assert.equal(doors.getColliders()[frontIdx].solid, false);

  assert.equal(HOUSE_WALL_SWITCHES.length, HOUSE_ROOMS.length, 'Chaque pièce + extérieur possède son interrupteur mural');
  assert.ok(city.seats.some((s) => s.id.startsWith('seat-villa-sofa-')), 'Le canapé du salon est praticable');
  assert.ok(city.seats.some((s) => s.id.startsWith('seat-villa-bureau-')), 'Le fauteuil de bureau est praticable');
  assert.ok(RADIO_STATIONS.length === 4 && PHONE_CONTACTS.length >= 4);
  assert.equal(roomAtHousePosition(PLAYER_HOUSE_LOT.garageSpawn)?.id, 'garage');

  const physics = new PlayerHousePhysicsWorld();
  const rig = new PlayerHouseDynamicRig();
  rig.syncPhysicsProps(physics.props);
  const lights = defaultHouseLights();
  lights.garage = false;
  rig.update(0.016, { lights, garageDoorOpen: true, hasUnreadMail: true, tvOn: true, pcOn: true, nightFactor: 0.85 }, PLAYER_HOUSE_LOT.garageSpawn);
  rig.dispose();
});

test('Physique villa : surfaces escalier/balcon, collisions prop↔prop et véhicules du garage', () => {
  const surfaces = getPlayerHouseSupportSurfaces();
  assert.ok(surfaces.some((s) => s.id === 'floor-balcony' && s.topY === HOUSE_UPPER_Y));
  assert.ok(surfaces.filter((s) => s.topY > HOUSE_GROUND_Y && s.topY < HOUSE_UPPER_Y).length >= 15, 'Les marches d’escalier supportent les objets');

  const physics = new PlayerHousePhysicsWorld();
  const a = physics.props[0];
  const b = physics.props[1];
  a.x = 78.0;
  a.y = 0.08;
  a.z = 87.5;
  a.vx = 4;
  a.vz = 0;
  b.x = 78.0 + a.radius + b.radius - 0.04;
  b.y = 0.08;
  b.z = 87.5;
  b.vx = 0;
  b.vz = 0;
  physics.step(0.016, { x: 87.5, y: 0.08, z: 89.2 }, { vx: 0, vz: 0 }, 0, true);
  assert.ok(b.vx > 0, 'Les objets se transmettent l’impulsion en collision prop↔prop');

  // Rebond contre un véhicule garé au garage (extraDynamicBoxes OBB)
  const garageProp = physics.props.find((pr) => pr.room === 'garage')!;
  garageProp.x = 93.7;
  garageProp.y = 0.25;
  garageProp.z = 88.6;
  garageProp.vx = 0;
  garageProp.vz = -5;
  physics.step(0.016, { x: 95.9, y: 0.08, z: 90.2 }, { vx: 0, vz: 0 }, 0, true, [
    { x: 93.7, y: 0.08, z: 86.4, w: 2.0, d: 4.4, h: 1.5, obb: true, rotY: 0 },
  ]);
  assert.ok(garageProp.vz >= 0, 'Un objet lancé vers un véhicule garé rebondit sans traverser la carrosserie');
});

test('Routage GPS strict vers la villa : aucune coupe à travers clôtures ou murs', () => {
  const city = getBlackowlCity();
  const nav = new WorldNavigation(city.navNodes);
  const dest = PLAYER_HOUSE_LOT.drivewayDelivery;
  for (const from of [
    { x: 87.5, z: 58 }, // Nord derrière la villa
    { x: 114.0, z: 95 }, // Est devant la clôture latérale
    { x: 66.0, z: 95 }, // Ouest devant la clôture latérale
  ]) {
    const route = nav.path(from, dest, city.map.props);
    assert.ok(route.length >= 2, 'Le chemin depuis l’extérieur passe par les trottoirs');
    let prev = from;
    for (const pt of route) {
      assert.equal(
        crossesPlayerHousePerimeter(prev.x, prev.z, pt.x, pt.z),
        false,
        `Segment interdit (${prev.x.toFixed(1)},${prev.z.toFixed(1)})->(${pt.x.toFixed(1)},${pt.z.toFixed(1)})`
      );
      prev = pt;
    }
  }
});

test('Escalier de la villa : mains courantes inclinées selon rx et posées au-dessus des potelets noirs', () => {
  const stairBoxes = getPlayerHouseStructureBoxes().filter((b) => b.role === 'stair');
  assert.equal(stairBoxes.length, HOUSE_STAIR_SPEC.steps);

  const railingSpec = getPlayerHouseStairRailingSpec();
  assert.equal(railingSpec.length, 2);

  for (const side of railingSpec) {
    assert.ok(side.rail.rx > 0.45 && side.rail.rx < 0.5, 'La main courante suit la pente de l’escalier autour de X');
    assert.ok(side.rail.yEnd > side.rail.yStart + 3.0, 'La main courante monte du Sud vers le Nord');
    assert.equal(side.posts.length, 5);
    const slope = HOUSE_FLOOR_HEIGHT / (HOUSE_STAIR_SPEC.zStart - HOUSE_STAIR_SPEC.zEnd);
    const railHalfV = side.rail.h / 2 / Math.cos(side.rail.rx);

    for (const post of side.posts) {
      assert.ok(post.bottomY < post.stepTopY && post.bottomY >= post.stepTopY - 0.03, 'Chaque potelet noir repose sur sa marche');
      const railCenterAtPost = side.rail.y + (side.rail.z - post.z) * slope;
      const railUnderAtPost = railCenterAtPost - railHalfV;
      const railTopAtPost = railCenterAtPost + railHalfV;
      assert.ok(post.topY > railUnderAtPost, 'Chaque potelet rejoint la sous-face de la main courante sans vide');
      assert.ok(post.topY < railCenterAtPost && post.topY < railTopAtPost - 0.03, 'Aucun potelet ne dépasse au-dessus de la barre marron');
    }
  }

  // Vérification directe des sommets 3D générés dans Batch par renderPlayerHouseMeshes
  const city = getBlackowlCity();
  const villa = city.buildings.find((b) => b.id === PLAYER_HOUSE_ID)!;
  const dummyStd = new T.MeshStandardMaterial({ color: 0xcccccc });
  const dummyGlass = new T.MeshPhysicalMaterial({ color: 0x88bbee, transparent: true, opacity: 0.5 });
  const mats: BuildingMaterials = {
    getWall: () => dummyStd,
    getFloor: () => dummyStd,
    getAccent: () => dummyStd,
    getAwning: () => dummyStd,
    glass: dummyGlass,
    storefrontGlass: dummyGlass,
    steel: dummyStd,
    trim: dummyStd,
    plinth: dummyStd,
    wood: dummyStd,
    cinemaScreen: dummyStd,
    setNightFactor: () => {},
    setWindowOccupancy: () => {},
    setWeathering: () => {},
    dispose: () => {},
  };

  const lod0 = new Batch();
  const lod1 = new Batch();
  renderPlayerHouseMeshes(villa, lod0, lod1, mats);

  const bboxOf = (g: T.BufferGeometry) => {
    g.computeBoundingBox();
    return g.boundingBox!;
  };

  const woodGeos: T.BufferGeometry[] = [];
  const darkMetalGeos: T.BufferGeometry[] = [];
  for (const [mat, list] of lod0.entries) {
    const colorHex = (mat as T.MeshStandardMaterial).color?.getHex?.();
    if (colorHex === 0x8e6442) woodGeos.push(...list);
    if (colorHex === 0x252c31) darkMetalGeos.push(...list);
  }

  for (const side of railingSpec) {
    const railGeo = woodGeos.find((g) => {
      const box = bboxOf(g);
      return (
        Math.abs((box.min.x + box.max.x) / 2 - side.x) < 0.01 &&
        box.max.z - box.min.z > 6.0 &&
        box.min.z >= HOUSE_STAIR_SPEC.zEnd &&
        box.max.z <= HOUSE_STAIR_SPEC.zStart
      );
    });
    assert.ok(railGeo, `Main courante marron attendue à x=${side.x}`);
    const railBox = bboxOf(railGeo);
    assert.ok(railBox.max.x - railBox.min.x < 0.08, `La barre marron ne doit pas partir de travers en X (${(railBox.max.x - railBox.min.x).toFixed(3)}m)`);
    assert.ok(railBox.max.y - railBox.min.y > 3.4, `La barre marron doit être inclinée sur toute la hauteur de l’escalier (${(railBox.max.y - railBox.min.y).toFixed(2)}m)`);

    // Vérifie le profil réel (Y min / Y max) de la barre marron à chaque Z de potelet noir
    const pos = railGeo.getAttribute('position') as T.BufferAttribute;
    const vertices: { y: number; z: number }[] = [];
    for (let i = 0; i < pos.count; i++) {
      vertices.push({ y: pos.getY(i), z: pos.getZ(i) });
    }
    const southPts = vertices.filter((v) => v.z > 83.2);
    const northPts = vertices.filter((v) => v.z < 76.6);
    assert.ok(southPts.length > 0 && northPts.length > 0);
    const southAvgY = southPts.reduce((s, v) => s + v.y, 0) / southPts.length;
    const northAvgY = northPts.reduce((s, v) => s + v.y, 0) / northPts.length;
    assert.ok(southAvgY < 1.2 && northAvgY > 4.4, `Pente attendue bas->haut (sud=${southAvgY.toFixed(2)}, nord=${northAvgY.toFixed(2)})`);

    const sidePosts = darkMetalGeos.filter((g) => {
      const box = bboxOf(g);
      return (
        Math.abs((box.min.x + box.max.x) / 2 - side.x) < 0.01 &&
        box.max.x - box.min.x < 0.06 &&
        box.max.z - box.min.z < 0.06 &&
        box.max.y - box.min.y > 0.7 &&
        box.max.y - box.min.y < 1.1 &&
        box.min.z >= HOUSE_STAIR_SPEC.zEnd &&
        box.max.z <= HOUSE_STAIR_SPEC.zStart
      );
    });
    assert.equal(sidePosts.length, 5, `5 potelets noirs attendus côté x=${side.x}`);

    for (const pg of sidePosts) {
      const pBox = bboxOf(pg);
      const pz = (pBox.min.z + pBox.max.z) / 2;
      const railYAtPz = side.rail.y + (side.rail.z - pz) * (HOUSE_FLOOR_HEIGHT / (HOUSE_STAIR_SPEC.zStart - HOUSE_STAIR_SPEC.zEnd));
      const railHalfV = side.rail.h / 2 / Math.cos(side.rail.rx);
      assert.ok(
        pBox.max.y > railYAtPz - railHalfV && pBox.max.y < railYAtPz + railHalfV - 0.03,
        `Le potelet à z=${pz.toFixed(2)} (sommet=${pBox.max.y.toFixed(3)}) doit toucher le dessous de la barre marron (${(railYAtPz - railHalfV).toFixed(3)}..${(railYAtPz + railHalfV).toFixed(3)})`
      );
    }
  }

  for (const list of lod0.entries.values()) for (const g of list) g.dispose();
  for (const list of lod1.entries.values()) for (const g of list) g.dispose();
  dummyStd.dispose();
  dummyGlass.dispose();
});

test('Villa : miroirs opaques hors fenêtres, tableaux hors ouvertures, TV ancrée & rembarde d’escalier infranchissable', () => {
  const colliders = buildPlayerHouseColliders();
  const solidColliders = colliders.filter((p) => p.solid !== false);

  // 1. La rembarde des deux côtés de l'escalier bloque personnage, objets et tirs (pas de traversée possible)
  for (let s = 2; s <= 17; s += 3) {
    const stepZ = HOUSE_STAIR_SPEC.zStart - (s + 0.5) * ((HOUSE_STAIR_SPEC.zStart - HOUSE_STAIR_SPEC.zEnd) / HOUSE_STAIR_SPEC.steps);
    const stepY = ((s + 1) * HOUSE_FLOOR_HEIGHT) / HOUSE_STAIR_SPEC.steps;
    assert.equal(circleBlocked({ x: 86.25, z: stepZ }, 0.36, solidColliders, stepY, 1.63), true, `La rampe gauche doit bloquer à la marche ${s}`);
    assert.equal(circleBlocked({ x: 88.75, z: stepZ }, 0.36, solidColliders, stepY, 1.63), true, `La rampe droite doit bloquer à la marche ${s}`);

    // Balistique : un tir latéral à hauteur de garde-corps frappe la rampe sans traverser vers l'extérieur de l'escalier
    const dummyActor = {
      id: 0,
      team: 'ally',
      alive: true,
      crouch: false,
      x: 87.5,
      y: stepY,
      z: stepZ,
      yaw: 0,
      pitch: 0,
      protectedTime: 0,
      weapon: { range: 80 },
    } as unknown as Parameters<typeof traceShot>[2];
    const hitLeft = traceShot({ x: 87.4, y: stepY + 0.52, z: stepZ }, { x: -1, y: 0, z: 0 }, dummyActor, [], solidColliders, 20);
    assert.equal(hitLeft.box?.kind, 'railing', `Un tir à travers la rampe gauche marche ${s} doit être bloqué`);
    assert.ok(hitLeft.nearest < 1.35);
    const hitRight = traceShot({ x: 87.6, y: stepY + 0.52, z: stepZ }, { x: 1, y: 0, z: 0 }, dummyActor, [], solidColliders, 20);
    assert.equal(hitRight.box?.kind, 'railing', `Un tir à travers la rampe droite marche ${s} doit être bloqué`);
    assert.ok(hitRight.nearest < 1.35);
  }

  // Un objet lancé latéralement depuis l'escalier rebondit contre la rembarde
  const physics = new PlayerHousePhysicsWorld();
  const ball = physics.props.find((pr) => pr.id === 'hp-ball-sport')!;
  ball.x = 86.9;
  ball.y = 2.05;
  ball.z = 79.9;
  ball.vx = -6.0;
  ball.vy = 0;
  ball.vz = 0;
  physics.step(0.08, { x: 87.5, y: 1.8, z: 80.0 }, { vx: 0, vz: 0 }, 0, true);
  assert.ok(ball.x > 86.25, `L’objet lancé contre la rampe ne doit pas traverser (x=${ball.x.toFixed(2)})`);

  // 2. Écrans, tableaux et miroirs : aucun chevauchement avec baies vitrées ni porte du Bureau, miroirs strictement opaques
  const city = getBlackowlCity();
  const villa = city.buildings.find((b) => b.id === PLAYER_HOUSE_ID)!;
  const dummyStd = new T.MeshStandardMaterial({ color: 0xcccccc });
  const dummyGlass = new T.MeshPhysicalMaterial({ color: 0x88bbee, transparent: true, opacity: 0.5 });
  const mats: BuildingMaterials = {
    getWall: () => dummyStd,
    getFloor: () => dummyStd,
    getAccent: () => dummyStd,
    getAwning: () => dummyStd,
    glass: dummyGlass,
    storefrontGlass: dummyGlass,
    steel: dummyStd,
    trim: dummyStd,
    plinth: dummyStd,
    wood: dummyStd,
    cinemaScreen: dummyStd,
    setNightFactor: () => {},
    setWindowOccupancy: () => {},
    setWeathering: () => {},
    dispose: () => {},
  };

  const lod0 = new Batch();
  const lod1 = new Batch();
  renderPlayerHouseMeshes(villa, lod0, lod1, mats);

  const bboxOf = (g: T.BufferGeometry) => {
    g.computeBoundingBox();
    return g.boundingBox!;
  };

  const windows = getPlayerHouseGlassPanels();
  const artColorGeos: T.BufferGeometry[] = [];
  const mirrorGeos: T.BufferGeometry[] = [];
  for (const [mat, list] of lod0.entries) {
    const std = mat as T.MeshStandardMaterial;
    const hex = std.color?.getHex?.();
    if (hex === 0x3b7a8c || hex === 0x52889c || hex === 0xc78952) {
      artColorGeos.push(...list);
    }
    if (hex === 0xd4e2e8) {
      assert.equal(std.transparent, false, 'Les miroirs de la villa ne doivent jamais être transparents');
      mirrorGeos.push(...list);
    }
  }
  assert.equal(mirrorGeos.length, 3, 'Les 3 miroirs opaques (Hall, Salle de bain, Dressing) doivent exister');

  for (const g of [...artColorGeos, ...mirrorGeos]) {
    const b = bboxOf(g);
    const insideBureauDoor = b.max.x > 86.25 && b.min.x < 88.75 && b.max.z > 86.4 && b.min.z < 87.0 && b.min.y >= HOUSE_UPPER_Y;
    assert.equal(insideBureauDoor, false, 'Aucun cadre ou miroir ne doit flotter dans l’ouverture de porte du Bureau');

    for (const w of windows) {
      const overlapsWindow =
        b.max.x > w.x - w.w / 2 - 0.05 &&
        b.min.x < w.x + w.w / 2 + 0.05 &&
        b.max.z > w.z - w.d / 2 - 0.18 &&
        b.min.z < w.z + w.d / 2 + 0.18 &&
        b.max.y > w.y &&
        b.min.y < w.y + w.h;
      assert.equal(overlapsWindow, false, `Aucun tableau ou miroir ne doit recouvrir la baie vitrée ${w.id}`);
    }
  }

  // La TV du salon dispose d'un collider plein derrière elle (impossible à traverser)
  assert.equal(circleBlocked({ x: 78.3, z: 83.34 }, 0.35, solidColliders, 1.2, 1.5), true);

  for (const list of lod0.entries.values()) for (const g of list) g.dispose();
  for (const list of lod1.entries.values()) for (const g of list) g.dispose();
  dummyStd.dispose();
  dummyGlass.dispose();
});
