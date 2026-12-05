import assert from 'node:assert/strict';
import test from 'node:test';
import { pushPointOutOfTramBoxes } from '../src/blackworld/tram-controller.ts';
import { getTramNetwork, PLATFORM_LENGTH, projectPointOnTrack, TRAM_WIDTH } from '../src/blackworld/tram-layout.ts';
import { createTramPhysicsState, stepTramPhysics } from '../src/blackworld/tram-physics.ts';
import { computeCatenaryPolePlacements } from '../src/blackworld/tram-rails.ts';
import {
  T1_T2_DIAMOND_CROSSINGS,
  TramDiamondInterlock,
  TramSwitchController,
  type SwitchUnitProbe,
} from '../src/blackworld/tram-switches.ts';
import { TRUCK_MAX_SPEED_MPS } from '../src/blackworld/truck-layout.ts';
import { personalVehicleById } from '../src/blackworld/vehicle-catalog.ts';
import { vehicleSpecFor } from '../src/blackworld/vehicle-physics.ts';
import { ultraOutputShader } from '../src/render/ultra-output.ts';
import type { Box } from '../src/types.ts';

test('Caténaires T1 & T2 : aucun poteau électrique ne transperce une voie, station, gare ou carrefour', () => {
  const net = getTramNetwork();
  const poles = computeCatenaryPolePlacements(net);
  assert.ok(poles.length >= 40, `Au moins 40 poteaux caténaires attendus, trouvé ${poles.length}`);

  const allTracks = [
    net.lines.T1.outbound,
    net.lines.T1.inbound,
    net.lines.T2.outbound,
    net.lines.T2.inbound,
    ...net.allDepots.flatMap((dp) => dp.sidings.map((sd) => sd.track)),
  ];

  for (const pole of poles) {
    for (const tr of allTracks) {
      const proj = projectPointOnTrack(tr, pole.px, pole.pz);
      assert.ok(
        proj.dist >= 2.2,
        `Poteau (${pole.px.toFixed(1)}, ${pole.pz.toFixed(1)}) trop proche de la voie ${tr.id} : ${proj.dist.toFixed(2)} m`
      );
    }
    for (const st of net.allStops) {
      const d = Math.hypot(st.x - pole.px, st.z - pole.pz);
      assert.ok(
        d >= PLATFORM_LENGTH * 0.62,
        `Poteau (${pole.px.toFixed(1)}, ${pole.pz.toFixed(1)}) empiète sur la station ${st.id} : ${d.toFixed(2)} m`
      );
    }
    for (const cr of net.allCrossings) {
      const d = Math.hypot(cr.x - pole.px, cr.z - pole.pz);
      assert.ok(
        d >= 16.0,
        `Poteau (${pole.px.toFixed(1)}, ${pole.pz.toFixed(1)}) trop proche du carrefour ${cr.id} : ${d.toFixed(2)} m`
      );
    }
  }
});

test('Physique PNJ ↔ Tramway : un PNJ dans une caisse OBB est expulsé proprement hors du gabarit', () => {
  const tramBoxes: Box[] = [
    { x: 10, z: 20, w: TRAM_WIDTH, d: 7.6, h: 3.26, rotY: 0.65, obb: true, solid: true },
  ];
  const inside = pushPointOutOfTramBoxes({ x: 10.2, z: 20.1 }, 0.44, tramBoxes);
  assert.equal(inside.pushed, true, 'Le PNJ à l’intérieur de la cabine doit être expulsé');

  const checkAgain = pushPointOutOfTramBoxes({ x: inside.x, z: inside.z }, 0.44, tramBoxes);
  assert.equal(checkAgain.pushed, false, 'Après expulsion, le PNJ doit être strictement hors de la rame');
});

test('Vitesses voitures et camions réduites (conduite joueur et porteur logistique)', () => {
  const sedan = vehicleSpecFor('sedan');
  const suv = vehicleSpecFor('suv');
  const truck = vehicleSpecFor('truck');
  assert.ok(sedan.maxSpeed <= 28, `Berline trop rapide : ${sedan.maxSpeed} m/s`);
  assert.ok(suv.maxSpeed <= 26, `SUV trop rapide : ${suv.maxSpeed} m/s`);
  assert.ok(truck.maxSpeed <= 17, `Camion trop rapide : ${truck.maxSpeed} m/s`);
  assert.ok(TRUCK_MAX_SPEED_MPS <= 12, `Camion logistique trop rapide : ${TRUCK_MAX_SPEED_MPS} m/s`);
  assert.ok(personalVehicleById('citadine').topSpeedKmh <= 105);
});

