import assert from 'node:assert/strict';
import test from 'node:test';
import { PRELAID_ROUNDABOUTS } from '../src/blackworld/city-layout.ts';
import { scaleVehicleHealth } from '../src/blackworld/difficulty.ts';
import { panicDuration, reactionLine, vehicleDodge } from '../src/blackworld/npc-reactions.ts';
import { buildTrafficVehicleMesh, computeRoundaboutPose } from '../src/blackworld/road-traffic.ts';
import { createStreetMaterials } from '../src/blackworld/street-props.ts';
import { dampAngle, engineRpm, exitCandidates } from '../src/blackworld/vehicle-controller.ts';
import {
  BURN_FUSE,
  bodyworkShare,
  createVehicleHealth,
  damageVehicle,
  EXPLOSION_RADIUS,
  explosionDamage,
  fuseLeft,
  MIN_FUSE_LEFT,
  tickVehicleHealth,
} from '../src/blackworld/vehicle-health.ts';
import { createVehicleState, obbGap, vehicleSpecFor } from '../src/blackworld/vehicle-physics.ts';

test('la vie du véhicule passe par fumée puis feu, et laisse toujours le temps de sauter', () => {
  const h = createVehicleHealth(100);
  assert.equal(h.condition, 'intact');
  damageVehicle(h, 30);
  assert.equal(h.condition, 'damaged');
  damageVehicle(h, 30);
  assert.equal(h.condition, 'smoking');
  assert.equal(fuseLeft(h), null);
  assert.equal(damageVehicle(h, 25), true, 'passe en feu sous 18 %');
  assert.equal(h.condition, 'burning');
  let exploded = false;
  let t = 0;
  while (!exploded && t < 20) {
    exploded = tickVehicleHealth(h, 0.1);
    t += 0.1;
  }
  assert.ok(exploded);
  assert.ok(Math.abs(t - BURN_FUSE) < 0.15, `explosion après ${t} s`);
  assert.equal(h.condition, 'destroyed');
  assert.equal(tickVehicleHealth(h, 1), false, 'une seule explosion');
  assert.equal(damageVehicle(h, 50), false);

  const oneShot = createVehicleHealth(100);
  damageVehicle(oneShot, 500);
  assert.equal(oneShot.condition, 'burning');
  assert.ok((fuseLeft(oneShot) ?? 0) >= MIN_FUSE_LEFT - 1e-9, 'un coup fatal garde un délai pour sauter');
});

test("l'explosion est mortelle au contact et nulle hors du rayon ; la carrosserie protège plus qu'une moto", () => {
  assert.ok(explosionDamage(0) >= 150);
  assert.ok(explosionDamage(2) > explosionDamage(5));
  assert.equal(explosionDamage(EXPLOSION_RADIUS), 0);
  assert.equal(explosionDamage(Number.NaN), 0);
  assert.ok(bodyworkShare('car') > bodyworkShare('motorcycle'));
  assert.ok(scaleVehicleHealth(vehicleSpecFor('sedan').baseHealth, 'hard') < scaleVehicleHealth(vehicleSpecFor('sedan').baseHealth, 'easy'));
});

test('les piétons esquivent un véhicule qui fonce sur eux, pas celui qui s’éloigne ou roule au pas', () => {
  const car = { x: 0, z: 0, vx: 0, vz: 15, halfW: 1 };
  const leftOfPath = vehicleDodge(0.6, 10, car);
  assert.ok(leftOfPath && leftOfPath.urgency > 0 && leftOfPath.time > 0);
  // Piéton légèrement à droite (−X quand on roule vers +Z) : il s'écarte vers la droite.
  const right = vehicleDodge(-0.5, 8, car);
  assert.ok(right && right.x < 0, 'esquive du côté le plus proche');
  assert.equal(vehicleDodge(0, -6, car), null, 'véhicule qui s’éloigne');
  assert.equal(vehicleDodge(6, 10, car), null, 'hors trajectoire');
  assert.equal(vehicleDodge(0, 40, car), null, 'trop loin');
  assert.equal(vehicleDodge(0, 5, { ...car, vz: 2 }), null, 'roule au pas');
});

