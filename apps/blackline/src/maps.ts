import { interiorProps } from './interiors.ts';
import { roofProps } from './traversal.ts';
import type { MapData, MapId } from './types.ts';
import { BLACKOWL_SIZE, DISTRICT_SUMMARIES } from './blackworld/district-meta.ts';
import { ARENAS } from './maps/catalog.ts';
import { classicProps } from './maps/classic.ts';
import { expansionProps } from './maps/expansion.ts';
import { prop } from './maps/props.ts';

/** Carte légère de démarrage avant ouverture effective de BlackWorld (aucun import city-generator). */
export function createBlackowlPlaceholderMap(): MapData {
  return {
    id: 'blackowl',
    name: 'BLACKOWL',
    subtitle: 'MÉTROPOLE & 4 BIOMES NATURELS · 1 700 × 1 700 M',
    width: BLACKOWL_SIZE,
    depth: BLACKOWL_SIZE,
    groundHeight: () => 0,
    props: [],
    spawns: [
      [{ x: -44, z: 42 }, { x: -52, z: 40 }, { x: -36, z: 40 }, { x: -44, z: 36 }],
      [{ x: -300, z: 184 }, { x: 300, z: 64 }, { x: 180, z: -284 }, { x: 180, z: 294 }],
    ],
    objectives: [
      { x: -44, z: 42 },
      { x: 540, z: 0 },
      { x: 0, z: -514 },
    ],
  };
}

export async function createBlackowlMapAsync(): Promise<MapData> {
  const { buildBlackowlCityAsync } = await import('./blackworld/city-generator.ts');
  const city = await buildBlackowlCityAsync();
  void DISTRICT_SUMMARIES;
  return city.map;
}

export function createMap(id: MapId): MapData {
  if (id === 'blackowl') return createBlackowlPlaceholderMap();
  const classic = id === 'harbor' || id === 'outpost';
  const props = classic ? classicProps(id) : expansionProps(id);
  const meta = ARENAS[id];

  if (classic) {
    for (const side of [-1, 1]) {
      for (const z of [-60, -40, -20, 0, 20, 40, 60]) props.push(prop('tree', side * 82, z, .78, .78, 7.2 + (Math.abs(z) % 3) * .6));
      for (const x of [-44, 0, 44]) props.push(prop('tree', x, side * 67, .78, .78, 6.8));
      for (const z of [-58, 58]) {
        props.push(prop('barrier', side * 34, z, 6.5, 1.2, 1.15));
        props.push(prop('crate', side * 12, z, 2.6, 2.6, 1.65));
      }
    }
  }

  // Assigne un identifiant déterministe à chaque bidon explosif pour ClassicDestructibles.
  let barrelIndex = 0;
  for (const p of props) {
    if (p.kind === 'barrel') p.barrelId = `${id}-barrel-${barrelIndex++}`;
  }

  // Les 4 premiers bâtiments de chaque arène classique sont visitables sur 2 étages.
  for (const b of props.filter((p) => p.kind === 'building').slice(0, 4)) {
    b.enterable = true;
    b.solid = false;
    props.push(...interiorProps(b));
  }
  props.push(...props.filter((p) => p.kind === 'building').flatMap(roofProps));

  // 8 points d'apparition par équipe bien espacés pour supporter jusqu'à 20v20 sans chevauchement.
  const spawnX = classic ? 50 : id === 'forest' ? 56 : 60;
  const spawnZ = classic ? 34 : id === 'forest' ? 38 : 40;
  const team0 = [
    { x: -spawnX, z: spawnZ }, { x: -spawnX - 4, z: spawnZ - 4 }, { x: -spawnX + 4, z: spawnZ + 4 }, { x: -spawnX - 4, z: spawnZ + 4 },
    { x: -spawnX + 5, z: spawnZ - 4 }, { x: -spawnX - 8, z: spawnZ }, { x: -spawnX, z: spawnZ + 8 }, { x: -spawnX + 8, z: spawnZ },
  ];
  const team1 = [
    { x: spawnX, z: -spawnZ }, { x: spawnX + 4, z: -spawnZ + 4 }, { x: spawnX - 4, z: -spawnZ - 4 }, { x: spawnX + 4, z: -spawnZ - 4 },
    { x: spawnX - 5, z: -spawnZ + 4 }, { x: spawnX + 8, z: -spawnZ }, { x: spawnX, z: -spawnZ - 8 }, { x: spawnX - 8, z: -spawnZ },
  ];

  const objectives = classic
    ? [{ x: -34, z: 5 }, { x: 0, z: 0 }, { x: 34, z: -5 }]
    : id === 'forest'
      ? [{ x: -38, z: 11 }, { x: 0, z: 0 }, { x: 38, z: -11 }]
      : [{ x: -40, z: 5 }, { x: 0, z: 0 }, { x: 40, z: -5 }];

  return {
    id, name: meta.name, subtitle: meta.subtitle, width: meta.width, depth: meta.depth, props,
    spawns: [team0, team1],
    objectives,
  };
}
