import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from 'three';
import { getBiomeLayouts, ZOO_ENCLOSURES } from '../src/blackworld/biome-layouts.ts';
import { getBusNetwork, projectPointOnBusRoute, sampleBusRoute } from '../src/blackworld/bus-layout.ts';
import { buildBusVisual } from '../src/blackworld/bus-mesh.ts';
import { BusInfrastructure } from '../src/blackworld/bus-stops.ts';
import { getBlackowlCity } from '../src/blackworld/city-generator.ts';
import { districtAt } from '../src/blackworld/districts.ts';
import {
  getMetroNetwork,
  METRO_LEVEL_LOWER,
  METRO_LEVEL_UPPER,
  METRO_MEZZANINE_Y,
  METRO_PLATFORM_HEIGHT,
} from '../src/blackworld/metro-layout.ts';
import { buildMetroVisual } from '../src/blackworld/metro-mesh.ts';
import { MetroInfrastructure } from '../src/blackworld/metro-stations.ts';
import {
  RailInterlockingController,
  type RailSwitchSpec,
  type RailUnitProbe,
} from '../src/blackworld/rail-interlocking.ts';
import {
  getGroundCutouts,
  sampleSledTrackField,
  SLED_TRACKS,
  terrainHeightAt,
  TRANSIT_TERRAIN_PADS,
  transitRoadHeightAt,
  type GroundCutoutSpec,
  worldGroundHeightAt,
} from '../src/blackworld/terrain.ts';
import {
  getTramNetwork,
  projectPointOnTrack,
  RAIL_TOP_Y,
  sampleTrack,
  TRAM_WHEEL_RADIUS,
} from '../src/blackworld/tram-layout.ts';
import { buildTramVisual } from '../src/blackworld/tram-mesh.ts';
import { computeMetroArticulation, createTramPhysicsState } from '../src/blackworld/tram-physics.ts';
import { TramInfrastructure } from '../src/blackworld/tram-rails.ts';
import { transitSurface } from '../src/blackworld/transit-surfaces.ts';
import {
  checkObbOverlap3D,
  predictForwardClearance3D,
  resolveVehicleImpact,
} from '../src/blackworld/vehicle-collision-3d.ts';
import { moveCharacter } from '../src/character-physics.ts';
import { circleBlocked } from '../src/math.ts';
import { supportHeight, verticalStep } from '../src/traversal.ts';

