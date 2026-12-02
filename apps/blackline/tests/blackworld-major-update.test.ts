import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { getBlackowlCity } from '../src/blackworld/city-generator.ts';
import {
  AWNING_ARCHETYPES,
  computeBuildingSignPlacement,
  FLOOR_HEIGHT,
} from '../src/blackworld/buildings-data.ts';
import {
  PRELAID_ROUNDABOUTS,
  isRoundaboutCenter,
  type CarVariant,
} from '../src/blackworld/city-layout.ts';
import {
  NEW_FEATURED_ENEMIES,
  NEW_FEATURED_NPCS,
  isHostileWardrobe,
  pickNpcIdentity,
} from '../src/blackworld/npc-identities.ts';
import {
  createBlackworldNpcVisual,
  resolveNpcArchetype,
} from '../src/blackworld/npc-visuals.ts';
import { createStreetMaterials } from '../src/blackworld/street-props.ts';
import {
  buildTrafficVehicleMesh,
  computeRoundaboutPose,
  RoadTrafficSystem,
} from '../src/blackworld/road-traffic.ts';
import { clampSeatedYaw, findNearestSeat } from '../src/blackworld/seating.ts';
import {
  BuildingDoorSystem,
  buildBuildingDoorSpecs,
} from '../src/blackworld/building-doors.ts';
import { SECURITY_GUARD_BUILDINGS } from '../src/blackworld/blackworld-controller.ts';
import {
  classifyPropReaction,
  DestructiblePropSystem,
} from '../src/blackworld/destructible-props.ts';
import { TouchInput } from '../src/input.ts';
import { TouchControls } from '../src/touch-controls.ts';
import { WEAPONS } from '../src/types.ts';
import { disposeModel } from '../src/world.ts';

test('Bug 1 — Enseignes de bâtiments jamais masquées (cinémas, auvents, balcons, colonnades)', () => {
  const city = getBlackowlCity();
  assert.equal(AWNING_ARCHETYPES.has('cinema'), false, 'Un cinéma ne doit pas empiler un auvent commercial sous sa marquise');

  const enterables = city.buildings.filter((b) => b.enterable && b.archetype !== 'player_house');
  assert.ok(enterables.length >= 70);
  for (const b of enterables) {
    const sign = computeBuildingSignPlacement(b);
    assert.ok(sign, `Placement d'enseigne manquant pour ${b.id}`);
    const frontZ = b.z + b.d / 2;
    assert.ok(sign.z > frontZ + 0.1, `Enseigne de ${b.id} trop enfoncée dans la façade`);
    if (b.archetype === 'cinema') {
      assert.ok(sign.z >= frontZ + 1.35, `Enseigne cinéma ${b.id} doit se poser devant la marquise`);
    }
    if (b.hasBalconies) {
      assert.ok(sign.z >= frontZ + 0.85, `Enseigne avec balcon ${b.id} doit avancer devant le garde-corps`);
      assert.ok(sign.y >= FLOOR_HEIGHT + 0.4, `Enseigne avec balcon ${b.id} doit se placer au niveau du balcon`);
    }
  }
});

test('Bug 2 — Moto dispose d’un groupe pilote masquable et d’une béquille distincte', () => {
  const sm = createStreetMaterials();
  const geos: T.BufferGeometry[] = [];
  const mats: T.Material[] = [];
  const moto = buildTrafficVehicleMesh('motorcycle', 0x3a7a85, sm, geos, mats);

  assert.ok(moto.riderGroup, 'La moto doit isoler le pilote dans riderGroup');
  assert.ok(moto.kickstandGroup, 'La moto doit posséder une béquille kickstandGroup');
  assert.ok(moto.riderGroup!.children.length >= 4, 'Le groupe pilote doit contenir torse/tête/bras/jambes');
  assert.equal(moto.kickstandGroup!.visible, false, 'Béquille repliée par défaut en circulation');

  // Simulation de descente : le pilote disparaît, la béquille se déploie
  moto.riderGroup!.visible = false;
  moto.kickstandGroup!.visible = true;
  assert.equal(moto.riderGroup!.visible, false);
  assert.equal(moto.kickstandGroup!.visible, true);

  for (const g of geos) g.dispose();
  for (const m of mats) m.dispose();
  sm.dispose();
});

