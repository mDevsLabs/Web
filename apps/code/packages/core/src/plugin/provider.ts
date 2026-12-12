import type { PluginInternal } from "./internal.js"
import { MaiCodePlugin } from "./provider/mai.js"

/**
 * Liste unique des plugins fournisseurs embarqués : exclusivement mAI.
 */
export const ProviderPlugins: PluginInternal.InternalPlugin[] = [MaiCodePlugin]
