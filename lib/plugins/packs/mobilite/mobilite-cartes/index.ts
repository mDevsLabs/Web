import type { PluginDefinition, PluginManifest } from "../../../core/types";
import manifest from "./index.json";
import {
  getMobilityDatasetDetails,
  searchMobilityDatasets,
} from "./mobilite-fr";
import { geocodeOsmPlace, reverseGeocodeOsm } from "./openstreetmap";

export const mobiliteCartesPlugin: PluginDefinition = {
  createTools: () => ({
    geocodeOsmPlace,
    getMobilityDatasetDetails,
    reverseGeocodeOsm,
    searchMobilityDatasets,
  }),
  manifest: manifest as PluginManifest,
};

export {
  geocodeOsmPlace,
  getMobilityDatasetDetails,
  reverseGeocodeOsm,
  searchMobilityDatasets,
};
