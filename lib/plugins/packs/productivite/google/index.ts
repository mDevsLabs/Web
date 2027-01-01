import type { PluginDefinition, PluginManifest } from "../../../core/types";
import { createCalendarTools } from "./calendar";
import { createDriveTools } from "./drive";
import { createGmailTools } from "./gmail";
import manifest from "./index.json";

export const googlePlugin: PluginDefinition = {
  createTools: (deps) => ({
    ...createGmailTools(deps),
    ...createCalendarTools(deps),
    ...createDriveTools(deps),
  }),
  manifest: manifest as PluginManifest,
};
