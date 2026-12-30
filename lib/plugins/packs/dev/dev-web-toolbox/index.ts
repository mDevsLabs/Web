import type { PluginDefinition, PluginManifest } from "../../../core/types";
import manifest from "./index.json";
import { jsonToolbox } from "./json-toolbox";
import {
  webCodec,
  webInspectJwt,
  webParseCsv,
  webParseUrl,
  webTestRegex,
} from "./web-toolbox";

export const devWebToolboxPlugin: PluginDefinition = {
  createTools: () => ({
    jsonToolbox,
    webCodec,
    webInspectJwt,
    webParseCsv,
    webParseUrl,
    webTestRegex,
  }),
  manifest: manifest as PluginManifest,
};

export {
  jsonToolbox,
  webCodec,
  webInspectJwt,
  webParseCsv,
  webParseUrl,
  webTestRegex,
};
