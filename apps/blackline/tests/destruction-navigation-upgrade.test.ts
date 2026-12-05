import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { getBlackowlCity } from '../src/blackworld/city-generator.ts';
import { BuildingDoorSystem } from '../src/blackworld/building-doors.ts';
import { GlassPanelSystem } from '../src/blackworld/glass-panels.ts';
import {
  buildPlayerHouseColliders,
  getPlayerHouseGlassPanels,
  PLAYER_HOUSE_ID,
  PLAYER_HOUSE_LOT,
} from '../src/blackworld/player-house-layout.ts';
import { PlayerHousePhysicsWorld, housePropFragility } from '../src/blackworld/player-house-physics.ts';
import {
  rayPassesThroughBrokenCabin,
  raycastVehicleParts,
  VehicleNightLightPool,
  vehicleSubHitboxes,
  type VehicleDamageMask,
  type VehiclePoseLike,
} from '../src/blackworld/vehicle-destructibles.ts';
import { circleBlocked, rayBox } from '../src/math.ts';
import { nearBoxes, rayBoxes } from '../src/spatial.ts';
import { resolvePhoneArrowNavigation, type PhoneNavCandidate, type PhoneNavViewport } from '../src/ui/phone-nav.ts';

test('porte de garage de la Villa : indexation dynamique, blocage fermé et passage ouvert', () => {
  const houseProps = buildPlayerHouseColliders();
  const filler = Array.from({ length: 90 }, (_, i) => ({
    kind: 'wall' as const,
    x: -300 - i * 3,
    z: -300,
    w: 1,
    d: 1,
    h: 2,
    solid: true,
  }));
  const allProps = [...filler, ...houseProps];
  const door = houseProps.find((p) => p.kind === 'garage_door' && p.buildingId === PLAYER_HOUSE_ID);
  assert.ok(door, 'La porte de garage doit être présente');
  assert.equal(door.dynamic, true);

  // Même si la porte démarre ouverte (`solid: false`), `nearBoxes` et `rayBoxes` l'indexent
  const probe = { x: door.x, z: door.z - 0.5 };
  assert.ok(nearBoxes(allProps, probe, 2).includes(door));

  // Fermeture de la porte : bloque immédiatement le joueur, les tirs et la physique d'intérieur
  door.solid = true;
  door.y = 0;
  door.h = PLAYER_HOUSE_LOT.garageDoorHeight;

  const activeBoxes = nearBoxes(allProps, { x: door.x, z: door.z }, 2);
  assert.equal(circleBlocked({ x: door.x, z: door.z }, 0.36, activeBoxes, 0, 1.63), true);
  assert.ok(rayBox({ x: door.x, y: 1.2, z: door.z + 3 }, { x: 0, y: 0, z: -1 }, door, 10) !== null);
  assert.ok(rayBoxes(allProps, { x: door.x, y: 1.2, z: door.z + 3 }, { x: 0, y: 0, z: -1 }, 10).includes(door));

  // Un objet lancé contre la porte fermée rebondit sans sortir vers l'allée
  const phys = new PlayerHousePhysicsWorld();
  const ball = phys.props.find((p) => p.room === 'garage') ?? phys.props[0];
  ball.x = door.x;
  ball.y = 0.5;
  ball.z = door.z - 0.35;
  ball.vx = 0;
  ball.vy = 0;
  ball.vz = 6.0;
  for (let i = 0; i < 8; i++) {
    phys.step(1 / 60, { x: 80, y: 0, z: 80 }, { vx: 0, vz: 0 }, 0, false);
  }
  assert.ok(ball.z <= door.z, `L'objet ne doit pas traverser la porte fermée (z=${ball.z})`);

  // Réouverture : libère immédiatement le passage
  door.solid = false;
  assert.equal(circleBlocked({ x: door.x, z: door.z }, 0.36, activeBoxes, 0, 1.63), false);
});