test('Bus Ligne B3 (Grand Tour 4 Biomes) : relief 3D doux, tunnels noirs sous luges, esplanade terrassée & zéro intrusion Bio-Zoo', () => {
  const city = getBlackowlCity();
  const net = getBusNetwork();
  const b3Out = net.routes.B3_outbound;
  const b3In = net.routes.B3_inbound;

  assert.ok(b3Out.length >= 4200, `B3 aller trop courte (${b3Out.length.toFixed(1)} m)`);
  assert.ok(b3In.length >= 4200, `B3 retour trop courte (${b3In.length.toFixed(1)} m)`);

  const biomesSeen = new Set<string>();
  let maxSlope = 0;
  let hasElevated = false;
  let hasTunnel = false;
  let hasBridgeOrViaduct = false;

  for (let i = 1; i < b3Out.points.length; i++) {
    const a = b3Out.points[i - 1];
    const b = b3Out.points[i];
    const ds = Math.max(0.01, b.s - a.s);
    const slope = Math.abs((b.y - a.y) / ds);
    if (slope > maxSlope) maxSlope = slope;
    if (b.y > 4.0) hasElevated = true;
    if (b.gradeKind === 'tunnel') hasTunnel = true;
    if (b.gradeKind === 'bridge' || b.gradeKind === 'viaduct') hasBridgeOrViaduct = true;
    biomesSeen.add(districtAt(b.x, b.z));

    for (const tr of SLED_TRACKS) {
      const f = sampleSledTrackField(b.x, b.z, tr);
      if (f.dist < tr.width * 0.5) {
        assert.ok(
          b.y <= f.trackY - 4.2,
          `B3 (${b.x.toFixed(1)}, ${b.z.toFixed(1)}) trop proche de la piste ${tr.id}`
        );
      }
    }

    for (const enc of ZOO_ENCLOSURES) {
      const inside = b.x > enc.minX + 1 && b.x < enc.maxX - 1 && b.z > enc.minZ + 1 && b.z < enc.maxZ - 1;
      assert.equal(inside, false, `B3 traverse l’enclos Bio-Zoo ${enc.name}`);
    }
  }

  for (const biome of ['montagnes_ouest', 'zoo_sud', 'foret_est', 'lac_nord']) {
    assert.ok(biomesSeen.has(biome), `La Ligne B3 doit desservir le biome ${biome}`);
  }
  assert.ok(maxSlope <= 0.115, `Pente maximale B3 excessive : ${(maxSlope * 100).toFixed(1)} %`);
  assert.equal(hasElevated, true);
  assert.equal(hasTunnel, true);
  assert.equal(hasBridgeOrViaduct, true);

  // Vérifie le terrassement plat de la 3e Gare Routière Ouest Porte des Cimes
  const westStation = net.stations.find((s) => s.id === 'station-ouest-cimes');
  assert.ok(westStation, 'La 3e Gare Routière Ouest Porte des Cimes doit exister');
  let minPadY = Infinity;
  let maxPadY = -Infinity;
  for (let x = westStation.x - 6; x <= westStation.x + 6; x += 3) {
    for (let z = westStation.z - 20; z <= westStation.z + 20; z += 4) {
      const hy = terrainHeightAt(x, z);
      if (hy < minPadY) minPadY = hy;
      if (hy > maxPadY) maxPadY = hy;
    }
  }
  assert.ok(
    maxPadY - minPadY < 0.25,
    `L’esplanade Porte des Cimes doit être plane (variation ${(maxPadY - minPadY).toFixed(2)} m)`
  );

  // Portails de tunnels alpins enregistrés dans les découpes de terrain
  assert.ok(
    getGroundCutouts().some((c) => c.id.startsWith('b3-tunnel-portal-')),
    'Les entrées de tunnels alpins B3 doivent découper le terrain en vrais portails ouverts'
  );

  const midPt = sampleBusRoute(b3Out, b3Out.length * 0.25);
  const deckY = transitRoadHeightAt(midPt.x, midPt.z);
  assert.ok(deckY !== null && Math.abs(deckY - midPt.y) < 1.5);

  for (const b of city.buildings) {
    const overlap =
      Math.abs(b.x - westStation.x) < (b.w + westStation.w) / 2 &&
      Math.abs(b.z - westStation.z) < (b.d + westStation.d) / 2;
    assert.equal(overlap, false, `Gare Ouest Cimes chevauche le bâtiment ${b.id}`);
  }

  const vis = buildBusVisual('B3', 'B3-01');
  assert.equal(vis.wheels.length, 4);
  vis.dispose();
  const infra = new BusInfrastructure(net);
  infra.update(0.5);
  infra.dispose();
});

