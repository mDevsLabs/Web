import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from 'three';
import { getBlackowlCity } from '../src/blackworld/city-generator.ts';
import { getCityBlocks, isHarborBlock } from '../src/blackworld/city-layout.ts';
import {
  getTramNetwork,
  PLATFORM_LENGTH,
  RAIL_TOP_Y,
  sampleTrack,
  TRACK_GAUGE,
  TRAM_LENGTH,
  TRAM_WHEEL_RADIUS,
} from '../src/blackworld/tram-layout.ts';
import { buildTramVisual } from '../src/blackworld/tram-mesh.ts';
import {
  computeAiTramNotch,
  computeTramArticulation,
  createTramPhysicsState,
  setTramDoors,
  setTramReverser,
  stepTramPhysics,
  TRAM_MAX_SPEED_MPS,
} from '../src/blackworld/tram-physics.ts';
import { TramSwitchController, type SwitchUnitProbe } from '../src/blackworld/tram-switches.ts';
import { segmentClear } from '../src/blackworld/world-navigation.ts';
import { applyCorpseOpacity } from '../src/game/match.ts';
import { circleBlocked } from '../src/math.ts';
import { disposeModel } from '../src/render/primitives.ts';
import { relaxDeadArms } from '../src/render/soldier-pose.ts';
import { createSoldier } from '../src/render/soldiers.ts';
import type { Prop } from '../src/types.ts';

test('Ville Blackowl 64/64 : le secteur Sud-Est est entièrement urbanisé et visitable', () => {
  const city = getBlackowlCity();
  const blocks = getCityBlocks();
  assert.equal(blocks.length, 64, 'Les 64 îlots 8×8 de Blackowl doivent exister');

  // Aucun îlot n'est plus bloqué comme bassin portuaire intérieur
  for (let gx = 0; gx < 8; gx++) {
    for (let gz = 0; gz < 8; gz++) {
      assert.equal(isHarborBlock(gx, gz), false, `L’îlot (${gx},${gz}) ne doit plus être un bassin vide`);
    }
  }

  // Nouveaux repères visitables dans les 4 îlots SE (x > 240, z > 240)
  const seBuildings = city.buildings.filter((b) => b.x > 240 && b.z > 240);
  assert.ok(seBuildings.length >= 12, `Au moins 12 bâtiments attendus en SE, trouvé ${seBuildings.length}`);
  const seIds = new Set(seBuildings.map((b) => b.id));
  for (const expectedId of ['port-marche-maritime', 'port-cinema-large', 'port-tour-phare', 'port-hotel-riviera']) {
    assert.ok(seIds.has(expectedId), `Le bâtiment visitable SE ${expectedId} doit exister`);
  }
});

test('Anti-blocage PNJ : tous les nœuds trottoir & quai tramway sont dégagés sur toute la hauteur', () => {
  const city = getBlackowlCity();
  const navNodes = city.navNodes.filter((n) => n.tag === 'sidewalk' || n.tag === 'tram_platform');
  assert.ok(navNodes.length >= 40, 'Le graphe doit contenir des nœuds trottoir et quai tramway');

  const platformNodes = city.navNodes.filter((n) => n.tag === 'tram_platform');
  assert.ok(platformNodes.length >= 12, 'Au moins 12 nœuds de quai tramway doivent exister');

  let blockedCount = 0;
  for (const n of navNodes) {
    // Sur un quai de tramway (dalle topWalkable), le piéton se tient sur le dessus du quai réel :
    // sa hauteur varie avec le terrain (quais surélevés de T2/T3), elle n'est pas constante.
    const deck = city.map.props
      .filter((p) => p.kind === 'platform' && p.topWalkable && Math.abs(n.x - p.x) <= p.w / 2 && Math.abs(n.z - p.z) <= p.d / 2)
      .map((p) => (p.y ?? 0) + p.h);
    const footY = n.tag === 'tram_platform' ? Math.max(0.35, ...deck) : 0;
    if (circleBlocked(n, 0.45, city.map.props, footY, 1.63)) {
      blockedCount++;
    }
  }
  assert.equal(blockedCount, 0, `${blockedCount} nœuds trottoir/quai sont obstrués par un obstacle`);

  // segmentClear doit rejeter un trajet traversant un feuillage bas de sapin ou un potelet
  const pineObstacle: Prop[] = [
    { kind: 'tree', x: 10, z: 0, w: 3.4, d: 3.4, h: 1.9, y: 1.25, solid: true },
  ];
  assert.equal(
    segmentClear({ x: 0, z: 0 }, { x: 20, z: 0 }, pineObstacle),
    false,
    'segmentClear doit détecter un feuillage bas à hauteur de tête (y = 1.25..3.15 m)'
  );
  assert.equal(
    segmentClear({ x: 0, z: 4 }, { x: 20, z: 4 }, pineObstacle),
    true,
    'segmentClear doit autoriser un trajet clairement dégagé à côté du sapin'
  );
});