test('Pilotage tramway simplifié : avancer/reculer sans bascule de cabine, sans survitesse joueur, avec FU', () => {
  const net = getTramNetwork();
  const track = net.lines.T1.outbound;
  const st = createTramPhysicsState(200, 1);

  // Accélération prolongée en conduite joueur : zéro survitesse et zéro freinage auto de limite de vitesse
  for (let i = 0; i < 400; i++) {
    stepTramPhysics(st, {
      dt: 0.05,
      track,
      clearAheadDist: 200,
      signalAspect: 'proceed',
      distToSignal: 200,
      isPlayer: true,
      driverInput: { throttle: 1, brake: 0 },
    });
  }
  assert.ok(st.speed > 10, `Le tramway joueur doit atteindre une bonne vitesse (${st.speed.toFixed(2)} m/s)`);
  assert.equal(st.overspeed, false, 'Aucune gestion de survitesse côté joueur');
  assert.equal(st.atpIntervening, false, 'Aucun freinage ATP survitesse côté joueur');
  assert.equal(st.reverser, 1);

  // Appui sur Reculer (S) : freine puis recule SANS inverser st.reverser (pas de bascule de cabine)
  for (let i = 0; i < 400; i++) {
    stepTramPhysics(st, {
      dt: 0.05,
      track,
      clearAheadDist: 200,
      signalAspect: 'proceed',
      distToSignal: 200,
      isPlayer: true,
      driverInput: { throttle: 0, brake: 1 },
    });
  }
  assert.ok(st.speed < -2, `Le tramway doit reculer en maintenant S (${st.speed.toFixed(2)} m/s)`);
  assert.equal(st.reverser, 1, 'Reculer ne doit pas téléporter/basculer de cabine');

  // Frein d'urgence (FU) : immobilise la rame
  st.emergencyBrake = true;
  for (let i = 0; i < 120; i++) {
    stepTramPhysics(st, {
      dt: 0.05,
      track,
      clearAheadDist: 200,
      signalAspect: 'proceed',
      distToSignal: 200,
      isPlayer: true,
      driverInput: { throttle: 0, brake: 0 },
    });
  }
  assert.equal(st.speed, 0, 'Le frein d’urgence doit immobiliser la rame');
});

test('Anti-collision T1 / T2 : exclusivité du tronc commun z=0 et des 3 croisements perpendiculaires', () => {
  const net = getTramNetwork();
  const switches = new TramSwitchController(net.switches);
  const ws = net.switches.find((s) => s.id === 'sw-west-south')!;

  // 1. T1 occupe le tronc commun z = 0 ; T2 approche par l'Ouest et doit recevoir ARRÊT
  const t1InTrunk: SwitchUnitProbe = {
    id: 'ai-in-1',
    lineId: 'T1',
    direction: 'inbound',
    s: ws.t1S + 120,
    speed: 10,
    isDepotSiding: false,
    isPlayerDriver: false,
    reverser: 1,
  };
  const t2Approaching: SwitchUnitProbe = {
    id: 'ai-t2-out-1',
    lineId: 'T2',
    direction: 'outbound',
    s: ws.t2S - 45,
    speed: 10,
    isDepotSiding: false,
    isPlayerDriver: false,
    reverser: 1,
  };
  switches.update(0.05, [t1InTrunk, t2Approaching]);
  assert.equal(switches.trunkOwnerLine, 'T1');
  assert.equal(switches.signalForUnit(t2Approaching).aspect, 'stop', 'T2 doit s’arrêter avant le tronc commun occupé par T1');

  // 2. Sur chacun des 3 croisements perpendiculaires T1 × T2, la ligne non prioritaire reçoit ARRÊT
  const diamond = new TramDiamondInterlock(net);
  assert.equal(T1_T2_DIAMOND_CROSSINGS.length, 3);
  for (const z of diamond.zones) {
    const t1AtCross: SwitchUnitProbe = {
      id: 't1-cross',
      lineId: 'T1',
      direction: 'outbound',
      s: z.sByLineDir.T1.outbound - 8,
      speed: 9,
      isDepotSiding: false,
      isPlayerDriver: false,
      reverser: 1,
    };
    const t2NearCross: SwitchUnitProbe = {
      id: 't2-cross',
      lineId: 'T2',
      direction: 'outbound',
      s: z.sByLineDir.T2.outbound - 42,
      speed: 9,
      isDepotSiding: false,
      isPlayerDriver: false,
      reverser: 1,
    };
    diamond.update([t1AtCross, t2NearCross]);
    const sigT1 = diamond.signalForUnit(t1AtCross);
    const sigT2 = diamond.signalForUnit(t2NearCross);
    assert.equal(sigT1.aspect, 'proceed', `T1 prioritaire sur ${z.id}`);
    assert.equal(sigT2.aspect, 'stop', `T2 doit être retenue avant le croisement ${z.id}`);
    assert.ok(sigT2.distToStopLine >= 0 && sigT2.distToStopLine <= 30);
  }
});

test('Post-traitement flou lointain depth-aware : uniforms présents et préservation du ciel', () => {
  assert.ok('tDepth' in ultraOutputShader.uniforms);
  assert.ok('hasDepth' in ultraOutputShader.uniforms);
  assert.ok('blurStart' in ultraOutputShader.uniforms);
  assert.ok('blurEnd' in ultraOutputShader.uniforms);
  assert.ok('blurStrength' in ultraOutputShader.uniforms);
  assert.ok(ultraOutputShader.fragmentShader.includes('bwLinearDepth'));
  assert.ok(ultraOutputShader.fragmentShader.includes('rawD<.9998'));
});
