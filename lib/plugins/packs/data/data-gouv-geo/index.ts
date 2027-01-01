import type { PluginDefinition, PluginManifest } from "../../../core/types";
import { getDataGouvDataset, searchDataGouvDatasets } from "./data-gouv";
import {
  getFrenchCommune,
  listFrenchTerritories,
  searchFrenchCommunes,
} from "./geo-api";
import manifest from "./index.json";

export const dataGouvGeoPlugin: PluginDefinition = {
  createTools: () => ({
    getDataGouvDataset,
    getFrenchCommune,
    listFrenchTerritories,
    searchDataGouvDatasets,
    searchFrenchCommunes,
  }),
  manifest: manifest as PluginManifest,
};

export {
  getDataGouvDataset,
  getFrenchCommune,
  listFrenchTerritories,
  searchDataGouvDatasets,
  searchFrenchCommunes,
};