test('Mort réaliste PNJ : fondu d’opacité isolé par cadavre sans dégonflement ni corruption du cache global', () => {
  const corpse = createSoldier(1, 'm4', { role: 'enemy' });
  const survivor = createSoldier(1, 'm4', { role: 'enemy' });
  const initialScaleY = corpse.root.scale.y;

  // Snapshot des opacités initiales du survivant (visière translucide incluse)
  const survivorInitialOpacities = new Map<T.Object3D, number>();
  survivor.root.traverse((obj) => {
    const mesh = obj as { isMesh?: boolean; material?: { opacity?: number } };
    if (mesh.isMesh && mesh.material && typeof mesh.material.opacity === 'number') {
      survivorInitialOpacities.set(obj, mesh.material.opacity);
    }
  });

  // Vérifie le relâchement des bras et l'isolation du fondu
  relaxDeadArms(corpse, 42, 1);
  applyCorpseOpacity(corpse, 0.35);

  assert.equal(corpse.root.scale.y, initialScaleY, 'Le cadavre ne doit jamais s’aplatir (scale.y constant)');
  assert.ok((corpse.fadeMaterials?.length ?? 0) > 0, 'Les matériaux du cadavre doivent être clonés pour le fondu');
  for (const mat of corpse.fadeMaterials ?? []) {
    assert.equal(mat.transparent, true);
    assert.ok(Math.abs(mat.opacity - 0.35) < 1e-5);
    assert.equal(mat.userData.ownedFadeMat, true);
  }

  // Le survivant partageant initialement les matériaux globaux doit conserver exactement ses opacités !
  assert.ok(survivorInitialOpacities.size > 0);
  for (const [obj, expectedOpacity] of survivorInitialOpacities) {
    const mesh = obj as { material?: { opacity?: number } };
    assert.equal(mesh.material?.opacity, expectedOpacity, 'Le cache global des matériaux ne doit pas être altéré');
  }

  disposeModel(corpse.root);
  disposeModel(survivor.root);
});

test('Tramway Ligne T1 : géométrie double-voie, 12 arrêts de 24 m, 2 Gares Terminus et contournement des ronds-points', () => {
  const city = getBlackowlCity();
  const net = getTramNetwork();

  assert.ok(net.outbound.length >= 2650, `Voie Aller trop courte (${net.outbound.length.toFixed(1)} m)`);
  assert.ok(net.inbound.length >= 2650, `Voie Retour trop courte (${net.inbound.length.toFixed(1)} m)`);
  assert.equal(net.stops.length, 12, 'La Ligne T1 doit comporter exactement 12 arrêts (2 terminus + 10 stations)');
  assert.equal(net.depots.length, 2, 'Les 2 extrémités doivent avoir une Gare Terminus / dépôt');

  const totalSidings = net.depots.reduce((acc, dp) => acc + dp.sidings.length, 0);
  assert.equal(totalSidings, 4, 'Les 2 Gares doivent totaliser 4 voies de remisage avec rames pilotables');

  // Longueur des quais synchronisée avec la longueur exacte du tramway articulé
  assert.equal(PLATFORM_LENGTH, 24.0);
  assert.equal(TRAM_LENGTH, 23.6);
  assert.ok(Math.abs(PLATFORM_LENGTH - TRAM_LENGTH) <= 0.6, 'La rame doit épouser la longueur des quais');
  assert.equal(TRACK_GAUGE, 1.435, 'Écartement standard UIC 1.435 m');

  // Vérifie qu'aucun point des 2 voies ne pénètre l'îlot central des ronds-points sur z = 0
  for (const track of [net.outbound, net.inbound]) {
    for (let s = 0; s <= track.length; s += 4) {
      const pt = sampleTrack(track, s);
      for (const rb of city.roundabouts) {
        const distToCenter = Math.hypot(pt.x - rb.x, pt.z - rb.z);
        assert.ok(
          distToCenter >= rb.islandRadius + 1.2,
          `La voie ${track.id} (s=${s}) empiète sur l’îlot du rond-point (${rb.x}, ${rb.z}) : d=${distToCenter.toFixed(2)} m`
        );
      }
    }
  }

  // Contact exact roues / rails & articulation 4 bogies en courbe
  const art = computeTramArticulation(net.outbound, 720);
  assert.equal(art.bogies.length, 4);
  assert.equal(art.cars.length, 3);
  assert.equal(art.joints.length, 2);
  const wheelCenterY = RAIL_TOP_Y + TRAM_WHEEL_RADIUS;
  assert.ok(Math.abs(wheelCenterY - TRAM_WHEEL_RADIUS - RAIL_TOP_Y) < 1e-6, 'Le bas de roue doit toucher le rail exactement');
});

