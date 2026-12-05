import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from 'three';
import {
  BUS_BULB_HEIGHT,
  BUS_LENGTH,
  BUS_LINES,
  BUS_WHEEL_RADIUS,
  BUS_WIDTH,
  getBusNetwork,
  sampleBusRoute,
} from '../src/blackworld/bus-layout.ts';
import { buildBusVisual } from '../src/blackworld/bus-mesh.ts';
import {
  createBusPhysicsState,
  setBusDoor,
  setBusGear,
  setBusKneel,
  stepBusPhysics,
} from '../src/blackworld/bus-physics.ts';
import { BusInfrastructure } from '../src/blackworld/bus-stops.ts';
import { BusSystem } from '../src/blackworld/bus-controller.ts';
import { getBlackowlCity } from '../src/blackworld/city-generator.ts';
import { BUS_LINE_ENEMIES, BUS_NETWORK_NPCS, isHostileWardrobe } from '../src/blackworld/npc-identities.ts';
import { createBlackworldNpcVisual } from '../src/blackworld/npc-visuals.ts';
import { PLAYER_HOUSE_LOT } from '../src/blackworld/player-house-layout.ts';
import { circleBlocked } from '../src/math.ts';
import { disposeModel } from '../src/render/primitives.ts';

test('Réseau Bus B1 & B2 : 2 lignes complémentaires, 18 arrêts, 2 Gares Routières sans chevauchement ni gêne Villa', () => {
  const city = getBlackowlCity();
  const net = getBusNetwork();

  // 4 itinéraires (B1 Aller/Retour + B2 Aller/Retour) couvrant de longs corridors hors Tramway T1 (~2,0 km B1 + ~1,8 km B2)
  assert.ok(net.routes.B1_outbound.length >= 1900, `B1 aller trop courte (${net.routes.B1_outbound.length.toFixed(1)} m)`);
  assert.ok(net.routes.B1_inbound.length >= 1900, `B1 retour trop courte (${net.routes.B1_inbound.length.toFixed(1)} m)`);
  assert.ok(net.routes.B2_outbound.length >= 1600, `B2 aller trop courte (${net.routes.B2_outbound.length.toFixed(1)} m)`);
  assert.ok(net.routes.B2_inbound.length >= 1600, `B2 retour trop courte (${net.routes.B2_inbound.length.toFixed(1)} m)`);

  assert.equal(net.stops.length, 30, 'Le réseau bus doit comporter exactement 30 arrêts (3 gares + 27 stations B1/B2/B3)');
  assert.equal(net.stations.length, 3, '3 Gares Routières complètes (Nord, Sud-Est & Ouest Porte des Cimes)');
  const totalBays = net.stations.reduce((acc, s) => acc + s.bays.length, 0);
  assert.equal(totalBays, 6, '6 baies de départ (6 bus prêts à être pilotés par le joueur)');

  // Aucune des 3 Gares Routières ne doit chevaucher un bâtiment ni sortir des limites du monde BlackWorld
  for (const st of net.stations) {
    assert.ok(Math.abs(st.x) + st.w / 2 <= 845, `Gare ${st.id} déborde en X`);
    assert.ok(Math.abs(st.z) + st.d / 2 <= 845, `Gare ${st.id} déborde en Z`);
    for (const b of city.buildings) {
      const overlap = Math.abs(b.x - st.x) < (b.w + st.w) / 2 && Math.abs(b.z - st.z) < (b.d + st.d) / 2;
      assert.equal(overlap, false, `La gare ${st.id} chevauche le bâtiment ${b.id}`);
    }
  }

  // Aucune avancée d'arrêt de bus ne doit bloquer l'allée privée de la Villa du Joueur
  const dw = PLAYER_HOUSE_LOT.driveway;
  for (const stop of net.stops) {
    for (const bulb of stop.bulbs) {
      const hitsDriveway =
        Math.abs(bulb.x - dw.x) < (bulb.w + dw.w) / 2 + 1.0 &&
        Math.abs(bulb.z - dw.z) < (bulb.d + dw.d) / 2 + 1.0;
      assert.equal(hitsDriveway, false, `L’avancée de l’arrêt ${stop.id} bloque l’allée de la Villa`);
    }
  }

  // Contournement propre des îlots de ronds-points sur les 4 routes
  for (const route of Object.values(net.routes)) {
    for (let s = 0; s <= route.length; s += 5) {
      const pt = sampleBusRoute(route, s);
      for (const rb of city.roundabouts) {
        const d = Math.hypot(pt.x - rb.x, pt.z - rb.z);
        assert.ok(
          d >= rb.islandRadius + 1.1,
          `L’itinéraire ${route.id} (s=${s}) coupe l’îlot du rond-point ${rb.id} (d=${d.toFixed(2)} m)`
        );
      }
    }
  }
});