test('Bug 3 & Identités — Aucun citoyen/défenseur en tenue ennemie + 15 nouveaux PNJ + 5 nouveaux ennemis (< 44 maillages)', () => {
  assert.equal(NEW_FEATURED_NPCS.length, 15, 'Exactement 15 nouveaux PNJ nommés attendus');
  assert.equal(NEW_FEATURED_ENEMIES.length, 5, 'Exactement 5 nouveaux ennemis nommés attendus');

  const allIds = new Set<string>();
  const allDisplayNames = new Set<string>();
  for (const entry of [...NEW_FEATURED_NPCS, ...NEW_FEATURED_ENEMIES]) {
    assert.ok(!allIds.has(entry.id), `ID en double : ${entry.id}`);
    assert.ok(!allDisplayNames.has(entry.displayName), `Nom en double : ${entry.displayName}`);
    assert.ok(entry.firstName.length >= 2);
    assert.ok(entry.profession.length >= 3);
    assert.ok(entry.bio.length >= 10);
    allIds.add(entry.id);
    allDisplayNames.add(entry.displayName);
  }

  // Aucun défenseur ou citoyen ne reçoit de tenue hostile ou elite_unit
  for (let i = 0; i < 40; i++) {
    const defArch = resolveNpcArchetype('defender', 'owl', i, true, true);
    assert.notEqual(defArch, 'elite_unit', 'Un défenseur ne doit jamais porter elite_unit');
    assert.equal(isHostileWardrobe(defArch), false, `Tenue hostile interdite pour défenseur : ${defArch}`);
    const citId = pickNpcIdentity('citizen', 'owl', new Set(), i);
    assert.equal(isHostileWardrobe(citId.wardrobe), false, `Tenue hostile interdite pour citoyen : ${citId.wardrobe}`);
  }

  // Vérification 3D & budget < 44 maillages pour les nouvelles tenues PNJ et ennemies
  const testedWardrobes = [
    ...new Set([
      ...NEW_FEATURED_NPCS.map((n) => n.wardrobe),
      ...NEW_FEATURED_ENEMIES.map((e) => e.wardrobe),
      'building_security' as const,
    ]),
  ];
  for (let i = 0; i < testedWardrobes.length; i++) {
    const w = testedWardrobes[i];
    const role = isHostileWardrobe(w) ? 'enemy' : w === 'building_security' ? 'defender' : 'citizen';
    const vis = createBlackworldNpcVisual(role, 'owl', i + 1, WEAPONS[0], w);
    let meshes = 0;
    vis.full.traverse((o) => {
      if (o instanceof T.Mesh) meshes++;
    });
    assert.ok(meshes > 10 && meshes < 44, `Tenue ${w} hors budget maillages (${meshes})`);
    disposeModel(vis.root);
  }
});

test('Réalisme véhicules — Tous les types (camion, fourgon, bus, ambulance, utilitaire, berline, SUV, patrouille, moto) construits avec roues directrices et feux de détresse', () => {
  const sm = createStreetMaterials();
  const variants: CarVariant[] = ['sedan', 'suv', 'van', 'patrol', 'motorcycle', 'truck', 'bus', 'ambulance', 'utility'];
  for (const variant of variants) {
    const geos: T.BufferGeometry[] = [];
    const mats: T.Material[] = [];
    const built = buildTrafficVehicleMesh(variant, 0x3b6e8a, sm, geos, mats);
    assert.ok(built.wheels.length >= 2, `${variant} doit avoir ses roues`);
    assert.ok((built.frontWheels?.length ?? 0) >= 1, `${variant} doit avoir au moins une roue avant directrice`);
    if (variant !== 'motorcycle') {
      assert.ok(built.hazardMat, `${variant} doit posséder des feux de détresse hazardMat`);
    }
    for (const g of geos) g.dispose();
    for (const m of mats) m.dispose();
  }
  sm.dispose();
});