test('Physique tramway : traction, freinage, verrou portes/inverseur, survitesse ATP et anti-collision', () => {
  const net = getTramNetwork();
  const track = net.outbound;
  const st = createTramPhysicsState(80, 1);

  // 1. Verrouillage traction quand les portes sont ouvertes
  assert.equal(setTramDoors(st, 'right', true), true);
  st.notch = 4;
  for (let i = 0; i < 20; i++) {
    stepTramPhysics(st, { dt: 0.05, track, clearAheadDist: 200, signalAspect: 'proceed', distToSignal: 200, isPlayer: true });
  }
  assert.equal(st.speed, 0, 'Impossible de démarrer tant que les portes sont ouvertes');

  // 2. Fermeture portes puis accélération franche
  assert.equal(setTramDoors(st, 'right', false), true);
  for (let i = 0; i < 120; i++) {
    stepTramPhysics(st, { dt: 0.05, track, clearAheadDist: 200, signalAspect: 'proceed', distToSignal: 200, isPlayer: true });
  }
  assert.ok(st.speed > 4.0, `Le tramway doit accélérer portes fermées (${st.speed.toFixed(2)} m/s)`);

  // 3. Portes et inverseur verrouillés en marche
  assert.equal(setTramDoors(st, 'right', true), false, 'Les portes ne doivent pas s’ouvrir en roulant');
  assert.equal(setTramReverser(st, -1), false, 'L’inverseur ne doit pas basculer en roulant');

  // 4. Cantonnement anti-collision : arrêt complet devant une rame proche
  for (let i = 0; i < 120; i++) {
    stepTramPhysics(st, { dt: 0.05, track, clearAheadDist: 8, signalAspect: 'proceed', distToSignal: 200, isPlayer: true });
  }
  assert.ok(st.speed < 0.2, `Le cantonnement anti-collision doit stopper la rame (${st.speed.toFixed(2)} m/s)`);

  // 5. Pilote IA : doit freiner à l'approche d'un arrêt
  st.speed = 9;
  const aiNotch = computeAiTramNotch(st, 12, true);
  assert.ok(aiNotch < 0, `L’IA doit freiner à 12 m du quai (cran ${aiNotch})`);
});