test('balcons noVault, bris des vitres ville vs persistance Villa et portes vitrées', () => {
  const city = getBlackowlCity();
  const balconyBuilding = city.buildings.find((b) => b.hasBalconies && b.floors >= 2 && b.id !== PLAYER_HOUSE_ID);
  assert.ok(balconyBuilding, 'Un bâtiment avec balcons doit exister');

  const bProps = city.map.props.filter((p) => p.buildingId === balconyBuilding.id);
  const slabs = bProps.filter((p) => p.kind === 'balcony');
  const railings = bProps.filter((p) => p.kind === 'railing');
  assert.ok(slabs.length >= 1 && slabs.every((s) => s.topWalkable === true));
  assert.ok(railings.length >= 3 && railings.every((r) => r.noVault === true));

  const glassSystem = new GlassPanelSystem(city);
  let glassSounds = 0;
  let burstCalls = 0;
  let villaShardCalls = 0;
  const fx = {
    impact() {},
    shatterBurst() {
      burstCalls++;
    },
    addVillaFloorShards() {
      villaShardCalls++;
    },
  };
  const audio = {
    shatterGlass() {
      glassSounds++;
    },
  };

  // Vitre urbaine classique : intacte puis brisée -> solid=false, passBullets=true, noVault=false
  const cityPanel = glassSystem.panels.find((p) => !p.isVilla && !p.isArmored);
  assert.ok(cityPanel, 'Vitre urbaine attendue');
  assert.equal(cityPanel.prop.solid, true);
  assert.equal(cityPanel.prop.passBullets, false);
  assert.equal(cityPanel.prop.noVault, true);

  glassSystem.hitBox(
    cityPanel.prop,
    { x: cityPanel.prop.x, y: (cityPanel.prop.y ?? 0) + 1.2, z: cityPanel.prop.z },
    { x: 0, y: 0, z: -1 },
    25,
    fx,
    audio,
    { x: cityPanel.prop.x, y: 0, z: cityPanel.prop.z + 3 }
  );
  assert.equal(cityPanel.state, 'shattered');
  assert.equal(cityPanel.prop.solid, false);
  assert.equal(cityPanel.prop.passBullets, true);
  assert.equal(cityPanel.prop.noVault, false);
  assert.equal(glassSounds, 1);
  assert.equal(burstCalls, 1);
  // Les garde-corps de balcon gardent bien `noVault: true`
  assert.ok(railings.every((r) => r.noVault === true));

  // Vitre de la Villa : persiste brisée même loin et longtemps jusqu'à réparation explicite
  const villaPanel = glassSystem.panels.find((p) => p.isVilla);
  assert.ok(villaPanel && getPlayerHouseGlassPanels().length > 0);
  glassSystem.hitBox(
    villaPanel.prop,
    { x: villaPanel.prop.x, y: (villaPanel.prop.y ?? 0) + 0.8, z: villaPanel.prop.z },
    { x: 0, y: 0, z: -1 },
    25,
    fx,
    audio,
    { x: villaPanel.prop.x, y: 0, z: villaPanel.prop.z + 2 }
  );
  assert.equal(villaPanel.state, 'shattered');
  assert.equal(glassSystem.villaBrokenCount, 1);
  assert.equal(villaShardCalls, 1);

  // Après 200 s loin : la vitre publique se répare, la vitre de la Villa reste cassée !
  glassSystem.update(200, { x: -400, y: 0, z: -400 });
  assert.equal(cityPanel.state, 'intact');
  assert.equal(cityPanel.prop.solid, true);
  assert.equal(villaPanel.state, 'shattered');
  assert.equal(glassSystem.villaBrokenCount, 1);

  // Réparation explicite de la Villa (« Ranger / Réparer la Villa »)
  const repaired = glassSystem.repairBuilding(PLAYER_HOUSE_ID);
  assert.equal(repaired, 1);
  assert.equal(villaPanel.state, 'intact');
  assert.equal(villaPanel.prop.solid, true);
  assert.equal(villaPanel.prop.passBullets, false);
  glassSystem.dispose();

  // Portes vitrées : arrêtent d'abord les balles puis se brisent et se réparent avec la Villa
  const doorSys = new BuildingDoorSystem(city.buildings);
  const villaDoor = doorSys.doors.find((d) => d.spec.buildingId === PLAYER_HOUSE_ID && d.spec.style === 'villa_glass');
  assert.ok(villaDoor && villaDoor.hasBreakableGlass);
  assert.equal(villaDoor.box.passBullets, false);
  const shattered = doorSys.shatterDoorByBox(
    villaDoor.box,
    { x: villaDoor.box.x, y: 1.2, z: villaDoor.box.z },
    { x: 0, y: 0, z: -1 },
    fx,
    audio
  );
  assert.equal(shattered, true);
  assert.equal(villaDoor.box.passBullets, true);
  assert.equal(doorSys.repairBuildingDoors(PLAYER_HOUSE_ID), 1);
  assert.equal(villaDoor.box.passBullets, false);
  doorSys.dispose();
});