test('Tramway Ligne T3, terrassement Gare Val des Cimes, recalage arrêts hors carrefours & zéro arbre dans les arrêts', () => {
  const city = getBlackowlCity();
  const net = getTramNetwork();
  const t3 = net.lines.T3;

  assert.ok(t3.outbound.length >= 4000, `T3 aller trop courte (${t3.outbound.length.toFixed(1)} m)`);
  assert.equal(t3.stops.length, 10);
  assert.equal(t3.depots.length, 1);

  // 1. Vérifie que le terrain sous la Gare & Dépôt Val des Cimes est 100 % plat (aucune colline dans les rames !)
  const dp = t3.depots[0];
  let minY = Infinity;
  let maxY = -Infinity;
  for (let x = dp.x - 32; x <= dp.x + 32; x += 4) {
    for (let z = dp.z - 8; z <= dp.z + 8; z += 4) {
      const hy = terrainHeightAt(x, z);
      if (hy < minY) minY = hy;
      if (hy > maxY) maxY = hy;
    }
  }
  assert.ok(
    maxY - minY < 0.25 && Math.abs(maxY - (dp.y ?? 0)) < 0.25,
    `Le dépôt T3 Val des Cimes doit reposer sur une esplanade terrassée plate (min=${minY.toFixed(2)}, max=${maxY.toFixed(2)}, depotY=${dp.y})`
  );

  // 2. Vérifie que les 2 arrêts corrigés (`tram-t2-braise-sud` & `tram-t3-sylva-nord`) et tous les arrêts T3/B3 sont hors carrefours urbains (>= 32 m)
  const gridCoords = [-480, -360, -240, -120, 0, 120, 240, 360, 480];
  const checkAwayFromIntersections = (id: string, x: number, z: number) => {
    if (Math.abs(x) > 490 || Math.abs(z) > 490) return;
    for (const gx of gridCoords) {
      for (const gz of gridCoords) {
        const d = Math.hypot(x - gx, z - gz);
        assert.ok(d >= 32, `L’arrêt ${id} (${x}, ${z}) est trop proche du carrefour (${gx}, ${gz}) : ${d.toFixed(1)} m`);
      }
    }
  };
  for (const st of [...net.lines.T2.stops, ...t3.stops]) {
    checkAwayFromIntersections(st.id, st.x, st.z);
  }
  for (const st of getBusNetwork().stops.filter((s) => s.lineId === 'B3')) {
    checkAwayFromIntersections(st.id, st.x, st.z);
  }

  // 3. Zéro arbre des 4 biomes dans les arrêts, gares ou corridors T3 / B3 / Métro !
  const biomes = getBiomeLayouts();
  for (const tree of biomes.trees) {
    for (const st of t3.stops) {
      if (Math.abs(st.x) < 495 && Math.abs(st.z) < 495) continue;
      assert.ok(
        Math.hypot(tree.x - st.x, tree.z - st.z) >= 12,
        `Un arbre (${tree.x.toFixed(1)}, ${tree.z.toFixed(1)}) empiète sur l’arrêt T3 ${st.id}`
      );
    }
    assert.ok(
      Math.hypot(tree.x - dp.x, tree.z - dp.z) >= 14,
      `Un arbre (${tree.x.toFixed(1)}, ${tree.z.toFixed(1)}) empiète sur le dépôt T3 Val des Cimes`
    );
    for (const st of getBusNetwork().stops.filter((s) => s.lineId === 'B3')) {
      assert.ok(
        Math.hypot(tree.x - st.x, tree.z - st.z) >= 12,
        `Un arbre (${tree.x.toFixed(1)}, ${tree.z.toFixed(1)}) empiète sur l’arrêt B3 ${st.id}`
      );
    }
  }

  // 4. Portails de tunnels alpins T3 & textures HD
  assert.ok(
    getGroundCutouts().some((c) => c.id.startsWith('t3-tunnel-portal-')),
    'Les portails de tunnels alpins T3 doivent être enregistrés dans getGroundCutouts'
  );
  const ownedTex: T.Texture[] = [];
  for (const kind of ['ballast', 'sleeper', 'metro_tile', 'granite'] as const) {
    assert.doesNotThrow(() => transitSurface(kind, ownedTex));
  }
  for (const tex of ownedTex) tex.dispose();

  const vis = buildTramVisual(t3.meta.colorNum, 'T3-01', 'T3');
  assert.equal(vis.wheels.length, 16);
  vis.dispose();
  const infra = new TramInfrastructure(net);
  infra.dispose();
});