test('Nœuds piétons bus_stop : tous les 60 emplacements d’attente sont dégagés sur toute la hauteur', () => {
  const city = getBlackowlCity();
  const busNodes = city.navNodes.filter((n) => n.tag === 'bus_stop');
  assert.equal(busNodes.length, 60, '30 arrêts × 2 sens = 60 nœuds bus_stop attendus');

  let blocked = 0;
  for (const n of busNodes) {
    // Le piéton se tient sur l'avancée marchable (BUS_BULB_HEIGHT = 0,22 m)
    if (circleBlocked(n, 0.42, city.map.props, BUS_BULB_HEIGHT + 0.03, 1.63)) {
      blocked++;
    }
  }
  assert.equal(blocked, 0, `${blocked} nœuds bus_stop sont obstrués`);
});

test('Physique hybride du bus 12 m : volant libre Ackermann, verrou portes/PMR, boîte D/N/R et suivi de ligne optionnel', () => {
  const net = getBusNetwork();
  const route = net.routes.B1_outbound;
  const start = sampleBusRoute(route, 60);
  const st = createBusPhysicsState(start.x, start.z, start.yaw);
  st.parkingBrake = false;

  // 1. Verrouillage accélérateur quand portes ouvertes ou agenouillement PMR actif
  assert.equal(setBusDoor(st, 'both', true), true);
  for (let i = 0; i < 30; i++) {
    stepBusPhysics(st, { throttle: 1, brake: 0, steer: 0 }, 0.05, { route, isPlayer: true });
  }
  assert.equal(st.speed, 0, 'Le bus ne doit pas démarrer tant que les portes sont ouvertes');

  // Fermeture portes + accélération franche
  assert.equal(setBusDoor(st, 'both', false), true);
  st.parkingBrake = false;
  for (let i = 0; i < 100; i++) {
    stepBusPhysics(st, { throttle: 1, brake: 0, steer: 0 }, 0.05, { route, isPlayer: true });
  }
  assert.ok(st.speed > 5.0, `Le bus doit accélérer portes fermées (${st.speed.toFixed(2)} m/s)`);

  // 2. Portes, agenouillement et changement de rapport verrouillés en marche (> 2 km/h)
  assert.equal(setBusDoor(st, 'front', true), false, 'Impossible d’ouvrir une porte en roulant');
  assert.equal(setBusKneel(st, true), false, 'Impossible d’agenouiller le bus en roulant');
  assert.equal(setBusGear(st, 'R'), false, 'Impossible de passer en marche arrière en roulant');

  // 3. Conduite hybride : le mode « Suivi de ligne » braque automatiquement pour ramener un bus décalé sur sa voie
  const offsetBus = createBusPhysicsState(start.x + 2.5, start.z, start.yaw);
  offsetBus.parkingBrake = false;
  offsetBus.lineAssist = true;
  for (let i = 0; i < 80; i++) {
    stepBusPhysics(offsetBus, { throttle: 0.7, brake: 0, steer: 0 }, 0.05, { route, isPlayer: true });
  }
  const distAfter = Math.abs(offsetBus.x - sampleBusRoute(route, 60 + offsetBus.odometer).x);
  assert.ok(distAfter < 1.2, `Le suivi de ligne doit ramener le bus vers sa voie (écart restant ${distAfter.toFixed(2)} m)`);

  // 4. Reprise manuelle instantanée au volant : braquer Q (+1) fait tourner le bus même si lineAssist est actif
  const yawBefore = offsetBus.yaw;
  for (let i = 0; i < 20; i++) {
    stepBusPhysics(offsetBus, { throttle: 0.5, brake: 0, steer: 1 }, 0.05, { route, isPlayer: true });
  }
  assert.ok(Math.abs(offsetBus.yaw - yawBefore) > 0.12, 'Le joueur doit toujours pouvoir reprendre le volant manuellement');
});