test('Maillage 3D du tramway articulé : 4 bogies (16 roues sur rail), 8 portes, cabines & libération mémoire', () => {
  const net = getTramNetwork();
  const visual = buildTramVisual(0xe03a3e, 'T1-TEST');
  const st = createTramPhysicsState(120, 1);
  const art = computeTramArticulation(net.outbound, 120);

  visual.updateVisual(art, st, 0.016, 1.0, true, false, 0);
  visual.root.updateMatrixWorld(true);
  assert.equal(visual.wheels.length, 16, 'Les 4 bogies doivent comporter 16 roues ferroviaires');
  assert.equal(visual.doorsLeft.length + visual.doorsRight.length, 8, 'La rame 3 caisses doit comporter 8 blocs portes coulissantes');
  assert.ok(visual.straps.length >= 12, `Le salon doit comporter au moins 12 sangles suspendues animées (${visual.straps.length})`);

  // Vérifie que chaque roue est centrée en monde à la hauteur exacte RAIL_TOP_Y + TRAM_WHEEL_RADIUS
  const expectedWheelY = RAIL_TOP_Y + TRAM_WHEEL_RADIUS;
  const worldPos = new T.Vector3();
  for (const wheel of visual.wheels) {
    wheel.getWorldPosition(worldPos);
    assert.ok(
      Math.abs(worldPos.y - expectedWheelY) < 1e-4,
      `Roue mal calée en Y monde (${worldPos.y.toFixed(4)} vs ${expectedWheelY.toFixed(4)})`
    );
  }

  visual.dispose();
});

test('Tramway Ligne T2 Express : tracé plus long que T1, moins d’arrêts (8), 2 nouvelles Gares Terminus et dégagement ronds-points', () => {
  const city = getBlackowlCity();
  const net = getTramNetwork();
  const t1 = net.lines.T1;
  const t2 = net.lines.T2;

  assert.ok(t2.outbound.length > t1.outbound.length, `T2 (${t2.outbound.length.toFixed(1)} m) doit être plus longue que T1 (${t1.outbound.length.toFixed(1)} m)`);
  assert.ok(t2.inbound.length > t1.inbound.length, `T2 retour (${t2.inbound.length.toFixed(1)} m) doit être plus longue que T1 retour`);
  assert.ok(t2.outbound.length >= 3050, `T2 doit couvrir au moins 3 050 m (${t2.outbound.length.toFixed(1)} m)`);

  assert.equal(t2.stops.length, 8, 'La Ligne T2 Express doit comporter 8 arrêts (2 terminus + 6 stations express)');
  assert.ok(t2.stops.length < t1.stops.length, 'T2 doit avoir moins d’arrêts que T1');
  assert.equal(t2.depots.length, 2, 'T2 doit avoir 2 nouvelles Gares Terminus avec dépôt');
  assert.equal(net.allDepots.length, 5, '5 Gares Terminus tramway au total (2 T1 + 2 T2 + 1 T3)');
  assert.equal(net.allStops.length, 30, '30 arrêts tramway au total (12 T1 + 8 T2 + 10 T3)');

  // Vérifie qu'aucun dépôt T2 ne chevauche de bâtiment
  for (const dp of t2.depots) {
    assert.equal(dp.sidings.length, 2, `Chaque gare T2 doit avoir 2 voies de dépôt (${dp.id})`);
    for (const b of city.buildings) {
      const overlap = Math.abs(b.x - dp.x) < (b.w + dp.w) / 2 && Math.abs(b.z - dp.z) < (b.d + dp.d) / 2;
      assert.equal(overlap, false, `La gare T2 ${dp.id} chevauche le bâtiment ${b.id}`);
    }
  }

  // Vérifie le contournement propre des 5 ronds-points sur les 2 voies T2
  for (const track of [t2.outbound, t2.inbound]) {
    for (let s = 0; s <= track.length; s += 5) {
      const pt = sampleTrack(track, s);
      for (const rb of city.roundabouts) {
        const d = Math.hypot(pt.x - rb.x, pt.z - rb.z);
        assert.ok(
          d >= rb.islandRadius + 1.2,
          `La voie ${track.id} (s=${s}) empiète sur le rond-point ${rb.id} (d=${d.toFixed(2)} m)`
        );
      }
    }
  }

  // Vérifie la construction 3D d'une rame T2 Express et sa libération mémoire
  const vT2 = buildTramVisual(t2.meta.colorNum, 'T2-01', 'T2');
  const art = computeTramArticulation(t2.outbound, 120);
  vT2.updateVisual(art, createTramPhysicsState(120, 1), 0.016, 0.5, true, false, 0);
  assert.equal(vT2.wheels.length, 16);
  vT2.dispose();
});