test('vaisselle et objets fragiles de la Villa se cassent, persistent puis reviennent à la réparation', () => {
  const shatteredEvents: string[] = [];
  const phys = new PlayerHousePhysicsWorld(undefined, (prop, mat) => {
    shatteredEvents.push(`${prop.kind}:${mat}`);
  });
  const plate = phys.props.find((p) => p.kind === 'plate');
  const bottle = phys.props.find((p) => p.kind === 'bottle');
  const pot = phys.props.find((p) => p.kind === 'pot');
  assert.ok(plate && bottle && pot);
  assert.equal(housePropFragility('plate'), 'ceramic');
  assert.equal(housePropFragility('bottle'), 'glass');
  assert.equal(housePropFragility('pot'), 'terracotta');

  // Tir balistique sur l'assiette
  const shotHit = phys.raycastShot(
    { x: plate.x, y: plate.y + 0.04, z: plate.z + 0.35 },
    { x: 0, y: 0, z: -1 },
    1.5
  );
  assert.ok(shotHit && shotHit.prop.id === plate.id);
  const res = phys.applyShotHit(shotHit, { x: 0, y: 0, z: -1 });
  assert.equal(res.brokenMat, 'ceramic');
  assert.equal(plate.broken, true);
  assert.equal(phys.brokenCount, 1);

  // Lancer fort d'une bouteille en verre contre le sol/mobilier -> bris mécanique réaliste
  phys.toggleGrab(bottle.id, 0);
  bottle.x = 78;
  bottle.y = 1.9;
  bottle.z = 85;
  phys.releaseHeld(0, 8.5);
  for (let i = 0; i < 60 && !bottle.broken; i++) {
    phys.step(1 / 60, { x: 80, y: 0, z: 80 }, { vx: 0, vz: 0 }, 0, true);
  }
  assert.equal(bottle.broken, true);
  assert.equal(phys.brokenCount, 2);
  assert.ok(shatteredEvents.includes('plate:ceramic'));
  assert.ok(shatteredEvents.includes('bottle:glass'));

  // Persistance sans auto-réparation
  for (let i = 0; i < 30; i++) {
    phys.step(0.05, { x: 80, y: 0, z: 80 }, { vx: 0, vz: 0 }, 0, true);
  }
  assert.equal(phys.brokenCount, 2);

  // « Ranger / Réparer la Villa » remet tout intact en place
  phys.resetAll();
  assert.equal(phys.brokenCount, 0);
  assert.equal(phys.props.every((p) => !p.broken), true);
});