test('Métro 100 % souterrain : multi-entrées, mezzanine, portes palières, escalators, physique piétonne simulée & 6 pavillons historiques intacts', () => {
  const city = getBlackowlCity();
  const metro = getMetroNetwork();

  assert.equal(Object.keys(metro.lines).length, 3);
  // 3 ateliers historiques (Cimes, Lac Boréal, Braise) + 3 tiroirs-garages aux terminus opposés.
  assert.equal(metro.allDepots.length, 6);

  // 1. TOUTES les stations et TOUS les dépôts sont 100 % souterrains (zéro viaduc aérien !)
  for (const st of metro.allStations) {
    assert.equal(st.isElevated, false, `La station ${st.id} doit être 100 % souterraine`);
    assert.ok(st.y <= -9.0, `La station ${st.id} doit être sous terre (y=${st.y})`);
    assert.equal(st.psdWalls.length, 2, `La station ${st.id} doit avoir 2 façades de portes palières vitrées`);
    assert.equal(st.internalFlights.length, 2, `La station ${st.id} doit avoir 2 descentes mezzanine → quais`);
    if (st.hasMezzanine) {
      assert.ok(st.entrances.length >= 2, `La station ${st.id} doit offrir au moins 2 bouches d’accès (${st.entrances.length})`);
    }
  }
  for (const dp of metro.allDepots) {
    assert.ok(dp.y <= -9.0, `Le dépôt ${dp.id} doit être 100 % souterrain (y=${dp.y})`);
  }
  assert.ok(metro.escalators.length >= 40, `Au moins 40 voies d’escalators fonctionnels attendues (${metro.escalators.length})`);

  // 2. Les 6 pavillons historiques `metro_station` restent intacts et aucune nouvelle bouche n'empiète dessus
  const legacyMetroBuildings = city.buildings.filter((b) => b.archetype === 'metro_station');
  assert.equal(legacyMetroBuildings.length, 6, 'Les 6 pavillons historiques metro_station doivent rester intacts');
  for (const cutout of metro.portalCutouts) {
    for (const legacy of legacyMetroBuildings) {
      const overlap =
        Math.abs(cutout.x - legacy.x) < (cutout.w + legacy.w) * 0.5 + 0.5 &&
        Math.abs(cutout.z - legacy.z) < (cutout.d + legacy.d) * 0.5 + 0.5;
      assert.equal(overlap, false, `La bouche ${cutout.stationId} chevauche le pavillon historique ${legacy.id}`);
    }
  }

  // 3. SIMULATION PHYSIQUE RÉELLE : un joueur descend à pied depuis la surface (y = 0)
  //    → Escalier doux Nord → Mezzanine (-4,2 m) → Escalier interne → Quai M1 (-8,56 m)
  //    → Puis remonte jusqu'en surface (y = 0) SANS JAMAIS SE BLOQUER !
  const owlM1 = metro.allStations.find((s) => s.id === 'm1-owl-centre')!;
  assert.ok(owlM1 && owlM1.entrances.length === 4, 'Grande Gare Centrale Owl doit disposer de 4 bouches d’accès');
  const northEnt = owlM1.entrances.find((e) => e.cardinal === 'N')!;
  const platFlight = owlM1.internalFlights[0];
  const platTopY = METRO_LEVEL_UPPER + METRO_PLATFORM_HEIGHT;

  const walkTo = (
    pos: { x: number; y: number; z: number },
    tx: number,
    tz: number,
    maxSteps = 260
  ): { x: number; y: number; z: number } => {
    let cur = { ...pos };
    let vy = 0;
    let grounded = true;
    for (let step = 0; step < maxSteps; step++) {
      const dx = tx - cur.x;
      const dz = tz - cur.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.45) break;
      const moveLen = Math.min(dist, 0.22);
      const moved = moveCharacter(
        cur,
        (dx / dist) * moveLen,
        (dz / dist) * moveLen,
        0.36,
        city.map.props,
        city.map.width,
        city.map.depth,
        1.63,
        grounded,
        undefined,
        undefined,
        0.38,
        city.map.groundHeight
      );
      const v = verticalStep(moved, vy, grounded, 0.04, city.map.props, 1.63, city.map.groundHeight);
      cur = { x: moved.x, y: v.y, z: moved.z };
      vy = v.velocity;
      grounded = v.grounded;
      // Vérifie qu'aucune marche ni plafond ne déclenche `ceilingBlocked` pendant la traversée !
      const ceilHit = circleBlocked(cur, 0.34, city.map.props, cur.y + 0.95, 0.72);
      assert.equal(
        ceilHit,
        false,
        `ceilingBlocked déclenché en (${cur.x.toFixed(2)}, ${cur.y.toFixed(2)}, ${cur.z.toFixed(2)})`
      );
    }
    return cur;
  };

  // Départ en surface juste devant la bouche Nord → descente en Mezzanine (-4,2 m)
  let sim = { x: northEnt.x, y: 0, z: northEnt.z - 0.6 };
  sim = walkTo(sim, owlM1.x, owlM1.z);
  assert.ok(
    Math.hypot(sim.x - owlM1.x, sim.z - owlM1.z) < 1.0 && Math.abs(sim.y - METRO_MEZZANINE_Y) < 0.35,
    `Le joueur doit atteindre librement la Mezzanine (-4,2 m), position obtenue (${sim.x.toFixed(2)}, ${sim.y.toFixed(2)}, ${sim.z.toFixed(2)})`
  );

  // Traversée de la Mezzanine vers le départ de l'escalier quai → descente sur le quai M1 (-8,56 m)
  sim = walkTo(sim, platFlight.topX - 1.0, platFlight.topZ);
  sim = walkTo(sim, platFlight.botX + 1.0, platFlight.botZ);
  assert.ok(
    Math.abs(sim.y - platTopY) < 0.35,
    `Le joueur doit atteindre librement le quai M1 (${platTopY} m), obtenu y=${sim.y.toFixed(2)} m`
  );

  // Remontée complète Quai M1 → Mezzanine → Surface (y = 0) sans jamais être bloqué !
  sim = walkTo(sim, platFlight.topX - 1.2, platFlight.topZ);
  assert.ok(Math.abs(sim.y - METRO_MEZZANINE_Y) < 0.35, `Remontée vers Mezzanine échouée (y=${sim.y.toFixed(2)})`);
  sim = walkTo(sim, owlM1.x, owlM1.z);
  sim = walkTo(sim, northEnt.x, northEnt.z - 1.2);
  assert.ok(Math.abs(sim.y - 0) < 0.35, `Remontée complète vers la surface échouée (y=${sim.y.toFixed(2)})`);

  // Niveau inférieur M2 Owl (-14,5 m) également supporté par `worldGroundHeightAt` + `supportHeight`
  const owlM2 = metro.allStations.find((s) => s.id === 'm2-owl-centre')!;
  const groundM2 = worldGroundHeightAt(owlM2.platforms[0].waitPoint.x, owlM2.platforms[0].waitPoint.z, METRO_LEVEL_LOWER + 1.0);
  assert.ok(groundM2 <= METRO_LEVEL_LOWER + 1.2 && groundM2 >= METRO_LEVEL_LOWER - 0.5);
  const supM2 = supportHeight(
    { x: owlM2.platforms[0].waitPoint.x, z: owlM2.platforms[0].waitPoint.z },
    METRO_LEVEL_LOWER + 1.1,
    city.map.props,
    city.map.groundHeight
  );
  assert.ok(Math.abs(supM2 - (METRO_LEVEL_LOWER + METRO_PLATFORM_HEIGHT)) < 0.25);

  // Rame 4 caisses (20 roues sur rail) + construction/destruction complète de MetroInfrastructure
  const vis = buildMetroVisual('M1', 'M1-TEST');
  const st = createTramPhysicsState(420, 1);
  const art = computeMetroArticulation(metro.lines.M1.outbound, 420);
  vis.updateVisual(art, st, 0.016, true, false, 0);
  vis.root.updateMatrixWorld(true);
  assert.equal(vis.wheels.length, 20);
  const wp = new T.Vector3();
  for (let b = 0; b < 5; b++) {
    const expectedY = art.bogies[b].y + RAIL_TOP_Y + TRAM_WHEEL_RADIUS;
    for (let k = 0; k < 4; k++) {
      vis.wheels[b * 4 + k].getWorldPosition(wp);
      assert.ok(Math.abs(wp.y - expectedY) < 0.005);
    }
  }
  vis.dispose();

  const infra = new MetroInfrastructure(metro);
  infra.update(
    metro.switches.map((spec) => ({
      spec,
      positionRole: 'primary' as const,
      positionLineId: spec.primaryBranch.lineId,
      bladeLerp: 0,
      lockedByUnitId: null,
      priorityUnitId: null,
      manualOverrideRole: null,
      sharedSectionOwnerId: null,
    })),
    { x: owlM1.x, y: owlM1.y + 1, z: owlM1.z },
    0.016,
    new Map([[`${owlM1.id}:outbound`, 1]]),
    () => 12
  );
  infra.dispose();
});

