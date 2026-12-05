import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createVehicleState,
  ejectsRider,
  forwardSpeed,
  lateralSpeed,
  NO_INPUT,
  occupantImpactDamage,
  pedestrianImpactDamage,
  resolveVehiclePair,
  stepVehicle,
  vehicleBox,
  vehicleImpactDamage,
  vehicleSpecFor,
  vehicleSpeed,
  type VehicleImpact,
  type VehicleInput,
  type VehicleState,
} from '../src/blackworld/vehicle-physics.ts';
import { pointInBoxXZ } from '../src/math.ts';
import type { Box } from '../src/types.ts';

const GAS: VehicleInput = { throttle: 1, steer: 0, boost: false, handbrake: false };

function run(s: VehicleState, variant: Parameters<typeof vehicleSpecFor>[0], input: VehicleInput, seconds: number, boxes: Box[] = []) {
  const spec = vehicleSpecFor(variant);
  const impacts: VehicleImpact[] = [];
  for (let t = 0; t < seconds; t += 1 / 60) impacts.push(...stepVehicle(s, spec, input, 1 / 60, boxes));
  return impacts;
}

const finite = (s: VehicleState) =>
  [s.x, s.z, s.vx, s.vz, s.yaw, s.yawRate, s.lean, s.pitch, s.suspension].every(Number.isFinite);

test("la voiture accélère tout droit vers l'avant (+Z à yaw 0) et plafonne à sa vitesse max", () => {
  const spec = vehicleSpecFor('sedan');
  const s = createVehicleState(0, 0, 0);
  run(s, 'sedan', GAS, 3);
  assert.ok(forwardSpeed(s) > 12, `vitesse ${forwardSpeed(s)}`);
  assert.ok(spec.maxSpeed <= 28, `plafond vitesse voiture réduit (${spec.maxSpeed})`);
  assert.ok(s.z > 10 && Math.abs(s.x) < 1e-6);
  run(s, 'sedan', GAS, 25);
  assert.ok(vehicleSpeed(s) <= spec.maxSpeed + 0.01);
  const boosted = createVehicleState(0, 0, 0);
  run(boosted, 'sedan', { ...GAS, boost: true }, 28);
  assert.ok(vehicleSpeed(boosted) > spec.maxSpeed + 1, 'le boost dépasse la vitesse normale');
  assert.ok(finite(boosted));
});

test('freiner arrête le véhicule puis la marche arrière reste bornée', () => {
  const spec = vehicleSpecFor('sedan');
  const s = createVehicleState(0, 0, 0);
  s.vz = 25;
  const z0 = s.z;
  let t = 0;
  while (forwardSpeed(s) > 0.6 && t < 5) {
    stepVehicle(s, spec, { ...GAS, throttle: -1 }, 1 / 60);
    t += 1 / 60;
  }
  assert.ok(t < 2.5, `freinage trop long : ${t}s`);
  assert.ok(s.z - z0 < 45);
  run(s, 'sedan', { ...GAS, throttle: -1 }, 10);
  assert.ok(forwardSpeed(s) < 0 && forwardSpeed(s) >= -spec.reverseMax - 0.01);
});

test('en roue libre le véhicule finit par s’arrêter sans repartir en arrière', () => {
  const s = createVehicleState(0, 0, 0);
  s.vz = 12;
  run(s, 'sedan', NO_INPUT, 40);
  assert.equal(vehicleSpeed(s), 0);
});

test('braquer à droite fait tourner vers la droite (−X quand on roule vers +Z)', () => {
  const s = createVehicleState(0, 0, 0);
  s.vz = 15;
  run(s, 'sedan', { ...GAS, steer: 1 }, 1);
  assert.ok(s.yaw < -0.2, `yaw ${s.yaw}`);
  assert.ok(s.x < -1, `x ${s.x}`);
});

test("l'adhérence tient en virage mais le frein à main fait déraper la voiture", () => {
  const grip = createVehicleState(0, 0, 0);
  grip.vz = 18;
  run(grip, 'sedan', { ...GAS, steer: 0.5 }, 1.5);
  assert.ok(Math.abs(lateralSpeed(grip)) < 2, `glisse ${lateralSpeed(grip)}`);
  assert.equal(grip.drifting, false);

  const drift = createVehicleState(0, 0, 0);
  drift.vz = 22;
  let drifted = false;
  let skid = false;
  const spec = vehicleSpecFor('sedan');
  for (let t = 0; t < 1.5; t += 1 / 60) {
    stepVehicle(drift, spec, { throttle: 0.6, steer: 1, boost: false, handbrake: true }, 1 / 60);
    drifted ||= drift.drifting;
    skid ||= drift.skidding;
  }
  assert.ok(drifted && skid, 'le frein à main doit provoquer une glisse');
  assert.ok(finite(drift));
});

