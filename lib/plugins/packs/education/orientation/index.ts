import type { PluginDefinition, PluginManifest } from "../../../core/types";
import {
  getEducationEstablishment,
  searchEducationEstablishments,
} from "./annuaire";
import manifest from "./index.json";
import {
  getParcoursupFormationStats,
  searchParcoursupFormations,
} from "./parcoursup";

export const orientationPlugin: PluginDefinition = {
  createTools: () => ({
    getEducationEstablishment,
    getParcoursupFormationStats,
    searchEducationEstablishments,
    searchParcoursupFormations,
  }),
  manifest: manifest as PluginManifest,
};

export {
  getEducationEstablishment,
  getParcoursupFormationStats,
  searchEducationEstablishments,
  searchParcoursupFormations,
};