test('Anti-transpercement OBB 3D universel : détection Bus/Tram même altitude, séparation Métro souterrain & réponse d’impact', () => {
  // 1. Bus & Tramway au même niveau (y = 0) en contact oblique -> collision détectée avec normale SAT
  const busObb = { x: 0, y: 0.3, z: 0, hw: 1.25, h: 2.8, hd: 5.9, yaw: 0 };
  const tramSameLevel = { x: 2.1, y: 0.2, z: 1.0, hw: 1.2, h: 3.1, hd: 4.0, yaw: Math.PI / 4 };
  const hit = checkObbOverlap3D(busObb, tramSameLevel);
  assert.ok(hit && hit.pen > 0, 'Une collision OBB 3D entre bus et tramway au même niveau doit être détectée');

  // 2. Métro souterrain (-9,5 m) juste sous le bus (0 m) -> AUCUNE collision !
  const metroBelow = { ...tramSameLevel, y: -9.5 };
  assert.equal(
    checkObbOverlap3D(busObb, metroBelow),
    null,
    'Un métro souterrain à -9,5 m ne doit jamais collisionner avec un bus en surface'
  );

  // 3. Prédiction de distance libre devant un tramway face à un bus en travers des rails
  const obstacles = [
    { kind: 'bus' as const, x: 0, y: 0, z: 18, w: 2.5, h: 3.1, d: 11.8, rotY: Math.PI / 2 },
    { kind: 'metro' as const, x: 0, y: -9.5, z: 6, w: 2.6, h: 3.4, d: 8.0, rotY: 0 },
  ];
  const clr = predictForwardClearance3D({ x: 0, y: 0, z: 0 }, 0, 1.5, 40, obstacles, 2.5);
  assert.ok(clr.blockingBox === obstacles[0], 'Le tramway doit détecter le bus en surface et ignorer le métro souterrain');
  assert.ok(clr.dist >= 15 && clr.dist <= 17.2, `Distance prédite incohérente (${clr.dist.toFixed(2)} m)`);

  // 4. Réponse physique d'impact (amortit et repousse sans jamais traverser)
  const imp = resolveVehicleImpact(10, 0, 0, -1, 0.22);
  assert.ok(imp.nextSpeed < 0 && imp.impactStrength > 0.5, 'L’impact frontal doit amortir et repousser le véhicule');
});

