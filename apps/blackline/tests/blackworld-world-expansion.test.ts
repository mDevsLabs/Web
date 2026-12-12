import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  ALL_CITIZEN_IDENTITIES,
  CIVIC_PROFESSION_NPCS,
  isHostileWardrobe,
  SECURITY_AND_DEFENDER_IDENTITIES,
} from '../src/blackworld/npc-identities.ts';
import { DIALOGUE_SCRIPTS } from '../src/blackworld/dialogue-catalog.ts';
import { getBiomeLayouts } from '../src/blackworld/biome-layouts.ts';
import { LAKE_ISLANDS, LAKE_WATER_Y, terrainHeightAt, terrainSurfaceAt } from '../src/blackworld/terrain.ts';
import { AnimalModelFactory, type AnimalSpeciesId } from '../src/blackworld/animal-models.ts';
import {
  acceptAndLoadContractForTruck,
  createLogisticsState,
  getTruckParcels,
} from '../src/blackworld/logistics-contracts.ts';
import { getBlackowlCity } from '../src/blackworld/city-generator.ts';

describe('BlackWorld · Nouveaux PNJ (policiers, facteurs, vendeurs, gardes nature)', () => {
  it('enregistre les nouveaux métiers sans tenue hostile ni doublon d’identifiant', () => {
    const ids = new Set<string>();
    for (const npc of CIVIC_PROFESSION_NPCS) {
      assert.equal(ids.has(npc.id), false, `Identifiant PNJ en doublon : ${npc.id}`);
      ids.add(npc.id);
      assert.equal(isHostileWardrobe(npc.wardrobe), false, `Tenue hostile interdite pour ${npc.id}`);
    }
    assert.ok(SECURITY_AND_DEFENDER_IDENTITIES.some((n) => n.wardrobe === 'police_officer'));
    assert.ok(ALL_CITIZEN_IDENTITIES.filter((n) => n.wardrobe === 'postal_worker').length >= 3);
    assert.ok(ALL_CITIZEN_IDENTITIES.some((n) => n.wardrobe === 'street_vendor'));
    assert.ok(ALL_CITIZEN_IDENTITIES.some((n) => n.wardrobe === 'market_seller'));
    assert.ok(ALL_CITIZEN_IDENTITIES.some((n) => n.wardrobe === 'park_ranger'));
  });

  it('expose des dialogues dédiés pour policiers, facteurs et vendeurs ambulants', () => {
    const ids = new Set(DIALOGUE_SCRIPTS.map((d) => d.id));
    assert.ok(ids.has('dlg-police-patrol'));
    assert.ok(ids.has('dlg-postal-carrier'));
    assert.ok(ids.has('dlg-street-vendor'));
  });
});

describe('BlackWorld · Décors des 4 biomes périphériques & physique', () => {
  const layout = getBiomeLayouts();

  it('enrichit la Forêt Est avec de nouveaux arbres et buissons (érables, épicéas géants, buissons à baies/fleuris, souches)', () => {
    const forestTrees = layout.trees.filter((t) => t.district === 'foret_est');
    const kinds = new Set(forestTrees.map((t) => t.kind));
    for (const expected of ['maple', 'giant_spruce', 'berry_bush', 'flowering_bush', 'mossy_stump'] as const) {
      assert.ok(kinds.has(expected), `Essence manquante en Forêt Est : ${expected}`);
    }
  });

  it('place les véhicules statiques alpins et bonhommes de neige hors pistes de luge', () => {
    const alpineKinds = new Set(['snowman', 'snow_groomer', 'parked_snowmobile', 'parked_alpine_4x4']);
    const alpineProps = layout.props.filter((p) => p.district === 'montagnes_ouest' && alpineKinds.has(p.kind));
    assert.ok(alpineProps.some((p) => p.kind === 'snowman'), 'Bonhommes de neige attendus en montagne');
    assert.ok(alpineProps.some((p) => p.kind === 'snow_groomer'), 'Dameuses statiques attendues en montagne');
    assert.ok(alpineProps.some((p) => p.kind === 'parked_snowmobile'), 'Motoneiges statiques attendues en montagne');
    assert.ok(alpineProps.some((p) => p.kind === 'parked_alpine_4x4'), '4x4 alpins statiques attendus en montagne');
    for (const prop of alpineProps) {
      assert.notEqual(
        terrainSurfaceAt(prop.x, prop.z),
        'sled_track',
        `Le décor ${prop.kind} ne doit pas empiéter sur une piste de luge`
      );
    }
  });

  it('aligne strictement les 3 îles du Lac Nord (Phare, Kiosque & Mini-Île aux Pins) sur la terre ferme émergée', () => {
    assert.equal(LAKE_ISLANDS.length, 3);
    for (const isl of LAKE_ISLANDS) {
      const h = terrainHeightAt(isl.x, isl.z);
      assert.ok(
        h > LAKE_WATER_Y + 0.8,
        `L’île ${isl.name} doit émerger nettement au-dessus de l’eau (h=${h.toFixed(2)}, eau=${LAKE_WATER_Y})`
      );
    }
    const lighthouse = layout.props.find((p) => p.kind === 'lighthouse');
    const gazebo = layout.props.find((p) => p.kind === 'gazebo');
    const miniCamp = layout.props.find((p) => p.district === 'lac_nord' && p.kind === 'brazier');
    assert.ok(lighthouse && terrainHeightAt(lighthouse.x, lighthouse.z) > LAKE_WATER_Y + 0.8);
    assert.ok(gazebo && terrainHeightAt(gazebo.x, gazebo.z) > LAKE_WATER_Y + 0.8);
    assert.ok(miniCamp && terrainHeightAt(miniCamp.x, miniCamp.z) > LAKE_WATER_Y + 0.8);
  });

  it('construit sans erreur les 30 espèces animales du Bio-Zoo (22 affinées + 8 nouvelles)', () => {
    const factory = new AnimalModelFactory();
    const allSpecies: readonly AnimalSpeciesId[] = [
      'lion', 'giraffe', 'zebra', 'elephant', 'polar_bear', 'penguin', 'seal',
      'brown_bear', 'wolf', 'deer', 'ibex', 'tiger', 'crocodile', 'tortoise',
      'flamingo', 'parrot', 'toucan', 'eagle', 'dolphin', 'manta_ray', 'squirrel', 'duck',
      'rhino', 'hippo', 'arctic_fox', 'giant_panda', 'kangaroo', 'gorilla', 'hammerhead_shark', 'sea_turtle',
    ];
    for (const sp of allSpecies) {
      const vis = factory.build(sp, 1);
      assert.ok(vis.full.children.length > 0, `Modèle full vide pour ${sp}`);
      assert.ok(vis.mid.children.length > 0, `Modèle mid vide pour ${sp}`);
    }
    factory.dispose();
  });
});

describe('BlackWorld · Livraisons camion simplifiées (1 clic)', () => {
  it('accepte un contrat et charge automatiquement tous ses colis dans la soute du camion ciblé', () => {
    const city = getBlackowlCity();
    const net = city.logisticsNetwork;
    const state = createLogisticsState(net.destinations);
    const firstContract = state.availableContracts[0];
    assert.ok(firstContract);

    const res = acceptAndLoadContractForTruck(state, firstContract.id, 'truck-dock-1', net.destinations);
    assert.ok(res);
    assert.equal(res.loadedCount, firstContract.parcels.length);
    const inTruck = getTruckParcels(state, 'truck-dock-1');
    assert.equal(inTruck.length, firstContract.parcels.length);
    assert.ok(inTruck.every((p) => p.status === 'truck' && p.truckId === 'truck-dock-1'));
  });
});
