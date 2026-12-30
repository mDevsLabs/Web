import type { PluginDefinition, PluginManifest } from "../../../core/types";
import manifest from "./index.json";
import {
  getWikidataEntities,
  getWikidataEntity,
  searchWikidataEntities,
} from "./wikidata";
import {
  wikipediaGetArticleContent,
  wikipediaGetSummary,
  wikipediaSearch,
} from "./wikipedia";
import { defineWiktionaryTerm } from "./wiktionary";

export const wikimediaPlugin: PluginDefinition = {
  createTools: () => ({
    defineWiktionaryTerm,
    getWikidataEntities,
    getWikidataEntity,
    searchWikidataEntities,
    wikipediaGetArticleContent,
    wikipediaGetSummary,
    wikipediaSearch,
  }),
  manifest: manifest as PluginManifest,
};

export {
  defineWiktionaryTerm,
  getWikidataEntities,
  getWikidataEntity,
  searchWikidataEntities,
  wikipediaGetArticleContent,
  wikipediaGetSummary,
  wikipediaSearch,
};
