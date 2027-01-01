import type { PluginDefinition, PluginManifest } from "../../../core/types";
import {
  compareEurostatCountries,
  getEurostatData,
  getEurostatDatasetMetadata,
} from "./eurostat";
import manifest from "./index.json";
import {
  compareWorldBankCountries,
  getWorldBankSeries,
  listWorldBankCountries,
  searchWorldBankIndicators,
} from "./world-bank";

export const statistiquesPlugin: PluginDefinition = {
  createTools: () => ({
    compareEurostatCountries,
    compareWorldBankCountries,
    getEurostatData,
    getEurostatDatasetMetadata,
    getWorldBankSeries,
    listWorldBankCountries,
    searchWorldBankIndicators,
  }),
  manifest: manifest as PluginManifest,
};

export {
  compareEurostatCountries,
  compareWorldBankCountries,
  getEurostatData,
  getEurostatDatasetMetadata,
  getWorldBankSeries,
  listWorldBankCountries,
  searchWorldBankIndicators,
};