test('Maillage 3D Bus 12 m & Infrastructure arrêts/gares : roues au sol, volant animé, portes, sangles et libération mémoire', () => {
  const net = getBusNetwork();
  const visual = buildBusVisual('B1', 'B1-TEST');
  const st = createBusPhysicsState(0, 0, 0);
  st.steerAngle = 0.35;
  st.steeringWheelAngle = 1.4;
  st.frontDoorPos = 1;
  st.kneelPos = 1;
  visual.updateVisual(st, 0.016, 0.8, true, false, true);
  visual.root.updateMatrixWorld(true);

  assert.equal(visual.wheels.length, 4, 'Le bus 12 m doit comporter 4 roues');
  assert.equal(visual.frontWheels.length, 2, 'Les 2 roues avant doivent être directrices');
  assert.ok(visual.straps.length >= 10, 'Au moins 10 poignées suspendues animées à bord');
  assert.ok(visual.passengerSlots.length >= 24, 'Au moins 24 emplacements passagers à bord');
  assert.ok(BUS_LENGTH > 11 && BUS_WIDTH > 2.4);

  const wp = new T.Vector3();
  for (const w of visual.wheels) {
    w.getWorldPosition(wp);
    assert.ok(Math.abs(wp.y - BUS_WHEEL_RADIUS) < 1e-4, `Roue mal posée au sol (y=${wp.y.toFixed(4)})`);
  }
  assert.ok(Math.abs(visual.frontWheels[0].rotation.y - 0.35) < 1e-4, 'Les roues avant doivent pivoter avec steerAngle');
  assert.ok(Math.abs(visual.steeringWheel.rotation.z + 1.4) < 1e-4, 'Le volant 3D doit suivre steeringWheelAngle');
  assert.equal(visual.pmrRamp.visible, true, 'La rampe PMR doit être visible lors de l’agenouillement');

  const infra = new BusInfrastructure(net);
  infra.update(0.7);
  assert.ok(infra.root.children.length >= 34, '32 avancées d’arrêts + 2 Gares Routières attendues dans la scène');

  visual.dispose();
  infra.dispose();
});

test('Nouveaux PNJ & Ennemis du réseau bus : tenues non hostiles, noms uniques et modèles 3D valides', () => {
  assert.equal(isHostileWardrobe('bus_driver'), false, 'La tenue bus_driver ne doit jamais être classée hostile');
  assert.equal(isHostileWardrobe('bus_commuter'), false, 'La tenue bus_commuter ne doit jamais être classée hostile');
  assert.ok(BUS_NETWORK_NPCS.length >= 8, 'Au moins 8 nouveaux PNJ voyageurs/chauffeurs nommés');
  assert.ok(BUS_LINE_ENEMIES.length >= 3, 'Au moins 3 ennemis nommés d’arrêts de bus');

  const ids = new Set([...BUS_NETWORK_NPCS, ...BUS_LINE_ENEMIES].map((n) => n.id));
  assert.equal(ids.size, BUS_NETWORK_NPCS.length + BUS_LINE_ENEMIES.length, 'Chaque PNJ bus doit avoir un ID unique');

  // Vérifie que les nouveaux archétypes visuels se construisent sans erreur
  const drv = createBlackworldNpcVisual('citizen', 'owl', 11, { wardrobe: 'bus_driver' });
  const com = createBlackworldNpcVisual('citizen', 'sylva', 12, { wardrobe: 'bus_commuter' });
  assert.ok(drv.root.children.length > 0);
  assert.ok(com.root.children.length > 0);
  disposeModel(drv.root);
  disposeModel(com.root);
});

interface BusMockUnit {
  id: string;
  kind: 'ai' | 'station';
  lineId: string;
  state: { x: number; y: number; z: number; yaw: number; speed: number };
}

function createBusMockGame() {
  const noopProxy = new Proxy({}, { get: () => () => {} });
  return {
    scene: new T.Scene(),
    camera: new T.PerspectiveCamera(75, 16 / 9, 0.05, 600),
    player: { x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: 0, pitch: 0 },
    keys: new Set<string>(),
    touch: { gas: false, brake: false, forward: 0, side: 0 },
    settings: { sensitivity: 1, invertY: false, bindings: { forward: ['KeyZ'], back: ['KeyS'], left: ['KeyQ'], right: ['KeyD'] } },
    gun: { visible: true },
    grounded: true,
    velocityY: 0,
    audio: noopProxy,
    hooks: { event: () => {} },
  } as unknown as import('../src/game.ts').Game;
}

function busUnitsOf(sys: BusSystem): BusMockUnit[] {
  return (sys as unknown as { units: BusMockUnit[] }).units;
}

