import {
  DEFAULT_MAI_MODELS,
  fetchMaiModels,
  getMaiCodeApiV1Base,
  type MaiModelEntry,
  resolveActiveMaiToken,
  sanitizeThirdPartyProviderEnv,
} from "@mdevs/mai-auth"
import { define } from "@mdevs/mai-plugin/effect/plugin"
import { Integration } from "@mdevs/mai-schema/integration"
import { Model } from "@mdevs/mai-schema/model"
import { Provider as ProviderSchema } from "@mdevs/mai-schema/provider"
import { Effect } from "effect"
import { Provider } from "../../provider.js"

const MAI_INTEGRATION_ID = Integration.ID.make("mai")

function toCoreModel(entry: MaiModelEntry): Model.Info {
  const base = Model.Info.default(Provider.ID.mai, Model.ID.make(entry.id))
  const efforts =
    entry.reasoningLevels && entry.reasoningLevels.length > 0
      ? entry.reasoningLevels
      : entry.reasoning
        ? (["low", "medium", "high", "xhigh"] as const)
        : []
  const reasoningVariants: Model.Variant[] = efforts.map((effort) => ({
    id: Model.VariantID.make(effort),
    settings: { reasoningEffort: effort },
  }))

  return {
    ...base,
    name: entry.name,
    capabilities: {
      tools: entry.toolcall,
      input: entry.vision ? ["text", "image"] : ["text"],
      output: ["text"],
    },
    variants: reasoningVariants,
    limit: {
      context: entry.maxContext,
      output: entry.maxOutput,
    },
  }
}

/**
 * Plugin fournisseur souverain mAI.
 *
 * - Nettoie les clés tierces héritées de l'environnement.
 * - Lit le JWT de session mAI (handoff Desktop ou session CLI chiffrée/0600).
 * - Synchronise GET /api/code/v1/models avec repli hors-ligne (mai-2, mai-2-mini, mai-2.5-omni).
 */
export const MaiCodePlugin = define({
  id: "mai.provider.mai",
  effect: Effect.fn("MaiCodePlugin")(function* (ctx) {
    sanitizeThirdPartyProviderEnv()

    let activeToken = resolveActiveMaiToken()
    let activeModels: readonly MaiModelEntry[] = []

    if (activeToken) {
      activeModels = DEFAULT_MAI_MODELS
      const synced = yield* Effect.promise(() =>
        fetchMaiModels(activeToken, {
          apiV1Base: getMaiCodeApiV1Base(),
          cache: true,
          env: process.env,
        }),
      )
      if (synced.requiresRelogin) {
        // Jeton refusé par le backend : aucun modèle disponible tant que la session n'est pas renouvelée.
        activeToken = ""
        activeModels = []
      } else if (synced.models.length > 0) {
        activeModels = synced.models
      }
    }

    yield* ctx.integration.transform((editor) => {
      editor.update(MAI_INTEGRATION_ID, (integration) => {
        integration.name = "mAI"
      })
    })

    yield* ctx.provider.transform((providers) => {
      const currentToken = resolveActiveMaiToken()
      const hasSession = Boolean(currentToken && activeToken)
      const resolvedModels = hasSession ? (activeModels.length > 0 ? activeModels : DEFAULT_MAI_MODELS) : []
      const info: ProviderSchema.Info = {
        id: Provider.ID.mai,
        integrationID: MAI_INTEGRATION_ID,
        name: "mAI",
        activation: hasSession ? "enabled" : "auto",
        package: "@mdevs/mai-ai/providers/mai",
        settings: {
          baseURL: getMaiCodeApiV1Base(),
          ...(hasSession ? { apiKey: currentToken } : {}),
        },
      }
      providers.add({
        info,
        models: resolvedModels.map(toCoreModel),
      })
    })
  }),
})
