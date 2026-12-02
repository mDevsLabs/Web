// Étape 3 — Modifications TypeScript à intégrer dans apps/blackline.
// Chaque section indique son fichier et son point d’insertion.
// Les portes et les façades utilisent le moteur existant. Pas de PNJ, de
// transactions ni de réparation de véhicules : ces fonctions ne font pas partie de cette étape.

// 1. src/types.ts — Ajouter à l’union BuildingArchetype, après `| 'museum_library'` :
  | 'town_hall'
  | 'supermarket'
  | 'public_library'
  | 'auto_garage'

// 2. src/blackworld/city-layout.ts — Ajouter au début de SLOT_LANDMARKS :
  { id: 'owl-town-hall', name: 'MAIRIE DE BLACKOWL', archetype: 'town_hall', ix: 2, iz: 4, slot: 'se', w: 22, d: 17, floors: 1, color: 0xc5b69d, accent: 0xc99c49, facadeStyle: 'masonry' },
  { id: 'owl-supermarket', name: 'SUPERMARCHÉ OWL', archetype: 'supermarket', ix: 5, iz: 3, slot: 'se', w: 24, d: 19, floors: 1, color: 0xe6e4d6, accent: 0x4ca773, facadeStyle: 'glass', awningColor: 0x35734f },
  { id: 'owl-public-library', name: 'BIBLIOTHÈQUE MUNICIPALE', archetype: 'public_library', ix: 2, iz: 3, slot: 'ne', w: 20, d: 16, floors: 1, color: 0xa97761, accent: 0xdcbf89, facadeStyle: 'brick' },
  { id: 'owl-auto-garage', name: 'GARAGE AUTO BLACKOWL', archetype: 'auto_garage', ix: 5, iz: 4, slot: 'se', w: 22, d: 17, floors: 1, color: 0x52636c, accent: 0xf0ac43, facadeStyle: 'steel' },

// 3. Nouveau fichier src/blackworld/public-building-fixtures.ts :
import type { BuildingSpec } from './buildings-data.ts';

type FixtureKind = 'counter' | 'bench' | 'shelf' | 'bookcase' | 'table' | 'workbench' | 'toolbox';

export interface PublicBuildingFixture {
  kind: FixtureKind;
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
}

/** Emprises partagées entre le rendu et les collisions, hors axe de l’entrée +Z. */
export function publicBuildingFixtures(spec: BuildingSpec): PublicBuildingFixture[] {
  const { x, z, w, d } = spec;
  const at = (kind: FixtureKind, u: number, v: number, width: number, depth: number, h: number): PublicBuildingFixture =>
    ({ kind, x: x + u * w, z: z + v * d, w: width, d: depth, h });

  switch (spec.archetype) {
    case 'town_hall':
      return [
        at('counter', -0.22, -0.24, 4.8, 1, 1.1),
        at('counter', 0.22, -0.24, 4.8, 1, 1.1),
        at('bench', -0.29, 0.16, 3.2, 0.7, 0.5),
        at('bench', 0.29, 0.16, 3.2, 0.7, 0.5),
      ];
    case 'supermarket':
      return [
        ...[-0.34, -0.16, 0.16, 0.34].map(u => at('shelf', u, -0.12, 0.95, 6, 1.65)),
        at('counter', -0.22, 0.28, 2.6, 0.9, 1.05),
        at('counter', 0.22, 0.28, 2.6, 0.9, 1.05),
      ];
    case 'public_library':
      return [
        ...[-0.33, -0.17, 0.17, 0.33].map(u => at('bookcase', u, -0.15, 0.8, 4.2, 1.9)),
        at('table', -0.23, 0.24, 2.4, 1.15, 0.78),
        at('table', 0.23, 0.24, 2.4, 1.15, 0.78),
      ];
    case 'auto_garage':
      return [
        at('workbench', -0.26, -0.29, 4.6, 1.1, 1.03),
        at('workbench', 0.26, -0.29, 4.6, 1.1, 1.03),
        at('toolbox', -0.35, 0.12, 1.5, 0.75, 1.18),
        at('toolbox', 0.35, 0.12, 1.5, 0.75, 1.18),
      ];
    default:
      return [];
  }
}

// 4. src/blackworld/buildings-data.ts — Ajouter l’import, les libellés, puis
//    la boucle sous le commentaire « Mobilier / comptoirs avec collision physique propre ».
import { publicBuildingFixtures } from './public-building-fixtures.ts';
// Dans ARCHETYPE_LABELS :
  town_hall: 'MAIRIE',
  supermarket: 'SUPERMARCHÉ',
  public_library: 'BIBLIOTHÈQUE MUNICIPALE',
  auto_garage: 'GARAGE AUTO',
// Dans buildBuildingColliders :
  for (const f of publicBuildingFixtures(spec)) {
    wall(f.x, f.z, f.w, f.d, f.h);
  }

// 5. src/blackworld/building-doors.ts — Ajouter 'supermarket' à
//    SLIDING_GLASS_ARCHETYPES. Ajouter les deux conditions suivantes au `if`
//    qui retourne 'double_wood' dans doorStyleFor :
    archetype === 'town_hall' ||
    archetype === 'public_library' ||
// Le garage garde la porte piétonne standard ; aucun accès roulant n’est ajouté.

