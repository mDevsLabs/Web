import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from 'three';
import { getBiomeLayouts } from '../src/blackworld/biome-layouts.ts';
import { getBusNetwork } from '../src/blackworld/bus-layout.ts';
import { getBlackowlCity } from '../src/blackworld/city-generator.ts';
import { planDistrictFlavor } from '../src/blackworld/flavor-layout.ts';
import { MetroSystem } from '../src/blackworld/metro-controller.ts';
import {
  getMetroNetwork,
  METRO_FLOOR_Y,
  METRO_LEVEL_UPPER,
  METRO_MEZZANINE_Y,
  METRO_PLATFORM_HEIGHT,
  METRO_ROOF_Y,
} from '../src/blackworld/metro-layout.ts';
import { TramSystem } from '../src/blackworld/tram-controller.ts';
import {
  getTramNetwork,
  resolveSwitchMastPlacement,
  sampleTrack,
  TRAM_WIDTH,
} from '../src/blackworld/tram-layout.ts';
import { setTramDoors } from '../src/blackworld/tram-physics.ts';
import { moveCharacter } from '../src/character-physics.ts';
import { rayBox } from '../src/math.ts';
import { nearBoxes } from '../src/spatial.ts';
import { verticalStep } from '../src/traversal.ts';
import type { Game } from '../src/game.ts';

function createMockGame(x = 0, y = 0, z = 0): Game {
  const noopProxy = new Proxy({}, { get: () => () => {} });
  return {
    scene: new T.Scene(),
    camera: new T.PerspectiveCamera(75, 16 / 9, 0.05, 600),
    player: { x, y, z, vx: 0, vz: 0, yaw: 0, pitch: 0 },
    keys: new Set<string>(),
    touch: { gas: false, brake: false, forward: 0 },
    settings: { fov: 75, bindings: { forward: ['KeyZ', 'KeyW'], back: ['KeyS'] } },
    gun: { visible: true },
    grounded: true,
    velocityY: 0,
    aimDown: false,
    mouseDown: false,
    audio: noopProxy,
    effects: noopProxy,
    hooks: { event: () => {} },
  } as unknown as Game;
}

function closestBoxHit(
  origin: { x: number; y: number; z: number },
  dir: { x: number; y: number; z: number },
  maxDist: number,
  props: ReturnType<typeof getBlackowlCity>['map']['props']
) {
  let closest: { box: (typeof props)[number]; dist: number } | null = null;
  for (const box of props) {
    const d = rayBox(origin, dir, box, maxDist);
    if (d !== null && (!closest || d < closest.dist)) {
      closest = { box, dist: d };
    }
  }
  return closest;
}