test('RailInterlockingController déterministe & Bancs assisables [E] (Bus, Tram, Métro)', () => {
  const specs: RailSwitchSpec[] = [
    {
      id: 'sw-conv',
      label: 'Jonction Principale',
      network: 'metro',
      kind: 'converging',
      x: 0,
      y: -9.5,
      z: 0,
      yaw: 0,
      divergeSign: 1,
      primaryBranch: { lineId: 'M1', direction: 'outbound', s: 200 },
      secondaryBranch: { lineId: 'M3', direction: 'outbound', s: 300 },
      sharedSectionId: 'shared-tube',
      conflictGroup: 'cg-west',
      holdDistance: 14,
    },
    {
      id: 'sw-div',
      label: 'Bifurcation Est',
      network: 'metro',
      kind: 'diverging',
      x: 120,
      y: -9.5,
      z: 0,
      yaw: 0,
      divergeSign: 1,
      primaryBranch: { lineId: 'M1', direction: 'outbound', s: 320 },
      secondaryBranch: { lineId: 'M3', direction: 'outbound', s: 420 },
      sharedSectionId: 'shared-tube',
      conflictGroup: 'cg-west',
      holdDistance: 14,
    },
  ];
  const ctrl = new RailInterlockingController(specs, { approachDist: 75, lockBefore: 18, lockAfter: 24 });
  const m1Main: RailUnitProbe = {
    id: 'm1-01',
    lineId: 'M1',
    direction: 'outbound',
    s: 145,
    speed: 10,
    isDepotSiding: false,
    isPlayerDriver: false,
    reverser: 1,
  };
  const m3SecCloser: RailUnitProbe = {
    id: 'm3-01',
    lineId: 'M3',
    direction: 'outbound',
    s: 272,
    speed: 10,
    isDepotSiding: false,
    isPlayerDriver: false,
    reverser: 1,
  };
  ctrl.update(0.1, [m1Main, m3SecCloser]);
  assert.equal(ctrl.signalForUnit(m1Main).aspect, 'proceed');
  assert.equal(ctrl.signalForUnit(m3SecCloser).aspect, 'stop');

  const city = getBlackowlCity();
  assert.ok(city.seats.filter((s) => s.id.startsWith('seat-bus-')).length >= 40);
  assert.ok(city.seats.filter((s) => s.id.startsWith('seat-tram-')).length >= 40);
  assert.ok(city.seats.filter((s) => s.id.startsWith('seat-metro-')).length >= 30);
});

