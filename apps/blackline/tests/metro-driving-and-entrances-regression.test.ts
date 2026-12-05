import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from 'three';
import { getBlackowlCity } from '../src/blackworld/city-generator.ts';
import { MetroSystem } from '../src/blackworld/metro-controller.ts';
import {
  entranceSurfaceFootprint,
  rectClearOfRoads,
  rectTouchesWater,
} from '../src/blackworld/metro-entrance-siting.ts';
import {
  getMetroNetwork,
  METRO_DEPOT_STATION_ENDS,
  METRO_FLOOR_Y,
  METRO_LENGTH,
  METRO_PSD_OFFSET,
  metroDepotExitThreshold,
  metroDepotMergeMainS,
} from '../src/blackworld/metro-layout.ts';
import { MetroInfrastructure } from '../src/blackworld/metro-stations.ts';
import { worldGroundHeightAt } from '../src/blackworld/terrain.ts';
import { circleBlocked } from '../src/math.ts';
import { supportHeight } from '../src/traversal.ts';
import { sampleTrack, type TramTrack } from '../src/blackworld/tram-layout.ts';
import { createTramPhysicsState, setTramDoors, stepTramPhysics } from '../src/blackworld/tram-physics.ts';
import type { Game } from '../src/game.ts';

interface TestUnit {
  id: string;
  kind: 'ai' | 'depot';
  lineId: string;
  track: TramTrack;
  aiDwellTimer: number;
  state: ReturnType<typeof createTramPhysicsState>;
  art: { cars: { x: number; y: number; z: number; yaw: number }[] };
}