test('Métro : prise en main directe Z/S, fermeture auto des portes, inverseur [R], sorties dépôts M1/M2/M3 & voies libres 17 stations', () => {
  const city = getBlackowlCity();
  const metro = getMetroNetwork();
  const game = createMockGame();
  const sys = new MetroSystem(game, city);

  try {
    // 1. Dégagement optique/physique des 3 dépôts souterrains (aucun mur dans le dépôt ni tout le long de la voie de raccordement)
    for (const dp of metro.allDepots) {
      for (const sd of dp.sidings) {
        const smp = sampleTrack(sd.track, sd.parkS + 14);
        const fx = Math.sin(smp.yaw);
        const fz = Math.cos(smp.yaw);
        const origin = { x: smp.x, y: smp.y + METRO_ROOF_Y * 0.5, z: smp.z };
        const fwdHit = closestBoxHit(origin, { x: fx, y: 0, z: fz }, 8, city.map.props);
        assert.equal(
          fwdHit,
          null,
          `Mur ou obstacle dans le dépôt ${dp.id}/${sd.id} devant la cabine : ${fwdHit?.box.kind} à ${fwdHit?.dist.toFixed(1)} m`
        );
        for (let s = sd.parkS; s <= sd.track.length; s += 1) {
          const p = sampleTrack(sd.track, s);
          const b = nearBoxes(city.map.props, p, 3).find((bx) => {
            if (bx.solid === false) return false;
            const by = bx.y ?? 0;
            if (p.y + 0.35 >= by + bx.h || p.y + 3.3 <= by) return false;
            const dx = p.x - bx.x;
            const dz = p.z - bx.z;
            if (bx.rotY) {
              const c = Math.cos(-bx.rotY);
              const sn = Math.sin(-bx.rotY);
              const lx = dx * c - dz * sn;
              const lz = dx * sn + dz * c;
              return Math.abs(lx) < bx.w * 0.5 + 1.4 && Math.abs(lz) < bx.d * 0.5 + 1.4;
            }
            return Math.abs(dx) < bx.w * 0.5 + 1.4 && Math.abs(dz) < bx.d * 0.5 + 1.4;
          });
          assert.equal(b, undefined, `Obstacle ${b?.kind} sur voie de dépôt ${sd.id} à s=${s.toFixed(1)}`);
        }
      }
    }

    // 2. Voies libres aux 17 stations × 2 sens (inclus m3-sylva, m3-parc-villa, m1-apex, m3-apex)
    for (const st of metro.allStations) {
      const trPair = metro.lines[st.lineId];
      for (const [dirName, tr, targetS] of [
        ['outbound', trPair.outbound, st.outboundS],
        ['inbound', trPair.inbound, st.inboundS],
      ] as const) {
        const smp = sampleTrack(tr, targetS);
        const fx = Math.sin(smp.yaw);
        const fz = Math.cos(smp.yaw);
        const origin = { x: smp.x, y: smp.y + METRO_ROOF_Y * 0.5, z: smp.z };
        for (const sign of [1, -1] as const) {
          const hit = closestBoxHit(origin, { x: fx * sign, y: 0, z: fz * sign }, 18, city.map.props);
          assert.equal(
            hit,
            null,
            `Obstacle sur la voie ${st.id} (${dirName}, sens=${sign}) : ${hit?.box.kind} à ${hit?.dist.toFixed(1)} m`
          );
        }
      }
    }

    // 3. Embarquement conducteur sur une rame M1 avec portes ouvertes -> fermeture auto + Z avance + S freine puis recule sans [R]
    const unit = (sys as unknown as { units: { id: string; kind: string; lineId: string; state: ReturnType<typeof import('../src/blackworld/tram-physics.ts').createTramPhysicsState>; art: { cars: { x: number; y: number; z: number; yaw: number }[] } }[] }).units.find(
      (u) => u.kind === 'ai' && u.lineId === 'M1'
    )!;
    assert.ok(unit);
    setTramDoors(unit.state, 'right', true);
    unit.state.speed = 0;
    const cab = unit.art.cars[0];
    game.player.x = cab.x;
    game.player.y = cab.y + METRO_FLOOR_Y + 0.1;
    game.player.z = cab.z;

    const boarded = sys.interact(game.player);
    assert.equal(boarded, true, 'Le joueur doit pouvoir prendre la cabine [E]');
    assert.equal(sys.isPlayerDriving, true);
    assert.equal(unit.state.doorsRightTarget, false, 'Les portes doivent se fermer automatiquement à la prise en main');
    assert.equal(unit.state.doorsLeftTarget, false);

    // Laisse les portes se fermer puis appuie sur Z pour avancer
    game.keys.add('KeyZ');
    for (let i = 0; i < 60; i++) sys.step(0.05, 0);
    game.keys.delete('KeyZ');
    assert.ok(unit.state.speed > 2.5, `Z doit faire avancer le métro directement (${unit.state.speed.toFixed(2)} m/s)`);

    // Appuie sur S en continu pour freiner puis passer en marche arrière sans devoir toucher à [R]
    game.keys.add('KeyS');
    for (let i = 0; i < 140; i++) sys.step(0.05, 0);
    game.keys.delete('KeyS');
    assert.ok(unit.state.speed < -1.0, `S maintenu après arrêt doit faire reculer le métro (${unit.state.speed.toFixed(2)} m/s)`);

    // Immobilisation puis bascule de cabine [R]
    unit.state.speed = 0;
    const revOk = sys.handleAction('reverser');
    assert.equal(revOk, true);
    assert.equal(unit.state.reverser, -1, '[R] à l’arrêt doit inverser le sens de cabine');
  } finally {
    sys.dispose();
  }
});