test('Gare Routière Ouest (Porte des Cimes) : le tableau de départs ne montre que des lignes B3, baies cohérentes et gabarit contenu', () => {
  const net = getBusNetwork();
  const west = net.stations.find((s) => s.id === 'station-ouest-cimes');
  assert.ok(west, 'La gare Ouest Porte des Cimes doit exister');
  assert.ok(west.bays.length >= 1, 'La gare B3 doit exposer au moins une baie');

  // A. Le tableau est construit à partir des baies : toutes doivent être B3 (aucune ligne B1/B2 codée en dur).
  for (const bay of west.bays) {
    assert.equal(bay.lineId, 'B3', `La baie ${bay.id} de la gare B3 ne doit pas être une ligne ${bay.lineId}`);
    const line = BUS_LINES[bay.lineId];
    assert.ok(line && line.outboundLabel && line.inboundLabel, `La ligne ${bay.lineId} doit avoir des libellés de départ`);
  }

  // B. Emprise du bus (gabarit BUS_LENGTH × BUS_WIDTH orienté par yaw) contenue dans l'aire de la gare.
  // Le pad de la gare occupe toujours une emprise monde w (X) × d (Z) : la rotation rotY et
  // l'échange W/D dans buildBusStation se compensent, l'empreinte au sol reste w × d.
  const worldHalfX = west.w * 0.5;
  const worldHalfZ = west.d * 0.5;
  for (const bay of west.bays) {
    const c = Math.abs(Math.cos(bay.yaw));
    const s = Math.abs(Math.sin(bay.yaw));
    // Demi-étendue monde d'un rectangle L×W tourné de yaw.
    const halfX = (BUS_LENGTH * s + BUS_WIDTH * c) * 0.5;
    const halfZ = (BUS_LENGTH * c + BUS_WIDTH * s) * 0.5;
    assert.ok(Math.abs(bay.x - west.x) + halfX <= worldHalfX + 0.6, `Baie ${bay.id} déborde en X de la gare`);
    assert.ok(Math.abs(bay.z - west.z) + halfZ <= worldHalfZ + 0.6, `Baie ${bay.id} déborde en Z de la gare`);
  }
});

test('Bus garés en gare : la pose de baie est conservée au premier pas (plus de snap vertical sur le tablier B3)', () => {
  const city = getBlackowlCity();
  const game = createBusMockGame();
  const sys = new BusSystem(game, city);
  try {
    const parked = busUnitsOf(sys).filter((u) => u.kind === 'station');
    assert.ok(parked.length >= 6, '6 bus garés attendus dans les 3 gares');
    const before = parked.map((u) => ({ id: u.id, x: u.state.x, y: u.state.y, z: u.state.z, yaw: u.state.yaw }));

    // Le joueur reste à l'écart : aucune interaction, on ne fait que laisser tourner la simulation.
    const far = { x: 0, y: 0, z: 0 };
    for (let i = 0; i < 10; i++) sys.update(0.05, far, 0.2, []);

    for (const b of before) {
      const u = parked.find((p) => p.id === b.id)!;
      assert.ok(Math.abs(u.state.x - b.x) < 1e-6, `${b.id} a bougé en X au premier pas (${b.x} → ${u.state.x})`);
      assert.ok(Math.abs(u.state.z - b.z) < 1e-6, `${b.id} a bougé en Z au premier pas (${b.z} → ${u.state.z})`);
      assert.ok(Math.abs(u.state.y - b.y) < 1e-6, `${b.id} a été recalé en Y au premier pas (${b.y} → ${u.state.y})`);
      assert.ok(Math.abs(u.state.yaw - b.yaw) < 1e-6, `${b.id} a pivoté au premier pas`);
    }
  } finally {
    sys.dispose();
  }
});

test('Interaction bus 3D : invite au niveau du bus, refusée au mauvais niveau, et aucune sortie non sûre', () => {
  const city = getBlackowlCity();
  const game = createBusMockGame();
  const sys = new BusSystem(game, city);
  try {
    const stationBus = busUnitsOf(sys).find((u) => u.kind === 'station');
    assert.ok(stationBus);
    const u = stationBus;

    // 1. Joueur au même niveau, sur le bus : l'invite « CONDUIRE » apparaît.
    game.player.x = u.state.x;
    game.player.y = u.state.y;
    game.player.z = u.state.z;
    const sameLevel = sys.promptFor(game.player);
    assert.equal(sameLevel?.kind, 'bus_drive', 'Le joueur au niveau du bus doit pouvoir le conduire');

    // 2. Même X/Z mais mauvais niveau (bus perché) : aucune invite.
    game.player.y = u.state.y + 6;
    const wrongLevel = sys.promptFor(game.player);
    assert.equal(wrongLevel, null, 'Un bus 6 m au-dessus ne doit pas proposer « CONDUIRE » (X/Z identique)');

    // 3. Aucun point de sortie sûr : on embarque, on place le bus en hauteur (sol absent), on tente de descendre.
    game.player.y = u.state.y;
    assert.equal(sys.interact(game.player), true, 'Embarquement au volant');
    assert.equal(sys.isPlayerDriving, true);
    u.state.y += 50; // Aucun sol à ce niveau : worldGroundHeightAt renverra le terrain ~0,6 m.
    const exitAttempt = sys.interact(game.player);
    assert.equal(exitAttempt, true, 'La tentative de sortie est traitée (message d’information)');
    assert.equal(sys.isPlayerDriving, true, 'Sans sortie sûre, le joueur doit rester au volant (pas de dépôt au sol)');
  } finally {
    sys.dispose();
  }
});