test('Audit exhaustif 17 stations de métro : descente ET remontée fluides sur 100 % des escaliers fixes et escalators (zéro mur invisible)', () => {
  const city = getBlackowlCity();
  const metro = getMetroNetwork();

  const walkLinear = (
    startX: number,
    startY: number,
    startZ: number,
    endX: number,
    endZ: number,
    maxSteps = 220
  ): { x: number; y: number; z: number } => {
    let cur = { x: startX, y: startY, z: startZ };
    let vy = 0;
    let grounded = true;
    for (let step = 0; step < maxSteps; step++) {
      const dx = endX - cur.x;
      const dz = endZ - cur.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.35) break;
      const moveLen = Math.min(dist, 0.22);
      const moved = moveCharacter(
        cur,
        (dx / dist) * moveLen,
        (dz / dist) * moveLen,
        0.36,
        city.map.props,
        city.map.width,
        city.map.depth,
        1.63,
        grounded,
        undefined,
        undefined,
        0.38,
        city.map.groundHeight
      );
      const v = verticalStep(moved, vy, grounded, 0.04, city.map.props, 1.63, city.map.groundHeight);
      cur = { x: moved.x, y: v.y, z: moved.z };
      vy = v.velocity;
      grounded = v.grounded;
    }
    return cur;
  };

  let checkedCount = 0;
  const failures: string[] = [];

  for (const st of metro.allStations) {
    const flights = [...st.entrances.map((e) => e.flight), ...st.internalFlights];
    for (const fl of flights) {
      // Vecteur latéral droit (identique à `appendStairFlight` dans `metro-layout.ts`)
      const rx = -fl.dirZ;
      const rz = fl.dirX;
      // Trois voies testées : escalier fixe (-0,24 w), escalator descente (+0,14 w), escalator montée (+0,38 w)
      const lanes: { label: string; offset: number }[] = fl.hasEscalators
        ? [
            { label: 'escalier-fixe', offset: -fl.width * 0.24 },
            { label: 'escalator-descente', offset: fl.width * 0.14 },
            { label: 'escalator-montée', offset: fl.width * 0.38 },
          ]
        : [{ label: 'escalier-fixe', offset: 0 }];

      for (const ln of lanes) {
        const topX = fl.topX - fl.dirX * 0.8 + rx * ln.offset;
        const topZ = fl.topZ - fl.dirZ * 0.8 + rz * ln.offset;
        const botX = fl.botX + fl.dirX * 0.8 + rx * ln.offset;
        const botZ = fl.botZ + fl.dirZ * 0.8 + rz * ln.offset;

        // 1. Descente complète
        checkedCount++;
        const downRes = walkLinear(topX, fl.topY, topZ, botX, botZ);
        if (Math.hypot(downRes.x - botX, downRes.z - botZ) > 0.9 || Math.abs(downRes.y - fl.botY) > 0.65) {
          failures.push(
            `DESCENTE ${st.id}/${fl.id}/${ln.label} bloquée à (${downRes.x.toFixed(1)}, ${downRes.y.toFixed(2)}, ${downRes.z.toFixed(1)}) cible=(${botX.toFixed(1)}, ${fl.botY.toFixed(2)}, ${botZ.toFixed(1)})`
          );
        }

        // 2. Remontée complète
        checkedCount++;
        const upRes = walkLinear(botX, fl.botY, botZ, topX, topZ);
        if (Math.hypot(upRes.x - topX, upRes.z - topZ) > 0.9 || Math.abs(upRes.y - fl.topY) > 0.65) {
          failures.push(
            `REMONTÉE ${st.id}/${fl.id}/${ln.label} bloquée à (${upRes.x.toFixed(1)}, ${upRes.y.toFixed(2)}, ${upRes.z.toFixed(1)}) cible=(${topX.toFixed(1)}, ${fl.topY.toFixed(2)}, ${topZ.toFixed(1)})`
          );
        }
      }
    }
  }

  assert.ok(checkedCount >= 300, `Au moins 300 trajets d’escaliers/escalators attendus (${checkedCount})`);
  assert.deepEqual(failures, [], `Échecs escaliers/escalators :\n${failures.slice(0, 10).join('\n')}`);
});

/** Emprise horizontale tournée d'une découpe de terrain. */
function isInsideCutoutXZ(
  cutout: GroundCutoutSpec,
  x: number,
  z: number
): boolean {
  const dx = x - cutout.x;
  const dz = z - cutout.z;
  const rot = cutout.rotY ?? 0;
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  const lx = cos * dx + sin * dz;
  const lz = -sin * dx + cos * dz;
  return Math.abs(lx) <= cutout.w * 0.5 && Math.abs(lz) <= cutout.d * 0.5;
}

/** Test d'appartenance au volume tourné d'une découpe de terrain. */
function isInsideCutout(
  cutout: GroundCutoutSpec,
  x: number,
  y: number,
  z: number
): boolean {
  if (cutout.minY !== undefined && y <= cutout.minY) return false;
  if (cutout.maxY !== undefined && y >= cutout.maxY) return false;
  return isInsideCutoutXZ(cutout, x, z);
}