test('Métro : circulation continue en L de niche -> quai complet -> retour -> mezzanine + aucune prop sur trémie', () => {
  const city = getBlackowlCity();
  const metro = getMetroNetwork();

  const walkSegment = (
    cur: { x: number; y: number; z: number; vy: number; grounded: boolean },
    tx: number,
    tz: number,
    maxSteps = 280
  ) => {
    const state = { ...cur };
    for (let step = 0; step < maxSteps; step++) {
      const dx = tx - state.x;
      const dz = tz - state.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.35) break;
      const stepLen = Math.min(dist, 0.22);
      const nextPos = moveCharacter(
        state,
        (dx / dist) * stepLen,
        (dz / dist) * stepLen,
        0.36,
        city.map.props,
        city.map.width,
        city.map.depth,
        1.63,
        state.grounded,
        undefined,
        undefined,
        0.38,
        city.map.groundHeight
      );
      const v = verticalStep(nextPos, state.vy, state.grounded, 0.04, city.map.props, 1.63, city.map.groundHeight);
      state.x = nextPos.x;
      state.y = v.y;
      state.z = nextPos.z;
      state.vy = v.velocity;
      state.grounded = v.grounded;
    }
    return state;
  };

  for (const st of metro.allStations) {
    const isX = st.axis === 'x';
    const platY = st.y + METRO_PLATFORM_HEIGHT;
    for (const pl of st.platforms) {
      const fl = st.internalFlights.find((f) => f.id.endsWith(`-${pl.direction}`))!;
      assert.ok(fl, `Volée interne manquante pour ${st.id}/${pl.direction}`);
      const nicheLat = pl.direction === 'outbound' ? 1 : -1;
      const nicheBotX = isX ? fl.botX + 1.4 : st.x + nicheLat * 9.0;
      const nicheBotZ = isX ? st.z + nicheLat * 9.0 : fl.botZ + 1.4;
      const entryPlatX = isX ? nicheBotX : pl.waitPoint.x;
      const entryPlatZ = isX ? pl.waitPoint.z : nicheBotZ;
      const farPlatX = isX ? st.x - (fl.botX - st.x) * 0.85 : pl.waitPoint.x;
      const farPlatZ = isX ? pl.waitPoint.z : st.z - (fl.botZ - st.z) * 0.85;
      const topTargetX = fl.topX - fl.dirX * 1.4;
      const topTargetZ = fl.topZ - fl.dirZ * 1.4;

      let sim = { x: nicheBotX, y: platY, z: nicheBotZ, vy: 0, grounded: true };
      sim = walkSegment(sim, entryPlatX, entryPlatZ, 120);
      sim = walkSegment(sim, farPlatX, farPlatZ, 320);
      assert.ok(
        Math.hypot(sim.x - farPlatX, sim.z - farPlatZ) < 1.2 && Math.abs(sim.y - platY) < 0.4,
        `Quai obstrué sur ${st.id}/${pl.direction} à (${sim.x.toFixed(1)}, ${sim.y.toFixed(2)}, ${sim.z.toFixed(1)})`
      );
      sim = walkSegment(sim, entryPlatX, entryPlatZ, 320);
      sim = walkSegment(sim, nicheBotX, nicheBotZ, 120);
      sim = walkSegment(sim, topTargetX, topTargetZ, 260);
      assert.ok(
        Math.hypot(sim.x - topTargetX, sim.z - topTargetZ) < 1.3 && Math.abs(sim.y - METRO_MEZZANINE_Y) < 0.45,
        `Impossible de remonter vers mezzanine sur ${st.id}/${pl.direction} à (${sim.x.toFixed(1)}, ${sim.y.toFixed(2)}, ${sim.z.toFixed(1)})`
      );
    }
  }

  // Vérifie qu'aucune allée/décor paysager ou décor de quartier ne recouvre une trémie d'escalier métro
  const overlapsCutout = (x: number, z: number, hw = 0.4, hd = 0.4) =>
    metro.portalCutouts.some(
      (c) => Math.abs(x - c.x) < c.w * 0.5 + hw + 1.5 && Math.abs(z - c.z) < c.d * 0.5 + hd + 1.5
    );
  for (const ch of city.chunks.values()) {
    for (const wk of ch.landscape.walkways) {
      assert.equal(overlapsCutout(wk.x, wk.z, 0.5, 0.5), false, `Walkway dans trémie métro (${wk.x}, ${wk.z})`);
    }
    for (const ac of ch.landscape.accessories) {
      assert.equal(overlapsCutout(ac.x, ac.z, 0.4, 0.4), false, `Accessoire dans trémie métro (${ac.x}, ${ac.z})`);
    }
    for (const it of planDistrictFlavor(ch)) {
      const z = it.type === 'scaffolding' ? it.face : it.z;
      assert.equal(overlapsCutout(it.x, z, 0.2, 0.2), false, `Flavor ${it.type} dans trémie métro (${it.x}, ${z})`);
    }
  }
});