// 6. src/blackworld/shop-decor.ts — Ajouter l’import, la fonction, puis l’appel
//    juste avant renderEntranceDressing(spec, lod0, mats) dans renderInteriorDecor.
import { publicBuildingFixtures } from './public-building-fixtures.ts';

function renderPublicBuildingFixtures(spec: BuildingSpec, lod0: Batch, mats: BuildingMaterials): void {
  const colors = [0x658ba4, 0xb16b4e, 0xdac185, 0x537b64];
  for (const f of publicBuildingFixtures(spec)) {
    const { x, z, w, d, h } = f;
    if (f.kind === 'shelf' || f.kind === 'bookcase') {
      const books = f.kind === 'bookcase';
      const frame = books ? mats.wood : mats.steel;
      for (const side of [-1, 1]) {
        lod0.box(w, h, 0.1, x, h / 2, z + side * (d / 2 - 0.05), frame);
      }
      for (let row = 0; row < 3; row++) {
        const y = 0.18 + row * (h - 0.35) / 3;
        lod0.box(w, 0.08, d, x, y, z, frame);
        const count = books ? 16 : 12;
        const stride = (d - 0.32) / count;
        for (let i = 0; i < count; i++) {
          const itemHeight = 0.19 + ((i + row) % 4) * 0.045;
          lod0.box(w * 0.72, itemHeight, stride * 0.72, x,
            y + 0.04 + itemHeight / 2, z - d / 2 + 0.16 + (i + 0.5) * stride,
            material(colors[(i + 2 * row) % colors.length], 0.04, 0.82));
        }
      }
      lod0.box(w, 0.08, d, x, h - 0.04, z, frame);
      continue;
    }

    const metal = f.kind === 'workbench' || f.kind === 'toolbox';
    const top = metal ? mats.steel : mats.wood;
    lod0.box(w, 0.12, d, x, h - 0.06, z, top);
    if (f.kind === 'table' || f.kind === 'bench') {
      for (const side of [-1, 1]) {
        lod0.box(0.13, h - 0.12, d * 0.72, x + side * w * 0.35, (h - 0.12) / 2, z, top);
      }
    } else {
      lod0.box(w * 0.94, h - 0.12, d * 0.90, x, (h - 0.12) / 2, z, mats.plinth);
      for (let row = 0; row < (metal ? 3 : 1); row++) {
        lod0.box(w * 0.72, 0.045, 0.035, x, h * (0.32 + row * 0.19), z + d * 0.46,
          metal ? mats.trim : mats.getAccent(spec.accent, 0.85));
      }
    }
  }
}

// Dans renderInteriorDecor, juste avant renderEntranceDressing :
  renderPublicBuildingFixtures(spec, lod0, mats);

// 7. Nouveau test tests/blackworld-public-buildings.test.ts :
import assert from 'node:assert/strict';
import test from 'node:test';
import { getBlackowlCity } from '../src/blackworld/city-generator.ts';
import { buildBuildingColliders, type BuildingSpec } from '../src/blackworld/buildings-data.ts';
import { buildBuildingDoorSpecs } from '../src/blackworld/building-doors.ts';
import { publicBuildingFixtures } from '../src/blackworld/public-building-fixtures.ts';

const venues = [
  ['owl-town-hall', 'town_hall'],
  ['owl-supermarket', 'supermarket'],
  ['owl-public-library', 'public_library'],
  ['owl-auto-garage', 'auto_garage'],
] as const;

for (const [id, archetype] of venues) {
  test(`${id} : plan de ville, porte et circulation intérieure`, () => {
    const props = getBlackowlCity().map.props;
    const entries = props.filter(p => p.kind === 'building' && p.buildingId === id);
    assert.equal(entries.length, 1);
    const p = entries[0];
    assert.equal(p.archetype, archetype);
    assert.equal(p.enterable, true);
    assert.equal(p.solid, false);
    const b: BuildingSpec = {
      id, name: p.label ?? id, archetype, district: p.district ?? 'owl',
      x: p.x, z: p.z, w: p.w, d: p.d, floors: 1,
      enterable: true, color: p.color ?? 0xffffff, accent: 0xffffff,
    };
    const fixtures = publicBuildingFixtures(b);
    const colliders = buildBuildingColliders(b);
    const [door] = buildBuildingDoorSpecs([b]);
    assert.ok(door);
    assert.equal(door.x, b.x);
    assert.ok(door.width > 1);
    assert.ok(fixtures.length >= 4);
    for (const f of fixtures) {
      assert.ok(Math.abs(f.x - b.x) - f.w / 2 >= 1, 'l’allée centrale garde deux mètres libres');
      assert.ok(Math.abs(f.x - b.x) + f.w / 2 < b.w / 2 - 0.4);
      assert.ok(Math.abs(f.z - b.z) + f.d / 2 < b.d / 2 - 0.4);
      assert.ok(colliders.some(c => c.collisionOnly && c.x === f.x && c.z === f.z && c.w === f.w && c.d === f.d && c.h === f.h));
    }
  });
}

// À valider après intégration : npm run typecheck et npm test dans apps/blackline.
// En jeu : ouvrir chaque porte, entrer/sortir à pied, vérifier que les meubles
// bloquent bien le joueur et que les allées restent libres. Aucun test exécuté ici.
