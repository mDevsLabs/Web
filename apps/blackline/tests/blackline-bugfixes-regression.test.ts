import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from 'three';
import { Game } from '../src/game.ts';
import { BlackWorldController } from '../src/blackworld/blackworld-controller.ts';
import { createLakeWaterMaterial } from '../src/blackworld/terrain-mesh.ts';
import { probePlayerWater } from '../src/blackworld/water-physics.ts';
import { terrainHeightAt, waterLevelAt, worldGroundHeightAt } from '../src/blackworld/terrain.ts';
import { getBusNetwork } from '../src/blackworld/bus-layout.ts';
import { BusInfrastructure } from '../src/blackworld/bus-stops.ts';
import { getMetroNetwork, METRO_TRACK_SPACING } from '../src/blackworld/metro-layout.ts';
import { MetroInfrastructure } from '../src/blackworld/metro-stations.ts';
import { getBlackowlCity } from '../src/blackworld/city-generator.ts';
import { findSafeTravelPoint } from '../src/blackworld/safe-travel.ts';
import { getTramNetwork, sampleTrack } from '../src/blackworld/tram-layout.ts';
import type { Box } from '../src/types.ts';

// Point du Grand Lac Boréal, loin du métro (x = −100, z = −560) : fond ≈ −2 m, surface −0,35 m.
const LAKE_X = -100;
const LAKE_Z = -560;

test('Nage : un joueur profondément sous terre (sous la nappe) n’est jamais classé nageur', () => {
  const groundHeight = (x: number, z: number, feetY?: number) => worldGroundHeightAt(x, z, feetY);
  // 13,5 m sous terre, sous 5 m d'eau : ni nage ni pataugeage.
  const deep = probePlayerWater({ x: LAKE_X, y: -13.5, z: LAKE_Z }, [], groundHeight);
  assert.equal(deep.swimming, false, 'un joueur sur un quai souterrain ne doit pas nager');
  assert.equal(deep.wading, false, 'un joueur souterrain ne doit pas patauger');
  // À la surface (−1,53 m), la nage reste active.
  const surface = probePlayerWater({ x: LAKE_X, y: -1.53, z: LAKE_Z }, [], groundHeight);
  assert.equal(surface.swimming, true, 'la nage en surface doit rester fonctionnelle');
});

test('Eau : le plan d’eau est rendu FrontSide (invisible par-dessous, visible du dessus)', () => {
  const mat = createLakeWaterMaterial();
  assert.equal(mat.side, T.FrontSide, 'l’eau ne doit plus être DoubleSide (nappe visible depuis le métro)');
  mat.dispose();
});

test('Métro : dynamicCollisionBoxes inclut les rames (barres non transperçables à pied)', () => {
  const rame: Box = { x: 0, y: -14.5, z: 0, w: 2.62, d: 7.5, h: 3.45, solid: true, obb: true, topWalkable: true };
  const fake = {
    world: { dynamicCollisionBoxes: () => [] as Box[] },
    blackworld: {
      trams: { getColliders: () => [] as Box[] },
      buses: { getColliders: () => [] as Box[] },
      trucks: { getColliders: () => [] as Box[] },
      metro: { getColliders: () => [rame] },
      warehouseVisual: { getColliders: () => [] as Box[] },
      zooAnimals: { getDynamicColliders: () => [] as Box[] },
    },
  };
  const boxes = Game.prototype.dynamicCollisionBoxes.call(fake as unknown as Game);
  assert.ok(boxes.includes(rame), 'la rame de métro doit faire partie des collisions dynamiques');
});

function buriedFraction(pts: { x: number; y: number; z: number; gradeKind?: string }[]): {
  buried: number;
  tooDeep: number;
  floating: number;
  maxFloat: number;
} {
  let buried = 0;
  let tooDeep = 0;
  let floating = 0;
  let maxFloat = 0;
  for (const p of pts) {
    const g = worldGroundHeightAt(p.x, p.z, p.y);
    const d = p.y - g;
    if (d < -1.35) buried++;
    // On mesure l'enfouissement dans le TERRAIN, pas dans le tablier d'une autre voie.
    const terrainDepth = p.y - terrainHeightAt(p.x, p.z);
    if (p.gradeKind !== 'tunnel' && terrainDepth < -0.25) tooDeep++;
    if (d > 1.45) {
      floating++;
      maxFloat = Math.max(maxFloat, d);
    }
  }
  return {
    buried: buried / pts.length,
    tooDeep: tooDeep / pts.length,
    floating: floating / pts.length,
    maxFloat,
  };
}

