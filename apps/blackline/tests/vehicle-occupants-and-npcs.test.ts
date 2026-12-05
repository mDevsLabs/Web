import assert from 'node:assert/strict';
import test from 'node:test';
import type * as T from 'three';
import { buildBusVisual } from '../src/blackworld/bus-mesh.ts';
import { createBusPhysicsState } from '../src/blackworld/bus-physics.ts';
import {
  ALL_CITIZEN_IDENTITIES,
  BUS_NETWORK_NPCS,
  pickNpcIdentity,
  TRAM_NETWORK_NPCS,
  VENDOR_NPCS,
} from '../src/blackworld/npc-identities.ts';
import { createBlackworldNpcVisual } from '../src/blackworld/npc-visuals.ts';
import { buildTrafficVehicleMesh } from '../src/blackworld/road-traffic.ts';
import { createStreetMaterials } from '../src/blackworld/street-props.ts';
import { buildTramVisual } from '../src/blackworld/tram-mesh.ts';
import { buildTruckVisual } from '../src/blackworld/truck-mesh.ts';
import { createTruckPhysicsState } from '../src/blackworld/truck-physics.ts';
import {
  animateOnboardPassengers,
  buildDetailedVehicleDriverMesh,
  buildDetailedVehiclePassengerMesh,
  disposeOccupantGroup,
  type VehicleDriverRole,
} from '../src/blackworld/vehicle-occupant-mesh.ts';
import { WEAPONS } from '../src/types.ts';

test('Conducteurs et passagers articulés de véhicules : tous rôles et animation', () => {
  const roles: VehicleDriverRole[] = ['tram', 'bus', 'truck', 'car', 'taxi', 'patrol', 'ambulance', 'utility'];
  for (let i = 0; i < roles.length; i++) {
    const geos: T.BufferGeometry[] = [];
    const mats: T.Material[] = [];
    const rig = buildDetailedVehicleDriverMesh({ role: roles[i], seed: i + 1, scale: 0.9, geos, mats });
    assert.ok(rig.group.children.length >= 6, `Conducteur ${roles[i]} doit contenir plusieurs parties`);
    assert.ok(rig.leftArmPivot.children.length >= 3, `Bras gauche ${roles[i]} articulé`);
    assert.ok(rig.rightArmPivot.children.length >= 3, `Bras droit ${roles[i]} articulé`);
    assert.ok(geos.length >= 10 && mats.length >= 3, `Ressources Three.js suivies pour ${roles[i]}`);
    disposeOccupantGroup(rig.group);
  }

  const seated = buildDetailedVehiclePassengerMesh(4, true);
  const standing = buildDetailedVehiclePassengerMesh(5, false);
  assert.ok(seated.children.length >= 8, 'Passager assis détaillé avec jambes/bras/tête');
  assert.ok(standing.children.length >= 8, 'Passager debout détaillé avec jambes/bras/tête');

  const paxList = [
    { group: seated, baseYaw: 0.5, phase: 0 },
    { group: standing, baseYaw: -0.5, phase: 1.5 },
  ];
  animateOnboardPassengers(paxList, 1.25, 11);
  assert.notEqual(seated.rotation.z, 0);
  disposeOccupantGroup(seated);
  disposeOccupantGroup(standing);
});

test('Trafic routier et transports : conducteurs visibles pour PNJ et masqués pour joueur', () => {
  const sm = createStreetMaterials();
  const geos: T.BufferGeometry[] = [];
  const mats: T.Material[] = [];

  for (const variant of ['sedan', 'suv', 'van', 'utility', 'patrol', 'ambulance', 'bus', 'truck'] as const) {
    const built = buildTrafficVehicleMesh(variant, 0xdba63a, sm, geos, mats);
    assert.ok(built.driverGroup, `${variant} du trafic doit avoir un driverGroup`);
    assert.ok(built.driverGroup.children.length >= 6);
  }
  const moto = buildTrafficVehicleMesh('motorcycle', 0xc93b32, sm, geos, mats);
  assert.ok(moto.riderGroup, 'La moto doit conserver son riderGroup');
  assert.equal(moto.driverGroup, undefined);

  // TramVisual : deux cabines dotées de conducteurs articulés
  const tramVis = buildTramVisual(0xe03a3e, 'T1-TEST', 'T1');
  assert.equal(tramVis.npcDrivers.length, 2);
  assert.ok(tramVis.npcDrivers[0].children.length >= 6);
  assert.ok(tramVis.npcDrivers[1].children.length >= 6);
  tramVis.dispose();

  // BusUnit & TruckUnit : conducteur visible hors cabine, masqué quand joueur au volant
  const busVis = buildBusVisual('B1', 'B1-TEST');
  const busSt = createBusPhysicsState(0, 0, 0);
  busVis.updateVisual(busSt, 0.016, 0, true, false, false);
  assert.equal(busVis.npcDriver.visible, true);
  busVis.updateVisual(busSt, 0.016, 0, true, true, false);
  assert.equal(busVis.npcDriver.visible, false);
  busVis.dispose();

  const truckVis = buildTruckVisual({ code: 'BF-TEST', isNpc: true });
  const truckSt = createTruckPhysicsState({ id: 'BF-TEST', code: 'BF-TEST', x: 0, z: 0, yaw: 0 });
  truckVis.updateVisual(truckSt, 1.0, false, [], 0);
  assert.equal(truckVis.npcDriver.visible, true);
  truckVis.updateVisual(truckSt, 1.0, true, [], 0);
  assert.equal(truckVis.npcDriver.visible, false);
  truckVis.dispose();
  sm.dispose();
  for (const g of geos) g.dispose();
  for (const m of mats) m.dispose();
});

test('Nouveaux PNJ nommés du réseau Tram/Fret : unicité et visuels complets', () => {
  assert.ok(TRAM_NETWORK_NPCS.length >= 10, 'Au moins 10 nouveaux PNJ tramway/fret ajoutés');
  const allCitizens = [...ALL_CITIZEN_IDENTITIES, ...BUS_NETWORK_NPCS, ...VENDOR_NPCS];
  const ids = new Set<string>();
  for (const npc of allCitizens) {
    assert.equal(ids.has(npc.id), false, `ID PNJ dupliqué : ${npc.id}`);
    ids.add(npc.id);
  }
  const existingNames = new Set(
    [...ALL_CITIZEN_IDENTITIES, ...BUS_NETWORK_NPCS, ...VENDOR_NPCS]
      .filter((n) => !n.id.startsWith('tram-npc-'))
      .map((n) => n.displayName)
  );
  const tramNames = new Set<string>();
  for (const npc of TRAM_NETWORK_NPCS) {
    assert.equal(tramNames.has(npc.displayName), false, `Nom dupliqué dans TRAM_NETWORK_NPCS : ${npc.displayName}`);
    assert.equal(existingNames.has(npc.displayName), false, `Collision nom TRAM_NETWORK_NPCS : ${npc.displayName}`);
    tramNames.add(npc.displayName);
  }

  for (const arch of ['tram_driver', 'tram_controller', 'freight_driver'] as const) {
    const matched = TRAM_NETWORK_NPCS.find((n) => n.wardrobe === arch);
    assert.ok(matched, `Archetype ${arch} présent dans TRAM_NETWORK_NPCS`);
    const visual = createBlackworldNpcVisual('citizen', matched.homeDistrict, 19, WEAPONS[0], arch);
    assert.ok(visual.root.children.length >= 1, `Visuel ${arch} généré`);
  }

  const picked = pickNpcIdentity('citizen', 'owl', new Set<string>(), 0);
  assert.ok(picked.id && picked.displayName);
});
