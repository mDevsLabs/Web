import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { createActor } from '../src/ai.ts';
import { actorBlocked, moveCharacter, resolveActorSeparation } from '../src/character-physics.ts';
import { getBlackowlCity } from '../src/blackworld/city-generator.ts';
import {
  buildPrelaidCars,
  buildPrelaidUrbanProps,
  buildRecreationColliders,
  getCityBlocks,
  vehicleFootprint,
} from '../src/blackworld/city-layout.ts';
import { circleBlocked, pointInBoxXZ, rayBox, visible } from '../src/math.ts';
import { computeGaitPose } from '../src/render/character-gait.ts';
import { combineCollisionBoxes } from '../src/spatial.ts';
import { normalizeSettings } from '../src/settings-normalize.ts';
import { supportHeight, verticalStep } from '../src/traversal.ts';
import { DEFAULT_SETTINGS, WEAPONS, type Box } from '../src/types.ts';
import { hudMarkup } from '../src/ui/hud-markup.ts';
import { createSoldier, disposeModel } from '../src/world.ts';

test('les collisions OBB, végétation dense et feuillage traversable par balles respectent leurs contrats', () => {
  const obbSculpture: Box = {
    kind: 'sculpture',
    x: 0,
    z: 0,
    w: 4.0,
    d: 1.0,
    h: 2.2,
    rotY: Math.PI / 4,
    obb: true,
  };
  // En repère Three.js (+rotY autour de Y), l'axe X local de w=4 tourne vers (+cos, -sin) = (+1, -1) :
  // { x: 1.2, z: -1.2 } est donc sur la diagonale principale (bloqué), { x: 1.8, z: 1.8 } est hors rectangle.
  assert.equal(pointInBoxXZ({ x: 1.2, z: -1.2 }, 0.2, obbSculpture), true);
  assert.equal(pointInBoxXZ({ x: 1.8, z: 1.8 }, 0.2, obbSculpture), false);

  const solidBush: Box = { kind: 'bush', x: 0, z: -5, w: 1.8, d: 1.8, h: 1.5 };
  const canopy: Box = { kind: 'tree', x: 0, z: -10, w: 4, d: 4, h: 6, y: 2.5, passBullets: true };
  assert.equal(circleBlocked({ x: 0, z: -5 }, 0.35, [solidBush], 0, 1.5), true);
  assert.equal(visible({ x: 0, y: 1.0, z: 0 }, { x: 0, y: 1.0, z: -12 }, [solidBush]), false);
  // Une canopée haute marquée passBullets laisse passer la ligne de vue / les tirs.
  assert.equal(visible({ x: 0, y: 3.5, z: 0 }, { x: 0, y: 3.5, z: -15 }, [canopy]), true);
  assert.equal(rayBox({ x: 0, y: 1.0, z: 0 }, { x: 0, y: 0, z: -1 }, solidBush, 20) !== null, true);
});

test('les véhicules variés (moto, camion, bus) ont des gabarits justes et un toit praticable', () => {
  const motoFoot = vehicleFootprint('motorcycle');
  const truckFoot = vehicleFootprint('truck');
  const busFoot = vehicleFootprint('bus');
  assert.ok(motoFoot.length < 2.6 && motoFoot.width < 1.2);
  assert.ok(busFoot.length > truckFoot.length && truckFoot.height > 2.4);

  const busBox: Box = {
    kind: 'bus',
    x: 0,
    z: 0,
    w: busFoot.width,
    d: busFoot.length,
    h: busFoot.height,
    topWalkable: true,
  };
  assert.equal(circleBlocked({ x: 0, z: 0 }, 0.35, [busBox], 0, 1.63), true);
  assert.equal(supportHeight({ x: 0, z: 0 }, busFoot.height + 0.02, [busBox]), busFoot.height);
  const stepOnRoof = verticalStep({ x: 0, y: busFoot.height + 0.02, z: 0 }, -3, false, 1 / 60, [busBox]);
  assert.equal(stepOnRoof.grounded, true);
  assert.equal(stepOnRoof.y, busFoot.height);

  const cars = buildPrelaidCars(25);
  const variants = new Set(cars.map(c => c.variant));
  assert.ok(variants.has('motorcycle'));
  assert.ok(variants.has('truck'));
  assert.ok(variants.has('bus'));

  const city = getBlackowlCity();
  const props = buildPrelaidUrbanProps(getCityBlocks(), city.buildings);
  const propKinds = new Set(props.map(p => p.kind));
  assert.ok(propKinds.has('hydrant'));
  assert.ok(propKinds.has('sign'));
  assert.ok(propKinds.has('terrace'));
  assert.ok(propKinds.has('construction'));

  assert.ok(buildRecreationColliders(undefined).length === 0);
});