test('Routes de montagne : B3/T3 ne sont plus structurellement enfouies (corniche/viaduc au-dessus)', () => {
  const bus = getBusNetwork();
  const tram = getTramNetwork();
  const routes: { name: string; pts: { x: number; y: number; z: number }[] }[] = [];
  for (const key of ['B3_outbound', 'B3_inbound']) {
    const tr = bus.routes[key];
    if (!tr) continue;
    // On contrôle les points réels du profil B3 : l'échantillonnage à 6 m peut tomber
    // entre deux points et traverser une bosse de terrain que la route survole.
    const pts = tr.points.map((p) => ({ x: p.x, y: p.y, z: p.z, gradeKind: p.gradeKind }));
    routes.push({ name: key, pts });
  }
  for (const dir of ['outbound', 'inbound'] as const) {
    const tr = tram.lines.T3[dir];
    const pts: { x: number; y: number; z: number }[] = [];
    for (let s = 0; s <= tr.length; s += 6) pts.push(sampleTrack(tr, s));
    routes.push({ name: `T3_${dir}`, pts });
  }
  for (const r of routes) {
    const { buried, tooDeep, floating, maxFloat } = buriedFraction(r.pts);
    // Avant correctif : ~47 % (B3) et ~58 % (T3) enfouis. Les seuls points enfouis
    // restants sont les tunnels sous pistes de luge (intentionnels) : on tolère < 20 %.
    assert.ok(buried < 0.2, `${r.name} : ${(buried * 100).toFixed(0)} % de points enfouis (tunnels mis à part)`);
    assert.equal(tooDeep, 0, `${r.name} : ${(tooDeep * 100).toFixed(0)} % de points hors tunnel sous le terrain de plus de 25 cm`);
    // Un viaduc reste raisonnablement proche du terrain (pas de route flottante à 40 m).
    assert.ok(maxFloat < 16, `${r.name} : flottant max ${maxFloat.toFixed(1)} m`);
  }
});

test('Métro : le tunnel couvre les deux voies, possède un radier exact et des parois solides', () => {
  const net = getMetroNetwork();
  const infra = new MetroInfrastructure(net);
  assert.ok(infra.tunnelFloors.length > 10, 'le réseau doit exposer des radiers de tunnel');
  const wallColliders = infra.colliders.filter((c) => Math.abs(c.h - 4.9) < 1e-6);
  // Les aiguillages ouvrent leurs parois (mais gardent leur radier) : le nombre de
  // piédroits est donc légèrement inférieur à deux par tronçon.
  assert.ok(wallColliders.length > 100, 'les piédroits de tunnel doivent être solides');
  assert.ok(wallColliders.length >= infra.tunnelFloors.length, 'un piédroit au moins par tronçon');
  for (const f of infra.tunnelFloors) {
    assert.ok(f.w >= METRO_TRACK_SPACING + 4.2 - 0.01, `largeur ${f.w} insuffisante pour les deux voies`);
    assert.ok(f.y > -15, `radier ${f.y} au niveau du fallback -15 m`);
    const atCenter = infra.floorAt(f.x, f.z, f.y + 0.5);
    assert.ok(atCenter !== null, 'le centre du radier doit être détecté');
    assert.ok(Math.abs(atCenter - f.y) < 0.61, 'le radier doit rester au niveau exact de la voie');
  }
  // Les aiguillages hors station ouvrent les parois mais ne doivent jamais trouer le radier.
  // Ceux qui tombent dans le hall d'une station utilisent le sol de quai, pas le radier.
  for (const sw of net.switches) {
    const inStation = net.allStations.some((st) => {
      const half = ((st.y < -11.5 ? 60 : 48) * 0.5) + 1.0;
      return Math.hypot(st.x - sw.x, st.z - sw.z) < half && Math.abs(st.y - sw.y) < 2.2;
    });
    if (inStation) continue;
    const floor = infra.floorAt(sw.x, sw.z, sw.y);
    assert.ok(floor !== null, `radier manquant à l’aiguillage ${sw.id}`);
    assert.ok(Math.abs(floor - sw.y) < 0.61, `radier hors voie à l’aiguillage ${sw.id} (${floor} vs ${sw.y})`);
  }
});