test('Tramways T1/T2/T3 : boucle fermée, quais obliques, TIV/R24/R17 alignés & zéro interblocage sur voies parallèles inverses', () => {
  const city = getBlackowlCity();
  const tram = getTramNetwork();
  const metro = getMetroNetwork();
  const bus = getBusNetwork();
  const biomes = getBiomeLayouts();

  // 1. Boucle T3 fermée continuement (X, Y, Z identiques au départ/retour Val des Cimes)
  for (const tr of [tram.lines.T3.outbound, tram.lines.T3.inbound]) {
    const a = tr.points[0];
    const b = tr.points[tr.points.length - 1];
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 0.08, `Boucle ${tr.id} non fermée`);
  }

  // 2. Dépôt Val des Cimes & remisages en amont de tram-t3-gare-cimes + zéro collision rail ↔ quai/trémie/bus/biomes
  const allTracks = [
    tram.lines.T1.outbound,
    tram.lines.T1.inbound,
    tram.lines.T2.outbound,
    tram.lines.T2.inbound,
    tram.lines.T3.outbound,
    tram.lines.T3.inbound,
    ...tram.allDepots.flatMap((dp) => dp.sidings.map((sd) => sd.track)),
  ];
  const sampledAll = allTracks.map((tr) => {
    const pts: ReturnType<typeof sampleTrack>[] = [];
    for (let s = 0; s <= tr.length; s += 2) pts.push(sampleTrack(tr, s));
    return { id: tr.id, pts };
  });

  for (const st of tram.allStops) {
    for (const pl of st.platforms) {
      const ry = pl.rotY ?? 0;
      const cos = Math.cos(ry);
      const sin = Math.sin(ry);
      for (const tr of sampledAll) {
        for (const pt of tr.pts) {
          if (Math.abs((pl.y ?? 0) - pt.y) >= 3.5) continue;
          const dx = pt.x - pl.x;
          const dz = pt.z - pl.z;
          const lx = dx * cos - dz * sin;
          const lz = dx * sin + dz * cos;
          const hit = Math.abs(lx) < pl.w * 0.5 + TRAM_WIDTH * 0.5 + 0.02 && Math.abs(lz) < pl.d * 0.5 + TRAM_WIDTH * 0.5 + 0.02;
          assert.equal(hit, false, `La voie ${tr.id} traverse le quai ${st.id} (${pl.direction})`);
        }
      }
    }
  }

  for (const pt of sampledAll[4].pts.concat(sampledAll[5].pts)) {
    for (const cut of metro.portalCutouts) {
      const hitCut = Math.abs(pt.x - cut.x) < cut.w * 0.5 + 1.5 && Math.abs(pt.z - cut.z) < cut.d * 0.5 + 1.5;
      assert.equal(hitCut, false, `T3 empiète sur la bouche métro ${cut.stationId}`);
    }
    for (const bs of bus.stops) {
      assert.ok(Math.hypot(pt.x - bs.x, pt.z - bs.z) >= 8.0, `T3 trop proche de l'arrêt bus ${bs.id}`);
    }
    for (const bp of biomes.props) {
      if (bp.kind === 'lilypad' || bp.kind === 'buoy' || bp.kind === 'water_tower' || bp.kind === 'wood_bridge' || bp.kind === 'ski_lift' || bp.kind === 'chairlift_pylon' || bp.kind === 'sled_banner' || bp.kind === 'sled_ramp') continue;
      if (bp.y >= pt.y + 3.4 || bp.y + bp.h <= pt.y + 0.1) continue;
      const hitBp = Math.abs(pt.x - bp.x) < bp.w * 0.5 + 1.2 && Math.abs(pt.z - bp.z) < bp.d * 0.5 + 1.2;
      assert.equal(hitBp, false, `T3 traverse le décor biome ${bp.kind} à (${bp.x}, ${bp.z})`);
    }
  }

  // 3. Tous les TIV hors quais & voies + présence colliders R24 / R17 / TIV / aiguillages / guichets & totems
  for (const sg of tram.allSpeedSigns) {
    const sy = sg.y ?? 0;
    for (const st of tram.allStops) {
      for (const pl of st.platforms) {
        if (Math.abs(sy - (pl.y ?? 0)) >= 3.5) continue;
        const ry = pl.rotY ?? 0;
        const dx = sg.x - pl.x;
        const dz = sg.z - pl.z;
        const lx = ry ? dx * Math.cos(ry) - dz * Math.sin(ry) : dx;
        const lz = ry ? dx * Math.sin(ry) + dz * Math.cos(ry) : dz;
        assert.equal(
          Math.abs(lx) < pl.w * 0.5 + 0.6 && Math.abs(lz) < pl.d * 0.5 + 0.6,
          false,
          `Panneau TIV ${sg.id} dans le quai ${st.id}`
        );
      }
    }
    for (const tr of sampledAll) {
      for (const pt of tr.pts) {
        assert.equal(
          Math.abs(sy - pt.y) < 3.5 && Math.hypot(sg.x - pt.x, sg.z - pt.z) < 1.85,
          false,
          `Panneau TIV ${sg.id} sur la voie ${tr.id}`
        );
      }
    }
    const nearSigns = nearBoxes(city.map.props, { x: sg.x, z: sg.z }, 0.6);
    assert.ok(nearSigns.some((b) => b.kind === 'sign'), `Collider TIV manquant à ${sg.id}`);
  }

  for (const cr of tram.allCrossings) {
    const nearCr = nearBoxes(city.map.props, { x: cr.x, z: cr.z }, 16);
    assert.ok(nearCr.filter((b) => b.kind === 'pole').length >= 4, `Colliders R24/R17 incomplets sur ${cr.id}`);
  }
  for (const sw of tram.switches) {
    const mast = resolveSwitchMastPlacement(sw, tram);
    const nearSw = nearBoxes(city.map.props, { x: mast.worldX, z: mast.worldZ }, 0.8);
    assert.ok(nearSw.some((b) => b.kind === 'pole'), `Collider mât d'aiguillage manquant sur ${sw.id}`);
  }

  // 4. Simulation réelle T1 vs T3 sur tronc parallèle inverse (z = -360 : T1 outbound z=-358,5 vs T3 inbound z=-361,5)
  const game = createMockGame();
  const sys = new TramSystem(game, city);
  try {
    const units = (
      sys as unknown as {
        units: {
          id: string;
          lineId: string;
          direction: string;
          kind: string;
          track: { points: { x: number; z: number }[] };
          state: { s: number; speed: number; doorsLeft: number; doorsRight: number; doorsLeftTarget: boolean; doorsRightTarget: boolean };
          aiDwellTimer: number;
          art: { cars: { x: number; z: number }[] };
        }[];
      }
    ).units;
    const t1Out = units.find((u) => u.kind === 'ai' && u.lineId === 'T1' && u.direction === 'outbound')!;
    const t3In = units.find((u) => u.kind === 'ai' && u.lineId === 'T3' && u.direction === 'inbound')!;
    assert.ok(t1Out && t3In);

    // Place T1 à x = -280 (outbound z = -358,5 vers +X) et T3 à x = -200 (inbound z = -361,5 vers -X) face à face sur voies parallèles 3 m !
    t1Out.state.s = tram.switches.find((s) => s.id === 'sw-t3-north-west')!.t1S + 55;
    t3In.state.s = tram.switches.find((s) => s.id === 'sw-t3-north-east-in')!.t2S + 55;
    t1Out.state.speed = 9;
    t3In.state.speed = 9;
    t1Out.aiDwellTimer = 0;
    t3In.aiDwellTimer = 0;
    t1Out.state.doorsLeftTarget = false;
    t1Out.state.doorsRightTarget = false;
    t3In.state.doorsLeftTarget = false;
    t3In.state.doorsRightTarget = false;

    const s1Start = t1Out.state.s;
    const s3Start = t3In.state.s;
    for (let i = 0; i < 160; i++) {
      sys.step(0.05, 0);
    }
    assert.ok(t1Out.state.s - s1Start > 35, `T1 bloquée face à T3 sur voie opposée (${(t1Out.state.s - s1Start).toFixed(1)} m)`);
    assert.ok(t3In.state.s - s3Start > 35, `T3 bloquée face à T1 sur voie opposée (${(t3In.state.s - s3Start).toFixed(1)} m)`);

    // 5. Simulation T1 outbound vs T2 outbound face-à-face sur le tronc parallèle z = 0 (3 m d'entraxe)
    const t2Out = units.find((u) => u.kind === 'ai' && u.lineId === 'T2' && u.direction === 'outbound')!;
    assert.ok(t2Out);
    const swWestSouth = tram.switches.find((s) => s.id === 'sw-west-south')!;
    const swEastNorth = tram.switches.find((s) => s.id === 'sw-east-north')!;
    t1Out.state.s = swWestSouth.t1S + 35;
    t2Out.state.s = swEastNorth.t2S + 335;
    t1Out.state.speed = 9;
    t2Out.state.speed = 9;
    t1Out.aiDwellTimer = 0;
    t2Out.aiDwellTimer = 0;
    t1Out.state.doorsLeftTarget = false;
    t1Out.state.doorsRightTarget = false;
    t2Out.state.doorsLeftTarget = false;
    t2Out.state.doorsRightTarget = false;

    const s1CrossStart = t1Out.state.s;
    const s2CrossStart = t2Out.state.s;
    for (let i = 0; i < 160; i++) {
      sys.step(0.05, 0);
    }
    assert.ok(t1Out.state.s - s1CrossStart > 35, `T1 outbound bloquée face à T2 outbound (${(t1Out.state.s - s1CrossStart).toFixed(1)} m)`);
    assert.ok(t2Out.state.s - s2CrossStart > 35, `T2 outbound bloquée face à T1 outbound (${(t2Out.state.s - s2CrossStart).toFixed(1)} m)`);
  } finally {
    sys.dispose();
  }
});