test('véhicules : hitboxes séparées G/D, faisceaux nocturnes asymétriques et traversée cabine vitrée brisée', () => {
  const hitboxes = vehicleSubHitboxes('sedan');
  const ids = new Set(hitboxes.map((h) => h.part));
  for (const required of ['windshield', 'rearWindow', 'sideGlassL', 'sideGlassR', 'headlightL', 'headlightR', 'taillightL', 'taillightR'] as const) {
    assert.ok(ids.has(required), `Sous-hitbox manquante : ${required}`);
  }

  const pose: VehiclePoseLike = { x: 10, y: 0, z: 20, yaw: 0, variant: 'sedan' };
  const hlLeft = hitboxes.find((h) => h.part === 'headlightL')!;
  const hlRight = hitboxes.find((h) => h.part === 'headlightR')!;
  const ws = hitboxes.find((h) => h.part === 'windshield')!;
  const mask: VehicleDamageMask = {};

  // Tir précis sur le phare avant gauche
  const leftShot = raycastVehicleParts(
    { x: pose.x + hlLeft.x, y: hlLeft.y, z: pose.z + hlLeft.z + 4 },
    { x: 0, y: 0, z: -1 },
    pose,
    mask
  );
  assert.equal(leftShot?.part, 'headlightL');
  mask.headlightL = true;

  // Un second tir avant identique (jusqu'à la carrosserie avant, maxDist 5 m) ne retouche pas le phare déjà cassé,
  // tandis que le phare droit reste intact et ciblable indépendamment
  assert.equal(
    raycastVehicleParts(
      { x: pose.x + hlLeft.x, y: hlLeft.y, z: pose.z + hlLeft.z + 4 },
      { x: 0, y: 0, z: -1 },
      pose,
      mask,
      5
    ),
    null
  );
  const rightShot = raycastVehicleParts(
    { x: pose.x + hlRight.x, y: hlRight.y, z: pose.z + hlRight.z + 4 },
    { x: 0, y: 0, z: -1 },
    pose,
    mask
  );
  assert.equal(rightShot?.part, 'headlightR');

  // Pool de phares nocturnes : seul le cône gauche s'éteint, le phare droit éclaire encore
  const pool = new VehicleNightLightPool();
  pool.update(0.95, [
    {
      x: pose.x,
      y: 0,
      z: pose.z,
      yaw: 0,
      halfW: 0.9,
      halfL: 2.2,
      motorcycle: false,
      headlightLBroken: true,
      headlightRBroken: false,
      priority: 1,
    },
  ]);
  const slotGroup = pool.root.children[0] as T.Group;
  assert.equal(slotGroup.visible, true);
  // Ordre d'ajout dans VehicleNightLightPool : [leftCone, rightCone, leftSpotGround, rightSpotGround, spot, spotTarget]
  assert.equal(slotGroup.children[0].visible, false);
  assert.equal(slotGroup.children[1].visible, true);
  assert.equal(slotGroup.children[2].visible, false);
  assert.equal(slotGroup.children[3].visible, true);
  pool.dispose();

  // Traversée de cabine : bloquée tant que pare-brise intact, traversante au niveau vitré une fois brisé, toujours bloquée au bloc moteur
  const cabinHit = { x: pose.x, y: ws.y, z: pose.z + ws.z };
  assert.equal(rayPassesThroughBrokenCabin(cabinHit, { x: 0, y: 0, z: -1 }, pose, mask), null);
  mask.windshield = true;
  const exitPt = rayPassesThroughBrokenCabin(cabinHit, { x: 0, y: 0, z: -1 }, pose, mask);
  assert.ok(exitPt !== null && exitPt.z < pose.z - 2.2, 'La balle doit ressortir derrière la voiture');
  const engineHit = { x: pose.x, y: 0.55, z: pose.z + ws.z };
  assert.equal(rayPassesThroughBrokenCabin(engineHit, { x: 0, y: 0, z: -1 }, pose, mask), null);
});

test('smartphone OWL-OS : navigation clavier hybride flèches + défilement continu', () => {
  const viewport: PhoneNavViewport = {
    top: 100,
    bottom: 420,
    scrollTop: 0,
    scrollHeight: 900,
    clientHeight: 320,
  };
  const candidates: PhoneNavCandidate[] = [
    { key: 'hdr:back', left: 20, top: 60, width: 60, height: 28, inHeader: true },
    { key: 'grid:0', left: 20, top: 120, width: 80, height: 70, inGrid: true },
    { key: 'grid:1', left: 112, top: 120, width: 80, height: 70, inGrid: true },
    { key: 'grid:2', left: 20, top: 204, width: 80, height: 70, inGrid: true },
    { key: 'grid:3', left: 112, top: 204, width: 80, height: 70, inGrid: true },
    // Cible beaucoup plus bas (hors portée directe du viewport -> doit scroller en douceur d'abord)
    { key: 'btn:repair', left: 20, top: 760, width: 170, height: 40 },
  ];

  // Droite dans la grille -> tuile adjacente
  const stepRight = resolvePhoneArrowNavigation(candidates, 'grid:0', 'right', viewport);
  assert.equal(stepRight.nextKey, 'grid:1');
  assert.equal(stepRight.scrollDelta, 0);

  // Passage de fin de ligne droite vers ligne suivante dans la grille
  const wrapGrid = resolvePhoneArrowNavigation(candidates, 'grid:1', 'right', viewport);
  assert.equal(wrapGrid.nextKey, 'grid:2');

  // Bas depuis grid:0 -> grid:2 (cible proche directe)
  const stepDown = resolvePhoneArrowNavigation(candidates, 'grid:0', 'down', viewport);
  assert.equal(stepDown.nextKey, 'grid:2');

  // Bas depuis grid:2 alors que le prochain bouton est très bas -> défilement fluide d'abord
  const hybridScroll = resolvePhoneArrowNavigation(candidates, 'grid:2', 'down', viewport, 96);
  assert.equal(hybridScroll.nextKey, null);
  assert.equal(hybridScroll.scrollDelta, 96);

  // Haut depuis grid:0 en haut de scroll -> remonte dans le bouton retour de l'en-tête
  const toHeader = resolvePhoneArrowNavigation(candidates, 'grid:0', 'up', viewport);
  assert.equal(toHeader.nextKey, 'hdr:back');
});
