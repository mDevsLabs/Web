import type { PluginDefinition, PluginManifest } from "../../../core/types";
import { getAirQuality, getAirQualityOutlook } from "./air-quality";
import manifest from "./index.json";
import { compareWeather, getWeather } from "./weather";

export const meteoPlugin: PluginDefinition = {
  createTools: () => ({
    compareWeather,
    getAirQuality,
    getAirQualityOutlook,
    getWeather,
  }),
  manifest: manifest as PluginManifest,
};

export { compareWeather, getAirQuality, getAirQualityOutlook, getWeather };