test('Ronds-points (5), +10 bancs, +5 fontaines, nouveaux terrains de sport et circulation giratoire', () => {
  const city = getBlackowlCity();
  assert.equal(city.roundabouts.length, 5, '5 ronds-points majeurs attendus');
  for (const rb of PRELAID_ROUNDABOUTS) {
    assert.ok(city.roundabouts.some((r) => r.id === rb.id && r.hasFountain));
    // Aucun feu tricolore ne doit se trouver sur un rond-point
    const conflictingLight = city.trafficLights.some(
      (tl) => Math.hypot(tl.x - rb.x, tl.z - rb.z) < rb.outerRadius + 1.5
    );
    assert.equal(conflictingLight, false, `Feu tricolore en conflit avec ${rb.id}`);
  }
  assert.equal(isRoundaboutCenter(0, 0), true);
  assert.equal(isRoundaboutCenter(120, 0), true);

  // Vérifie que la circulation courbe contourne proprement l'îlot central sans jamais le traverser
  for (const rb of PRELAID_ROUNDABOUTS) {
    for (let s = -12; s <= 12; s += 1) {
      const poseX = computeRoundaboutPose('x', rb.z, 2.8, rb.x + s, 1, 1.0);
      assert.ok(
        Math.hypot(poseX.x - rb.x, poseX.z - rb.z) > rb.islandRadius + 0.5,
        `Collision trafic X avec l'îlot de ${rb.id} à s=${s}`
      );
      const poseZ = computeRoundaboutPose('z', rb.x, -2.8, rb.z + s, 1, 1.0);
      assert.ok(
        Math.hypot(poseZ.x - rb.x, poseZ.z - rb.z) > rb.islandRadius + 0.5,
        `Collision trafic Z avec l'îlot de ${rb.id} à s=${s}`
      );
    }
  }

  // +10 bancs, +5 fontaines, nouveaux terrains de sport (volley & multisport) et nouveau mobilier urbain
  const benches = city.map.props.filter((p) => p.kind === 'bench');
  assert.ok(benches.length >= 90, `Attendu >= 90 bancs, trouvé ${benches.length}`);
  assert.ok(city.landscape.waterFeatures.length >= 13, `Attendu >= 13 fontaines/points d'eau, trouvé ${city.landscape.waterFeatures.length}`);

  const recKinds = new Set(city.recreationZones.map((z) => z.kind));
  assert.ok(recKinds.has('volleyball_court'), 'Terrains de volley manquants');
  assert.ok(recKinds.has('multisport_court'), 'City-stades multisport manquants');

  const propKinds = new Set(city.map.props.map((p) => p.kind));
  for (const k of ['billboard_column', 'bike_rack', 'ev_charger', 'mailbox', 'bollard']) {
    assert.ok(propKinds.has(k), `Nouveau mobilier urbain manquant : ${k}`);
  }
});

test('Système d’assise [E] sur bancs, terrasses, abribus, cinémas et banquettes', () => {
  const city = getBlackowlCity();
  assert.ok(city.seats.length >= 180, `Trop peu de sièges recensés : ${city.seats.length}`);
  const seatKinds = new Set(city.seats.map((s) => s.kind));
  for (const k of ['bench', 'bus_stop_bench', 'terrace_chair', 'cinema_seat', 'sofa', 'waiting_bench', 'cafe_chair'] as const) {
    assert.ok(seatKinds.has(k), `Type de siège manquant : ${k}`);
  }

  const sample = city.seats[0];
  const found = findNearestSeat({ x: sample.x + 0.4, y: sample.y, z: sample.z - 0.3 }, city.seats, 2.05);
  assert.ok(found, 'findNearestSeat doit détecter un siège proche');
  assert.equal(findNearestSeat({ x: 9999, y: 0, z: 9999 }, city.seats, 2.05), null);

  // Bornage angulaire de la vue en position assise
  const clamped = clampSeatedYaw(sample.facingYaw + 3.0, sample.facingYaw, 1.95);
  assert.ok(Math.abs(clamped - (sample.facingYaw + 1.95)) < 1e-6 || Math.abs(clamped - (sample.facingYaw - 1.95)) < 1e-6);
});