function createMockGame(): Game {
  const noopProxy = new Proxy({}, { get: () => () => {} });
  return {
    scene: new T.Scene(),
    camera: new T.PerspectiveCamera(75, 16 / 9, 0.05, 600),
    player: { x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: 0, pitch: 0 },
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

function unitsOf(sys: MetroSystem): TestUnit[] {
  return (sys as unknown as { units: TestUnit[] }).units;
}

function standAtCab(game: Game, unit: TestUnit): void {
  const cab = unit.art.cars[0];
  game.player.x = cab.x;
  game.player.y = cab.y + METRO_FLOOR_Y + 0.1;
  game.player.z = cab.z;
}

test('Métro : le seuil d’insertion dépôt → ligne précède la butée physique de chaque voie de garage', () => {
  const net = getMetroNetwork();
  for (const dp of net.allDepots) {
    for (const sd of dp.sidings) {
      const physicalStop = sd.track.length - METRO_LENGTH * 0.5;
      const threshold = metroDepotExitThreshold(sd.track.length);
      assert.ok(threshold < physicalStop, `${sd.id} : seuil ${threshold.toFixed(1)} ≥ butée ${physicalStop.toFixed(1)}`);
      assert.ok(threshold > sd.parkS, `${sd.id} : seuil derrière la position de garage`);

      // Une rame qui avance depuis sa place de garage atteint réellement le seuil (pas de 0 km/h bloquant).
      const st = createTramPhysicsState(sd.parkS, 1);
      let reached = false;
      for (let i = 0; i < 600 && !reached; i++) {
        stepTramPhysics(st, {
          dt: 0.05,
          track: sd.track,
          clearAheadDist: 250,
          signalAspect: 'proceed',
          distToSignal: 220,
          isPlayer: true,
          driverInput: { throttle: 1, brake: 0 },
          halfLength: METRO_LENGTH * 0.5,
        });
        reached = st.s >= threshold && st.speed > 0.05;
      }
      assert.ok(reached, `${sd.id} : la rame n’atteint pas le seuil d’insertion en roulant`);
    }
  }
  // La position est prolongée sur la ligne principale, sans saut sur l’aiguille.
  assert.equal(metroDepotMergeMainS(40, 16, 1000), 24);
  assert.equal(metroDepotMergeMainS(10, 16, 1000), METRO_LENGTH * 0.5 + 0.5);
});

test('Métro : une rame garée à CHAQUE terminus, raccordée à sa ligne près du terminus', () => {
  const net = getMetroNetwork();
  for (const line of Object.values(net.lines)) {
    for (const terminus of [line.stations[0], line.stations[line.stations.length - 1]]) {
      const depot = line.depots.find((dp) => Math.hypot(dp.x - terminus.x, dp.z - terminus.z) < 70);
      assert.ok(depot, `Aucun tiroir-garage près du terminus ${terminus.id}`);
      assert.ok(depot.sidings.length >= 1);
      assert.ok(METRO_DEPOT_STATION_ENDS[terminus.id] !== undefined, `Bout de quai ${terminus.id} non ouvert vers son dépôt`);
      for (const sd of depot.sidings) {
        const merge = sd.track.mergeInto;
        assert.ok(merge, `${sd.id} sans raccordement`);
        const main = merge.direction === 'outbound' ? line.outbound : line.inbound;
        const end = sampleTrack(sd.track, sd.track.length);
        const onMain = sampleTrack(main, merge.mainS);
        // L’aiguille de sortie est SUR la voie cible (l’ancien raccord M2 tombait sur la voie retour, 3,8 m à côté).
        assert.ok(Math.hypot(end.x - onMain.x, end.z - onMain.z) < 0.6, `${sd.id} : aiguille hors de la voie ${merge.direction}`);
      }
    }
  }
});

test('Métro : sortie de dépôt pilotée au clavier sur les 9 voies de garage (plus de blocage à 0 km/h)', () => {
  const city = getBlackowlCity();
  const game = createMockGame();
  const sys = new MetroSystem(game, city);
  try {
    const depotUnits = unitsOf(sys).filter((u) => u.kind === 'depot');
    assert.equal(depotUnits.length, 9);
    for (const unit of depotUnits) {
      standAtCab(game, unit);
      assert.equal(sys.interact(game.player), true, `Prise en main impossible : ${unit.id}`);
      assert.equal(sys.isPlayerDriving, true);
      game.keys.add('KeyZ');
      let merged = false;
      for (let i = 0; i < 500 && !merged; i++) {
        sys.step(0.05);
        merged = !unit.track.mergeInto;
      }
      assert.ok(merged, `${unit.id} reste sur la voie de garage (s=${unit.state.s.toFixed(1)}, v=${unit.state.speed.toFixed(2)})`);
      for (let i = 0; i < 40; i++) sys.step(0.05);
      game.keys.delete('KeyZ');
      assert.ok(unit.state.speed > 0.5, `${unit.id} doit rouler après l’aiguille (${unit.state.speed.toFixed(2)} m/s)`);
      // Libère la cabine et dégage la sortie pour la rame suivante.
      unit.state.speed = 0;
      unit.state.s = unit.track.length * 0.5;
      (sys as unknown as { drivingUnit: unknown }).drivingUnit = null;
    }
  } finally {
    sys.dispose();
  }
});

test('Métro : une rame IA à quai attend le joueur proche de sa cabine et reste pilotable', () => {
  const city = getBlackowlCity();
  const game = createMockGame();
  const sys = new MetroSystem(game, city);
  try {
    const unit = unitsOf(sys).find((u) => u.kind === 'ai');
    assert.ok(unit);
    unit.state.speed = 0;
    unit.aiDwellTimer = 0.4;
    setTramDoors(unit.state, 'right', true);
    standAtCab(game, unit);
    for (let i = 0; i < 80; i++) sys.step(0.05);
    assert.ok(unit.aiDwellTimer > 0, 'La rame ne doit pas repartir tant que le joueur est près de la cabine');
    assert.equal(Math.abs(unit.state.speed) < 0.01, true);
    assert.equal(sys.promptFor(game.player)?.kind, 'tram_drive');

    // Joueur éloigné : la rame reprend son service.
    game.player.x += 200;
    for (let i = 0; i < 80; i++) sys.step(0.05);
    assert.ok(unit.aiDwellTimer <= 0 || unit.state.speed > 0, 'La rame doit repartir quand le joueur s’éloigne');
  } finally {
    sys.dispose();
  }
});

test('Métro : aucune paroi sombre de tunnel dans les dépôts ni mur de fond de tiroir devant les rames', () => {
  const net = getMetroNetwork();
  const infra = new MetroInfrastructure(net);
  try {
    const tunnelWalls = infra.colliders.filter((c) => Math.abs(c.h - 4.9) < 1e-6);
    for (const dp of net.allDepots) {
      for (const sd of dp.sidings) {
        for (let s = 0; s <= sd.track.length; s += 1) {
          const p = sampleTrack(sd.track, s);
          const hit = tunnelWalls.find((w) => {
            const c = Math.cos(-(w.rotY ?? 0));
            const sn = Math.sin(-(w.rotY ?? 0));
            const dx = p.x - w.x;
            const dz = p.z - w.z;
            return (
              Math.abs(dx * c - dz * sn) < w.w * 0.5 + 1.31 &&
              Math.abs(dx * sn + dz * c) < w.d * 0.5 + 1.31 &&
              Math.abs((w.y ?? 0) - p.y) < 3
            );
          });
          assert.equal(hit, undefined, `Paroi de tunnel à travers la voie ${sd.id} (s=${s})`);
        }
      }
    }
    // Chaque extrémité de voie principale est englobée par un dépôt : aucun mur de fond sombre en arrière-gare.
    for (const line of Object.values(net.lines)) {
      for (const tr of [line.outbound, line.inbound]) {
        for (const s of [0, tr.length]) {
          const p = sampleTrack(tr, s);
          const inDepot = net.allDepots.some(
            (dp) => Math.abs(p.x - dp.x) <= dp.w * 0.5 + 3 && Math.abs(p.z - dp.z) <= dp.d * 0.5 + 3
          );
          assert.ok(inDepot, `Extrémité ${tr.id}@${s.toFixed(0)} hors dépôt (mur de fond visible)`);
        }
      }
    }
  } finally {
    infra.dispose();
  }
});

test('Métro : toutes les bouches sont hors chaussée et hors de l’eau, sans surplomber les quais', () => {
  const net = getMetroNetwork();
  for (const st of net.allStations) {
    if (st.hasMezzanine) assert.ok(st.entrances.length >= 2, `${st.id} : ${st.entrances.length} bouche(s)`);
    for (const e of st.entrances) {
      const fp = entranceSurfaceFootprint(
        { stationX: st.x, stationZ: st.z, mezzHalfW: 11.6, mezzHalfD: 11.6, stairLength: 10.2 },
        { cardinal: e.cardinal, offset: e.offset, width: e.flight.width }
      );
      assert.ok(rectClearOfRoads(fp.cx, fp.cz, fp.halfW, fp.halfD, 0.45), `${e.id} empiète sur une chaussée`);
      assert.equal(rectTouchesWater(fp.cx, fp.cz, fp.halfW, fp.halfD), false, `${e.id} tombe dans l’eau`);
      // La trémie découpée correspond exactement à la volée (pas de trou plus large que l’escalier).
      const across = Math.abs(e.dirX) > 0.5 ? e.cutout.d : e.cutout.w;
      assert.ok(Math.abs(across - (e.flight.width + 0.1)) < 1e-6, `${e.id} : trémie ${across} ≠ volée`);
      const axial = st.axis === 'x' ? e.cardinal === 'E' || e.cardinal === 'W' : e.cardinal === 'N' || e.cardinal === 'S';
      if (axial) {
        assert.ok(
          Math.abs(e.offset) + e.flight.width * 0.5 <= METRO_PSD_OFFSET + 1e-6,
          `${e.id} surplombe un quai (décalage ${e.offset})`
        );
      }
    }
    const cards = st.entrances.map((e) => e.cardinal);
    assert.equal(new Set(cards).size, cards.length, `${st.id} : deux bouches sur la même face`);
  }
});

test('Métro : chaque volée mezzanine → quai est franchissable (corps dégagé + sol présent sur toute la trajectoire)', () => {
  const net = getMetroNetwork();
  try {
    // Le joueur se tient debout : rayon 0,36 m, hauteur 1,63 m (game/player.ts).
    const R = 0.36;
    const H = 1.63;
    const groundHeight = (x: number, z: number, feetY?: number) => worldGroundHeightAt(x, z, feetY);
    // On ne juge que les MURS (parois de mezzanine et cages d'escalier, marquées noVault) :
    // les marches et dalles portantes sont des sols, pas des obstacles.
    const walls = net.colliders.filter((c) => c.noVault === true);

    let flights = 0;
    for (const st of net.allStations) {
      for (const f of st.internalFlights) {
        flights++;
        const N = 24;
        for (let i = 0; i <= N; i++) {
          // On évite les bords exacts (contact avec la dalle de mezzanine / le palier).
          const t = 0.03 + (0.94 * i) / N;
          const x = f.topX + (f.botX - f.topX) * t;
          const z = f.topZ + (f.botZ - f.topZ) * t;
          const feetY = f.topY + (f.botY - f.topY) * t;

          // 1. Dégagement du corps : aucune paroi ne doit couper la trajectoire.
          const blocked = circleBlocked({ x, z }, R, walls, feetY, H);
          assert.equal(blocked, false, `${f.id} : corps bloqué par une paroi à t=${t.toFixed(2)} (${x.toFixed(1)}, ${feetY.toFixed(1)}, ${z.toFixed(1)})`);

          // 2. Sol attendu : une surface portante doit exister au niveau des pieds.
          const floor = supportHeight({ x, z }, feetY, net.colliders, groundHeight);
          assert.ok(
            Math.abs(floor - feetY) < 0.9,
            `${f.id} : sol absent/incorrect à t=${t.toFixed(2)} (attendu ~${feetY.toFixed(2)}, obtenu ${floor.toFixed(2)})`
          );
        }
      }
    }
    assert.ok(flights >= 2, 'Au moins une volée mezzanine → quai doit être testée');
  } finally {
    // getMetroNetwork() est un cache global : aucun dispose() ici.
  }
});