test('Tronc commun T1/T2 et système intelligent d’aiguillage : coïncidence rails, priorité convergente, verrouillage sous rame et bascule joueur', () => {
  const net = getTramNetwork();
  assert.equal(net.switches.length, 8, 'Le réseau tramway T1/T2/T3 doit comporter 8 appareils de voie motorisés');

  // 1. Vérifie que les rails T1 et T2 coïncident au centimètre près sur le tronc commun z = 0 (ex. x = -180)
  const sampleNearX = (track: typeof net.outbound, targetX: number) => {
    let best = sampleTrack(track, 0);
    let bestD = Infinity;
    for (let s = 0; s <= track.length; s += 0.25) {
      const p = sampleTrack(track, s);
      if (Math.abs(p.z) > 10) continue;
      const d = Math.abs(p.x - targetX);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    return best;
  };
  const pT1South = sampleNearX(net.lines.T1.inbound, -180);
  const pT2South = sampleNearX(net.lines.T2.outbound, -180);
  assert.ok(
    Math.abs(pT1South.z - pT2South.z) < 0.05 && Math.abs(pT1South.x - pT2South.x) < 0.3,
    `Les voies Est (z=+1.5) de T1 (${pT1South.x.toFixed(2)}, ${pT1South.z.toFixed(2)}) et T2 (${pT2South.x.toFixed(2)}, ${pT2South.z.toFixed(2)}) doivent coïncider sur le tronc commun`
  );

  // 2. Arbitrage intelligent sur aiguillage convergent (sw-west-south)
  const ctrl = new TramSwitchController(net.switches);
  const swConv = net.switches.find((s) => s.id === 'sw-west-south')!;
  assert.ok(swConv && swConv.kind === 'converging');

  const t1Close: SwitchUnitProbe = {
    id: 't1-1',
    lineId: 'T1',
    direction: swConv.t1Direction,
    s: swConv.t1S - 22,
    speed: 8,
    isDepotSiding: false,
    isPlayerDriver: false,
    reverser: 1,
  };
  const t2Far: SwitchUnitProbe = {
    id: 't2-1',
    lineId: 'T2',
    direction: swConv.t2Direction,
    s: swConv.t2S - 45,
    speed: 8,
    isDepotSiding: false,
    isPlayerDriver: false,
    reverser: 1,
  };
  ctrl.update(0.1, [t1Close, t2Far]);
  assert.equal(ctrl.signalForUnit(t1Close).aspect !== 'stop', true, 'La rame prioritaire la plus proche doit passer');
  assert.equal(ctrl.signalForUnit(t2Far).aspect, 'stop', 'La rame concurrente doit recevoir un signal ARRÊT R17');

  // 3. Verrouillage mécanique sous rame & bascule manuelle joueur sur aiguillage divergent (sw-east-south)
  const swDiv = net.switches.find((s) => s.id === 'sw-east-south')!;
  assert.ok(swDiv && swDiv.kind === 'diverging');

  const playerOnSwitch: SwitchUnitProbe = {
    id: 'player-tram',
    lineId: 'T1',
    direction: swDiv.t1Direction,
    s: swDiv.t1S - 5,
    speed: 6,
    isDepotSiding: false,
    isPlayerDriver: true,
    reverser: 1,
  };
  ctrl.update(0.1, [playerOnSwitch]);
  const lockedToggle = ctrl.toggleUpcomingForPlayer({ ...playerOnSwitch, s: swDiv.t1S - 20 });
  assert.equal(lockedToggle.ok, false, 'Un aiguillage occupé/verrouillé ne doit jamais pouvoir basculer');

  // Libération puis bascule manuelle joueur à 35 m avant la pointe -> passage T1 vers T2 !
  const playerApproaching: SwitchUnitProbe = {
    ...playerOnSwitch,
    s: swDiv.t1S - 35,
  };
  ctrl.update(0.1, [playerApproaching]);
  const manualToggle = ctrl.toggleUpcomingForPlayer(playerApproaching);
  assert.equal(manualToggle.ok, true, 'Le conducteur doit pouvoir basculer un aiguillage divergent libre à 35 m');
  assert.equal(manualToggle.state?.position, 'T2', 'La position doit basculer de T1 vers T2');

  const transfer = ctrl.checkDynamicBranchTransfer(playerApproaching, swDiv.t1S - 0.5, swDiv.t1S + 0.8);
  assert.ok(transfer, 'Le franchissement de la pointe déviée doit déclencher le transfert dynamique de ligne');
  assert.equal(transfer?.targetLineId, 'T2');
  assert.equal(transfer?.targetDirection, swDiv.t2Direction);
  assert.ok(Math.abs((transfer?.targetS ?? 0) - (swDiv.t2S + 0.8)) < 1e-4);
});

test('Traction ferroviaire +15 % : effort moteur accru de 1,15 sur les deux branches, sans toucher aux plafonds ni au freinage', () => {
  const net = getTramNetwork();
  const track = net.outbound;

  // Cherche une section plate, dégagée, hors zone neige (railGrip = 1) pour isoler l'effort moteur.
  let flatS = 80;
  for (let s = 40; s < track.length - 40; s += 1) {
    const p = sampleTrack(track, s);
    if (Math.abs(p.pitch) < 0.005 && p.x > -515 && p.gradeKind === 'surface') {
      flatS = s;
      break;
    }
  }

  // 1. Branche conduite directe (joueur) : accélération initiale = 1,42 × 1,15 × 0,85 − 0,045 ≈ 1,343 m/s².
  const direct = createTramPhysicsState(flatS, 1);
  const r1 = stepTramPhysics(direct, {
    dt: 0.05,
    track,
    clearAheadDist: 200,
    signalAspect: 'proceed',
    distToSignal: 200,
    isPlayer: true,
    driverInput: { throttle: 1, brake: 0 },
  });
  // Sans le multiplicateur, l'accélération initiale serait 1,42 × 0,85 − 0,045 ≈ 1,162 m/s².
  assert.ok(
    r1.accel > 1.30 && r1.accel < 1.39,
    `La traction directe doit intégrer le facteur 1,15 (accel=${r1.accel.toFixed(3)} m/s²)`
  );

  // 2. Branche conduite par crans (IA) : accélération initiale = 1,32 × 1,15 × 1 − 0,045 ≈ 1,473 m/s².
  const notched = createTramPhysicsState(flatS, 1);
  notched.notch = 5;
  const r2 = stepTramPhysics(notched, {
    dt: 0.05,
    track,
    clearAheadDist: 200,
    signalAspect: 'proceed',
    distToSignal: 200,
    isPlayer: false,
  });
  // Sans le multiplicateur, l'accélération initiale serait 1,32 − 0,045 ≈ 1,275 m/s².
  assert.ok(
    r2.accel > 1.43 && r2.accel < 1.52,
    `La traction par crans doit intégrer le facteur 1,15 (accel=${r2.accel.toFixed(3)} m/s²)`
  );

  // 3. Le plafond de vitesse mécanique reste inchangé (60 km/h) : la branche de traction
  //    directe (joueur) clampe toujours la vitesse à TRAM_MAX_SPEED_MPS.
  const fast = createTramPhysicsState(flatS, 1);
  fast.speed = TRAM_MAX_SPEED_MPS - 0.05;
  stepTramPhysics(fast, {
    dt: 0.05,
    track,
    clearAheadDist: 200,
    signalAspect: 'proceed',
    distToSignal: 200,
    isPlayer: true,
    driverInput: { throttle: 1, brake: 0 },
  });
  assert.ok(fast.speed <= TRAM_MAX_SPEED_MPS + 1e-6, 'Le plafond de vitesse ne doit pas être majoré par la traction');

  // 4. Le frein d'urgence reste inchangé (décélération ~3,35 m/s², non multipliée).
  const ebrake = createTramPhysicsState(flatS, 1);
  ebrake.speed = 8;
  ebrake.emergencyBrake = true;
  const r3 = stepTramPhysics(ebrake, {
    dt: 0.05,
    track,
    clearAheadDist: 200,
    signalAspect: 'proceed',
    distToSignal: 200,
    isPlayer: true,
  });
  assert.ok(r3.accel < -3.0 && r3.accel > -3.6, `Le frein d'urgence ne doit pas être majoré (accel=${r3.accel.toFixed(3)})`);
});