test('Portes interactives [E], colliders dynamiques, passage PNJ, portiques de sécurité et gardes', () => {
  const city = getBlackowlCity();
  const specs = buildBuildingDoorSpecs(city.buildings);
  assert.ok(specs.length >= 60, `Attendu >= 60 portes de bâtiments, trouvé ${specs.length}`);
  const secureSpecs = specs.filter((s) => s.hasSecurityArch && s.hasCamera && s.hasKeypad);
  assert.ok(secureSpecs.length >= 15, 'Les bâtiments sensibles doivent avoir portique + caméra + digicode');

  // Vérifie les 10+ bâtiments dotés d'agents de sécurité
  assert.ok(SECURITY_GUARD_BUILDINGS.length >= 10);
  for (const id of SECURITY_GUARD_BUILDINGS) {
    assert.ok(city.buildings.some((b) => b.id === id && b.enterable), `Bâtiment gardé introuvable : ${id}`);
  }

  const doors = new BuildingDoorSystem(city.buildings);
  const bankDoor = specs.find((s) => s.buildingId === 'owl-bank')!;
  const colIndex = specs.indexOf(bankDoor);
  const col = doors.getColliders()[colIndex];

  // Fermée par défaut (Option A)
  assert.equal(col.solid, true, 'La porte doit bloquer le passage tant qu’elle est fermée');
  const promptClosed = doors.nearestDoor({ x: bankDoor.x, y: 0, z: bankDoor.z + 1.1 });
  assert.ok(promptClosed && !promptClosed.open);

  // Ouverture manuelle [E]
  const opened = doors.toggleDoor(bankDoor.id);
  assert.equal(opened?.open, true);
  for (let i = 0; i < 30; i++) doors.update(0.05, { x: bankDoor.x, y: 0, z: bankDoor.z + 1.1 });
  assert.ok(doors.getDoorOpenAmount(bankDoor.id) > 0.85);
  assert.equal(col.solid, false, 'La porte ouverte doit libérer le passage');

  // Déclenchement du portique de sécurité sous alerte élevée
  let alarmCount = 0;
  doors.update(0.05, { x: bankDoor.x, y: 0, z: bankDoor.z - 1.55 }, [], 4.5, () => {
    alarmCount++;
  });
  assert.equal(alarmCount, 1, 'Le portique de la banque doit déclencher une alarme si alertScore >= 3');

  // Fermeture manuelle [E]
  const closed = doors.toggleDoor(bankDoor.id);
  assert.equal(closed?.open, false);
  for (let i = 0; i < 40; i++) doors.update(0.05, { x: bankDoor.x, y: 0, z: bankDoor.z + 4 });
  assert.equal(col.solid, true, 'La porte refermée doit redevenir solide');

  // Passage automatique PNJ puis refermeture derrière eux
  for (let i = 0; i < 25; i++) {
    doors.update(0.05, { x: bankDoor.x, y: 0, z: bankDoor.z + 8 }, [{ x: bankDoor.x, z: bankDoor.z + 0.5 }]);
  }
  assert.ok(doors.getDoorOpenAmount(bankDoor.id) > 0.7, 'Un PNJ doit ouvrir automatiquement la porte au passage');
  for (let i = 0; i < 70; i++) {
    doors.update(0.05, { x: bankDoor.x, y: 0, z: bankDoor.z + 8 }, []);
  }
  assert.ok(doors.getDoorOpenAmount(bankDoor.id) < 0.2, 'La porte doit se refermer après le passage du PNJ');

  doors.dispose();
});

test('Décors réactifs sur impact véhicule (feuilles, geyser borne incendie, bris) et accidents PNJ', () => {
  assert.equal(classifyPropReaction('tree', 5), 'foliage');
  assert.equal(classifyPropReaction('bush', 6), 'foliage');
  assert.equal(classifyPropReaction('hydrant', 5), 'hydrant');
  assert.equal(classifyPropReaction('bin', 4), 'knock');
  assert.equal(classifyPropReaction('sign', 4), 'knock');
  assert.equal(classifyPropReaction('crate', 6), 'break');
  assert.equal(classifyPropReaction('building', 20), 'none');

  const city = getBlackowlCity();
  const sys = new DestructiblePropSystem(city);
  let leafBursts = 0;
  let waterGeysers = 0;
  const mockFx = {
    impact() {},
    puff() {},
    leafBurst() {
      leafBursts++;
    },
    waterGeyser() {
      waterGeysers++;
    },
  };

  // Impact sur un arbre -> gerbe de feuilles
  const treeProp = city.map.props.find((p) => p.kind === 'tree')!;
  const resTree = sys.handleVehicleImpact({ x: treeProp.x, z: treeProp.z }, 1, 0, 8, mockFx);
  assert.ok(resTree.reacted >= 1 && leafBursts >= 1, 'Percuter un arbre doit envoyer des feuilles');

  // Impact sur une borne incendie -> arrachage + geyser d'eau actif
  const hydrant = city.map.props.find((p) => p.kind === 'hydrant')!;
  const resHydrant = sys.handleVehicleImpact({ x: hydrant.x, z: hydrant.z }, 0, 1, 7, mockFx);
  assert.equal(resHydrant.reaction, 'hydrant');
  assert.equal(hydrant.solid, false);
  assert.ok(waterGeysers >= 1 && sys.activeGeyserCount >= 1);

  // Impact sur une poubelle -> renversement & désactivation collider
  const binProp = city.map.props.find((p) => p.kind === 'bin')!;
  const resBin = sys.handleVehicleImpact({ x: binProp.x, z: binProp.z }, 1, 0, 6, mockFx);
  assert.ok(resBin.reacted >= 1 && binProp.solid === false);

  sys.update(0.25, { x: hydrant.x, y: 0, z: hydrant.z }, mockFx);
  sys.dispose();
  assert.equal(hydrant.solid, true, 'dispose() doit restaurer les colliders');
  assert.equal(binProp.solid, true);

  // Accidents PNJ dans RoadTrafficSystem
  const sm = createStreetMaterials();
  const traffic = new RoadTrafficSystem(sm);
  // Avance brièvement pour positionner les voitures
  traffic.update(0.1, { x: 0, y: 0, z: 0 });
  const firstCol = traffic.getColliders()[0];
  let accidentFired: string | null = null;
  const kind = traffic.triggerAmbientAccident(
    { x: firstCol.x + 35, y: 0, z: firstCol.z },
    {
      onAccident: (k) => {
        accidentFired = k;
      },
    }
  );
  assert.ok(kind === 'vehicle' || kind === 'decor', 'Un accident PNJ doit pouvoir se déclencher à proximité');
  assert.equal(accidentFired, kind);
  // Max 1 accident actif à la fois
  assert.equal(traffic.triggerAmbientAccident({ x: firstCol.x + 35, y: 0, z: firstCol.z }), null);
  traffic.dispose();
  sm.dispose();
});