test('B3 : le tablier sert dans le tunnel et n’aspire pas le piéton sur la montagne', () => {
  const bus = getBusNetwork();
  const infra = new BusInfrastructure(bus);
  const tunnels = bus.roadSegments3D.filter((s) => s.gradeKind === 'tunnel');
  assert.ok(tunnels.length > 0, 'des tunnels B3 doivent exister');
  for (const tunnel of tunnels) {
    const terrain = terrainHeightAt(tunnel.mx, tunnel.mz);
    const depth = terrain - tunnel.my;
    // Sur le relief au-dessus : le sol doit rester le terrain.
    const mountain = worldGroundHeightAt(tunnel.mx, tunnel.mz, terrain + 0.03);
    assert.ok(
      mountain >= terrain - 0.25,
      `le tablier (${mountain.toFixed(2)}) aspire le piéton hors du tunnel (terrain ${terrain.toFixed(2)}, profondeur ${depth.toFixed(2)})`
    );
    // Dans le tunnel : le sol doit rester la chaussée (surtout pour les tranchées < 0,8 m).
    const inside = worldGroundHeightAt(tunnel.mx, tunnel.mz, tunnel.my + 0.06);
    assert.ok(
      Math.abs(inside - (tunnel.my + 0.05)) < 0.4,
      `le piéton dans le tunnel est remonté à ${inside.toFixed(2)} au lieu de ${(tunnel.my + 0.05).toFixed(2)} (profondeur ${depth.toFixed(2)})`
    );
  }
  infra.dispose();
});

test('GPS : le voyage sort de tous les véhicules et refuse une balise absente', () => {
  const calls: string[] = [];
  const fake = {
    vehicles: { active: true, exit: () => calls.push('car') },
    trams: { isPlayerInTram: true, forceExit: () => calls.push('tram') },
    metro: { isPlayerInMetro: true, forceExit: () => calls.push('metro') },
    buses: { isPlayerInBus: true, forceExit: () => calls.push('bus') },
    trucks: { isPlayerInTruck: true, forceExit: () => calls.push('truck') },
    sleds: { isRiding: true, toggleInteract: () => calls.push('sled') },
    watercraft: { isRiding: true, toggleInteract: () => calls.push('boat') },
    zooAnimals: { isRidingTrain: true, toggleInteract: () => calls.push('train') },
    fish: { isFishing: true, cancelFishing: () => calls.push('fish') },
    minigames: { isPlaying: true, reset: () => calls.push('minigame') },
    seated: { id: 'seat' },
    standUp: () => calls.push('seat'),
  };
  (BlackWorldController.prototype as unknown as { forceExitAllVehicles: (this: typeof fake) => void }).forceExitAllVehicles.call(fake);
  assert.deepEqual(calls, ['car', 'tram', 'metro', 'bus', 'truck', 'sled', 'boat', 'train', 'fish', 'minigame', 'seat']);

  const notices: string[] = [];
  const noTarget = {
    gpsTarget: null,
    game: { hooks: { event: (_kind: string, payload: { text: string }) => notices.push(payload.text) } },
  };
  const result = (BlackWorldController.prototype as unknown as { travelToGps: (this: typeof noTarget) => boolean }).travelToGps.call(noTarget);
  assert.equal(result, false);
  assert.ok(notices.some((text) => text.includes('Aucun point GPS')));
});

test('GPS : la recherche de point sûr fuit l’eau et retombe sur la terre ferme', () => {
  const city = getBlackowlCity();
  const safe = findSafeTravelPoint(
    {
      props: city.map.props,
      buildings: city.buildings,
      halfWidth: city.map.width * 0.5,
      halfDepth: city.map.depth * 0.5,
    },
    LAKE_X,
    LAKE_Z,
    200
  );
  assert.ok(safe, 'un point GPS dans le lac doit être déplacé vers une rive praticable');
  const water = waterLevelAt(safe.x, safe.z);
  const ground = safe.y - 0.03;
  assert.ok(water === null || ground >= water + 0.35, 'le point de voyage ne doit jamais être sous la surface');

  const shop = city.buildings.find((b) => b.id === 'owl-shop-main');
  assert.ok(shop, 'la boutique principale doit exister');
  const fromRoof = findSafeTravelPoint(
    {
      props: city.map.props,
      buildings: city.buildings,
      halfWidth: city.map.width * 0.5,
      halfDepth: city.map.depth * 0.5,
    },
    shop.x,
    shop.z,
    64
  );
  assert.ok(fromRoof, 'un point GPS sur un bâtiment doit trouver une sortie');
  const insideShop =
    Math.abs(fromRoof.x - shop.x) <= shop.w * 0.5 + 0.45 &&
    Math.abs(fromRoof.z - shop.z) <= shop.d * 0.5 + 0.45;
  assert.equal(insideShop, false, 'le point GPS ne doit jamais téléporter dans l’emprise d’un bâtiment');
});