test('panique et répliques des témoins', () => {
  assert.ok(panicDuration('carjacked', 0) > panicDuration('carjacked', 15));
  assert.equal(panicDuration('carjacked', 40), 0);
  assert.ok(panicDuration('explosion', 30) > 0);
  assert.equal(typeof reactionLine('carjacked', 0.99), 'string');
  assert.equal(reactionLine('near_miss', 2), reactionLine('near_miss', 0.999));
  assert.ok(reactionLine('gunfire', Number.NaN).length > 0);
});

test('caméra, régime moteur et sortie du véhicule', () => {
  assert.ok(Math.abs(dampAngle(3.1, -3.1, 100, 1) - (-3.1 + Math.PI * 2)) < 1e-6, 'chemin le plus court');
  assert.ok(engineRpm(0, 40, 1) > engineRpm(0, 40, 0), 'le moteur s’emballe à l’arrêt');
  const shifted = engineRpm(8.1, 40, 1);
  assert.ok(shifted < engineRpm(7.9, 40, 1), 'le régime retombe au passage de rapport');
  for (const s of [0, 10, 30, 60]) {
    const rpm = engineRpm(s, 40, 1);
    assert.ok(rpm >= 0 && rpm <= 1);
  }
  const spec = vehicleSpecFor('sedan');
  const state = createVehicleState(10, 20, 0.7);
  const spots = exitCandidates(state, spec);
  assert.equal(spots.length, 4);
  for (const p of spots) {
    assert.ok(obbGap(p.x, p.z, state.x, state.z, state.yaw, spec.halfW, spec.halfL) > 0.5, 'sortie hors carrosserie');
  }
  // Côté conducteur = gauche : à yaw 0 (vers +Z), la gauche est +X.
  const driver = exitCandidates(createVehicleState(0, 0, 0), spec)[0];
  assert.ok(driver.x > 0 && Math.abs(driver.z) < 1e-9);
});

test('cinématique des roues : pivot direction Y découplé du moyeu de roulement X et braquage rond-point propre', () => {
  const sm = createStreetMaterials();
  const geos: import('three').BufferGeometry[] = [];
  const mats: import('three').Material[] = [];
  for (const variant of ['sedan', 'truck', 'bus', 'motorcycle'] as const) {
    const built = buildTrafficVehicleMesh(variant, 0x2a5b88, sm, geos, mats);
    assert.ok(built.frontWheels && built.frontWheels.length >= 1, `${variant} doit exposer des pivots de direction avant`);
    for (const fw of built.frontWheels) {
      assert.equal(fw.rotation.order, 'YXZ');
      assert.equal(built.wheels.includes(fw), false, 'Le pivot de direction et le moyeu de roulement ne doivent pas partager le même nœud');
      fw.rotation.y = 0.35;
      assert.equal(fw.rotation.z, 0);
    }
    for (const w of built.wheels) {
      assert.equal(w.rotation.order, 'YXZ');
      w.rotation.x = 1.8;
      assert.equal(w.rotation.y, 0);
      assert.equal(w.rotation.z, 0);
    }
  }
  const rb = PRELAID_ROUNDABOUTS[0];
  const straight = computeRoundaboutPose('x', rb.z, 2.8, rb.x - 100, 1, 1.0);
  assert.equal(straight.steerAngle, 0);
  const crest = computeRoundaboutPose('x', rb.z, 2.8, rb.x, 1, 1.0);
  assert.ok(Number.isFinite(crest.steerAngle) && crest.steerAngle > 0, 'Au sommet d’un rond-point anti-horaire, le volant braque à gauche (+Y)');
  for (const g of geos) g.dispose();
  for (const m of mats) m.dispose();
});
