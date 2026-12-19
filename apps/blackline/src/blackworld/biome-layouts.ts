import type { Prop } from "../types.ts";
import type { TreePlacement } from "./city-layout.ts";
import { districtAt } from "./districts.ts";
import { buildForestFeatures, buildMountainFeatures, buildPerimeterBuildings } from "./biome-forest-mountain.ts";
import { buildNorthLakeFeatures, buildSouthZooFeatures } from "./biome-lake-zoo.ts";
import { type BiomeLayoutData, type BiomeNavAnchor, type BiomePropSpec, type GrassTuftPlacement, ZOO_ENCLOSURES } from "./biome-layout-types.ts";
export * from "./biome-layout-types.ts";

let cachedBiomeLayouts: BiomeLayoutData | null = null;

export function getBiomeLayouts(): BiomeLayoutData {
  if (cachedBiomeLayouts) return cachedBiomeLayouts;

  const buildings = buildPerimeterBuildings();
  const trees: TreePlacement[] = [];
  const props: BiomePropSpec[] = [];
  const colliders: Prop[] = [];
  const grass: GrassTuftPlacement[] = [];
  const navAnchors: BiomeNavAnchor[] = [];

  buildForestFeatures(buildings, trees, props, colliders, grass, navAnchors);
  const chairliftLine = buildMountainFeatures(buildings, trees, props, colliders, navAnchors);
  const piers = buildNorthLakeFeatures(buildings, trees, props, colliders, navAnchors);
  const zoo = buildSouthZooFeatures(buildings, trees, props, colliders, grass, navAnchors);

  // Bordure naturelle extérieure douce à ±848 m (empêche de sortir du monde jouable de 1 700 × 1 700 m)
  // Laisser de légers garde-fous transparents ou bas aux confins des 4 biomes.
  void districtAt;

  cachedBiomeLayouts = {
    buildings,
    trees,
    props,
    colliders,
    grass,
    piers,
    chairliftLine,
    enclosures: [...ZOO_ENCLOSURES],
    plaques: zoo.plaques,
    trainWaypoints: zoo.trainWaypoints,
    trainStations: zoo.trainStations,
    aviaryGate: zoo.aviaryGate,
    navAnchors,
  };
  return cachedBiomeLayouts;
}