test('Expérience mobile — Pédales de conduite GAZ/FREIN, KLAXON et bouton MISSIONS sans affecter PC', () => {
  const input = new TouchInput();
  assert.equal(input.gas, false);
  assert.equal(input.brake, false);

  assert.equal(input.begin(10, 'gas', { x: 300, y: 300 }), true);
  assert.equal(input.gas, true);
  assert.equal(input.brake, false);
  input.release(10);
  assert.equal(input.gas, false);

  assert.equal(input.begin(11, 'brake', { x: 220, y: 300 }), true);
  assert.equal(input.brake, true);
  input.reset();
  assert.equal(input.brake, false);
  assert.equal(input.gas, false);

  // Vérifie la liaison dans TouchControls
  const origWin = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: new EventTarget() });
  try {
    class FakeEl extends EventTarget {
      dataset: Record<string, string> = {};
      style: Record<string, string> = {};
      classes = new Set<string>();
      children: FakeEl[] = [];
      classList = {
        add: (c: string) => this.classes.add(c),
        remove: (c: string) => this.classes.delete(c),
        toggle: (c: string, on: boolean) => (on ? this.classes.add(c) : this.classes.delete(c)),
      };
      constructor(touch = '') {
        super();
        if (touch) this.dataset.touch = touch;
      }
      getBoundingClientRect() {
        return { left: 0, top: 0, width: 64, height: 64 };
      }
      querySelectorAll() {
        return this.children.filter((e) => e.dataset.touch);
      }
      querySelector() {
        return null;
      }
      setPointerCapture() {}
      hasPointerCapture() {
        return false;
      }
      releasePointerCapture() {}
      setAttribute() {}
    }
    const root = new FakeEl();
    const gasBtn = new FakeEl('drive-gas');
    const brakeBtn = new FakeEl('drive-brake');
    const missionsBtn = new FakeEl('bw-missions');
    const hornBtn = new FakeEl('drive-horn');
    root.children = [gasBtn, brakeBtn, missionsBtn, hornBtn];

    const fired: string[] = [];
    const controls = new TouchControls(root as unknown as HTMLElement, input, {
      allowed: () => true,
      look: () => {},
      action: (a) => fired.push(a),
    });

    const mkEvt = (type: string, id: number) =>
      Object.assign(new Event(type, { cancelable: true }), {
        pointerId: id,
        clientX: 30,
        clientY: 30,
        pointerType: 'touch',
        button: 0,
      });

    gasBtn.dispatchEvent(mkEvt('pointerdown', 1));
    assert.equal(input.gas, true);
    gasBtn.dispatchEvent(mkEvt('pointerup', 1));
    assert.equal(input.gas, false);

    brakeBtn.dispatchEvent(mkEvt('pointerdown', 2));
    assert.equal(input.brake, true);
    brakeBtn.dispatchEvent(mkEvt('pointerup', 2));
    assert.equal(input.brake, false);

    missionsBtn.dispatchEvent(mkEvt('pointerdown', 3));
    hornBtn.dispatchEvent(mkEvt('pointerdown', 4));
    assert.deepEqual(fired, ['bw-missions', 'drive-horn']);
    controls.dispose();
  } finally {
    if (origWin) Object.defineProperty(globalThis, 'window', origWin);
    else delete (globalThis as Record<string, unknown>).window;
  }
});