test('la séparation dure entre personnages empêche tout chevauchement joueur/PNJ', () => {
  const player = createActor(0, 'J', 0, WEAPONS[0], true);
  const npc = createActor(1, 'PNJ', 1, WEAPONS[0], false);
  player.x = 0;
  player.z = 0;
  npc.x = 0.6;
  npc.z = 0;

  assert.equal(actorBlocked({ x: 0.2, y: 0, z: 0 }, 0.36, [player, npc], player), true);
  const moved = moveCharacter(player, 0.25, 0, 0.36, [], 100, 100, 1.63, true, [player, npc], player);
  assert.ok(Math.hypot(moved.x - npc.x, moved.z - npc.z) >= 0.35);

  npc.x = 0.2;
  const separated = resolveActorSeparation(player, [player, npc], player, [], 100, 100, 0.36, 0.38, 1.63);
  player.x = separated.x;
  player.z = separated.z;
  assert.ok(Math.hypot(player.x - npc.x, player.z - npc.z) >= 0.72 - 1e-6);

  const farWalls = Array.from({ length: 80 }, (_, i) => ({ kind: 'wall', x: 100 + i, z: 100, w: 2, d: 2, h: 3 }));
  const combined = combineCollisionBoxes(farWalls, [{ kind: 'car', x: 1, z: 1, w: 2, d: 4, h: 1.5 }], player, 10);
  assert.equal(combined.length, 1);
  assert.equal(combined[0].kind, 'car');
});

test('la démarche directionnelle adapte avant/arrière, pas latéral et chevilles sans patiner', () => {
  const phase = Math.PI / 2;
  const fwd = computeGaitPose(phase, 3.2, 'tactical', false, 1, 2, false, 3.2, 0);
  const rev = computeGaitPose(phase, 3.2, 'tactical', false, 1, 2, false, -3.2, 0);
  assert.ok(fwd.leftHipX > 0 && rev.leftHipX < 0);
  assert.ok(fwd.leftKneeX <= 0 && fwd.rightKneeX <= 0);
  assert.ok(rev.leftKneeX <= 0 && rev.rightKneeX <= 0);
  assert.ok(Math.abs(fwd.leftFootX) > 0.01);

  const strafe = computeGaitPose(phase, 2.8, 'tactical', false, 1, 2, false, 0, 2.8);
  assert.ok(strafe.leftHipZ <= 0 && strafe.rightHipZ >= 0);

  const idle = computeGaitPose(phase, 0, 'stroll', false, 1, 2, false, 0, 0);
  assert.equal(idle.leftFootX, 0);
  assert.equal(idle.rightFootX, 0);
});

test('la première personne uniquement, saut/accroupi et corps articulé respectent les budgets UI et 3D', () => {
  const normalized = normalizeSettings(DEFAULT_SETTINGS);
  assert.equal('cameraMode' in normalized, false);
  assert.ok(normalized.bindings.jump.includes('Space'));
  assert.ok(normalized.bindings.crouch.length >= 1);

  const html = hudMarkup(DEFAULT_SETTINGS, false, '');
  assert.ok(html.includes('id="posture-badge"'));
  assert.ok(html.includes('id="hint-jump"'));
  assert.ok(html.includes('id="hint-crouch"'));
  assert.equal(html.includes('touch-view'), false);

  const soldier = createSoldier(1, WEAPONS[0], 'ranger');
  assert.ok(soldier.leftFoot && soldier.rightFoot);
  let meshes = 0;
  soldier.root.traverse(o => {
    if (o instanceof T.Mesh) meshes++;
  });
  assert.ok(meshes < 44, `Maillages soldat trop nombreux : ${meshes}`);
  disposeModel(soldier.root);
});