test("la moto s'incline vers l'intérieur du virage, la caisse de voiture vers l'extérieur", () => {
  const moto = createVehicleState(0, 0, 0);
  moto.vz = 20;
  run(moto, 'motorcycle', { ...GAS, steer: 1 }, 1);
  const spec = vehicleSpecFor('motorcycle');
  assert.ok(moto.lean > 0.2 && moto.lean <= spec.maxLean + 1e-9, `inclinaison ${moto.lean}`);

  const car = createVehicleState(0, 0, 0);
  car.vz = 20;
  run(car, 'sedan', { ...GAS, steer: 1 }, 1);
  assert.ok(car.lean < 0 && Math.abs(car.lean) <= vehicleSpecFor('sedan').maxLean + 1e-9);
});

test('un mur arrête la voiture sans traversée, avec rebond et dégâts selon la vitesse', () => {
  const spec = vehicleSpecFor('sedan');
  const wall: Box = { x: 0, z: 20, w: 12, d: 1, h: 3, kind: 'wall' } as Box;
  const s = createVehicleState(0, 0, 0);
  s.vz = 22;
  const impacts = run(s, 'sedan', NO_INPUT, 2, [wall]);
  assert.ok(impacts.length > 0);
  const hardest = Math.max(...impacts.map((i) => i.speed));
  assert.ok(hardest > 15, `choc ${hardest}`);
  assert.ok(s.z + spec.halfL <= 19.5 + 0.05, `traversée : ${s.z + spec.halfL}`);
  assert.ok(forwardSpeed(s) <= 0.01, 'rebond ou arrêt après le choc');
  assert.ok(vehicleImpactDamage(hardest, spec) > 40);
  assert.equal(vehicleImpactDamage(2, spec), 0);
});

test('une bordure basse est franchie, un collider non solide est ignoré', () => {
  const curb: Box = { x: 0, z: 10, w: 12, d: 0.4, h: 0.2, kind: 'curb' } as Box;
  const ghost: Box = { x: 0, z: 16, w: 12, d: 0.4, h: 3, solid: false, kind: 'zone' } as Box;
  const s = createVehicleState(0, 0, 0);
  s.vz = 12;
  const impacts = run(s, 'sedan', GAS, 2.5, [curb, ghost]);
  assert.equal(impacts.length, 0);
  assert.ok(s.z > 20);
});

test('un obstacle orienté (OBB) bloque aussi la carrosserie entière', () => {
  const spec = vehicleSpecFor('suv');
  const rotated: Box = { x: 0, z: 14, w: 10, d: 1, h: 2, rotY: Math.PI / 5, obb: true, kind: 'barrier' } as Box;
  const s = createVehicleState(0, 0, 0);
  s.vz = 16;
  const impacts = run(s, 'suv', GAS, 2, [rotated]);
  assert.ok(impacts.length > 0);
  // Aucun point de l'axe de la caisse ne doit se trouver dans l'obstacle.
  for (let k = -1; k <= 1; k += 0.25) {
    const p = { x: s.x + Math.sin(s.yaw) * spec.halfL * k, z: s.z + Math.cos(s.yaw) * spec.halfL * k };
    assert.equal(pointInBoxXZ(p, 0.01, rotated), false);
  }
  assert.notEqual(s.yaw, 0, 'un choc en biais fait pivoter la voiture');
});

test('un choc entre véhicules sépare les carrosseries et pousse surtout le plus léger', () => {
  const truck = createVehicleState(0, 0, 0);
  const moto = createVehicleState(0, 4.6, 0);
  truck.vz = 15;
  const st = vehicleSpecFor('truck');
  const sm = vehicleSpecFor('motorcycle');
  const speed = resolveVehiclePair(truck, st, moto, sm);
  assert.ok(speed > 14);
  assert.ok(moto.vz > truck.vz, 'la moto est projetée plus vite que le camion');
  assert.ok(truck.vz > 10, 'le camion garde son élan');
  assert.equal(resolveVehiclePair(truck, st, createVehicleState(50, 50, 0), sm), 0);
  assert.ok(ejectsRider(speed, sm));
  assert.equal(ejectsRider(speed, st), false);
});

test('les dégâts conducteur et piéton augmentent avec la vitesse, la moto protège moins', () => {
  const car = vehicleSpecFor('sedan');
  const moto = vehicleSpecFor('motorcycle');
  assert.equal(occupantImpactDamage(10, car), 0);
  assert.ok(occupantImpactDamage(12, moto) > 0);
  assert.ok(occupantImpactDamage(25, moto) > occupantImpactDamage(25, car));
  assert.ok(occupantImpactDamage(200, car) <= 100);
  assert.equal(pedestrianImpactDamage(2, car), 0);
  assert.ok(pedestrianImpactDamage(15, vehicleSpecFor('bus')) > pedestrianImpactDamage(15, car));
});

test('pas de NaN avec un pas nul ou énorme, et le collider suit la carrosserie', () => {
  const spec = vehicleSpecFor('van');
  const s = createVehicleState(3, 4, 1.2);
  stepVehicle(s, spec, GAS, 0);
  stepVehicle(s, spec, GAS, 5);
  stepVehicle(s, spec, GAS, Number.NaN);
  assert.ok(finite(s));
  const box = vehicleBox(s, spec);
  assert.equal(box.rotY, s.yaw);
  assert.equal(box.obb, true);
  assert.ok(Math.abs(box.d - spec.halfL * 2) < 1e-9);
});