test('Portails de tunnels T3/B3 : découpe décalée dans l’ouvrage, esplanade préservée', () => {
  const tram = getTramNetwork();
  const bus = getBusNetwork();
  const tramTrack = tram.lines.T3.outbound;
  const busRoute = bus.routes.B3_outbound;
  const portals = getGroundCutouts().filter(
    (cutout) =>
      cutout.id.startsWith('t3-tunnel-portal-') ||
      cutout.id.startsWith('b3-tunnel-portal-')
  );

  assert.ok(
    portals.length >= 20,
    `Les 28 portails T3/B3 attendus doivent être enregistrés (${portals.length} trouvés)`
  );

  for (const cutout of portals) {
    const isTram = cutout.id.startsWith('t3-');
    const nearest = isTram
      ? projectPointOnTrack(tramTrack, cutout.x, cutout.z)
      : projectPointOnBusRoute(busRoute, cutout.x, cutout.z);
    const sample = isTram
      ? sampleTrack(tramTrack, nearest.s)
      : sampleBusRoute(busRoute, nearest.s);

    assert.equal(
      sample.gradeKind,
      'tunnel',
      `${cutout.id} doit être centré dans le tunnel, pas sur l’approche (${sample.gradeKind})`
    );
    assert.ok(cutout.minY !== undefined, `${cutout.id} doit borner sa base`);
    // Les deux sens passent dans le même portail : le plancher doit passer
    // sous les deux voies, et aucune approche de surface ne doit être coupée.
    const approachPoints = isTram ? tramTrack.points : busRoute.points;
    const points = isTram
      ? [...approachPoints, ...tram.lines.T3.inbound.points]
      : [...approachPoints, ...bus.routes.B3_inbound.points];
    // Le centre de la boîte est à demi-profondeur dans le tunnel ; comparer
    // `minY` au rail du centre pénalise à tort une pente régulière. On prend
    // plutôt le rail le plus bas DANS l'emprise : le plancher de la découpe
    // doit rester au niveau de ce rail (pas 1 m sous lui comme avant).
    let minRailInBox = Infinity;
    for (const point of points) {
      if (!isInsideCutoutXZ(cutout, point.x, point.z)) continue;
      minRailInBox = Math.min(minRailInBox, point.y);
    }
    assert.ok(
      Number.isFinite(minRailInBox),
      `${cutout.id} doit contenir au moins un point de voie`
    );
    assert.ok(
      (cutout.minY ?? 0) <= minRailInBox + 0.05,
      `${cutout.id} doit garder son plancher sous le rail (${cutout.minY} > ${minRailInBox + 0.05})`
    );
    assert.ok(
      (cutout.minY ?? 0) >= minRailInBox - 0.75,
      `${cutout.id} creuse un puits sous le rail (${cutout.minY} < ${minRailInBox - 0.75})`
    );
    let nearestSurface = Infinity;
    for (const point of approachPoints) {
      if (point.gradeKind === 'tunnel') continue;
      nearestSurface = Math.min(
        nearestSurface,
        Math.hypot(point.x - cutout.x, point.z - cutout.z)
      );
    }

    // L'ancienne découpe était centrée sur le point de transition : son bord
    // extérieur tombait à ~2,5 m du dernier point de surface, contre 4,75 m
    // (T3) ou 5,75 m (B3) attendus après le décalage vers l'intérieur.
    assert.ok(
      nearestSurface >= cutout.d * 0.5 - 0.75,
      `${cutout.id} doit être décalé d’au moins une demi-profondeur dans le tunnel (surface à ${nearestSurface.toFixed(2)} m)`
    );
  }

  // Les esplanades plates qui précèdent les portails ne doivent plus être
  // trouées, même à leur bord intérieur.
  for (const padId of ['pad-t3-val-cimes', 'pad-b3-porte-cimes'] as const) {
    const pad = TRANSIT_TERRAIN_PADS.find((item) => item.id === padId);
    assert.ok(pad, `L’esplanade ${padId} doit exister`);
    if (!pad) continue;
    for (let x = pad.x - pad.hw + 1; x <= pad.x + pad.hw - 1; x += 4) {
      for (let z = pad.z - pad.hd + 1; z <= pad.z + pad.hd - 1; z += 4) {
        const y = terrainHeightAt(x, z);
        for (const cutout of portals) {
          assert.equal(
            isInsideCutout(cutout, x, y + 0.02, z),
            false,
            `${cutout.id} découpe l’esplanade ${padId} en (${x.toFixed(1)}, ${z.toFixed(1)})`
          );
        }
      }
    }
  }
});
