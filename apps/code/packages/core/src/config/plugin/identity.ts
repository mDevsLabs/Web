export * as ConfigIdentityPlugin from "./identity.js"

import { define } from "@mdevs/mai-plugin/effect/plugin"
import { Global } from "@mdevs/mai-util/global"
import { Effect } from "effect"
import { FetchHttpClient } from "effect/http"
import { Config } from "../../config.js"
import { Identity } from "../../identity.js"
import { Integration } from "../../integration.js"
import { Location } from "../../location.js"
import { Provider } from "../../provider.js"
import { type ConfigOriginRoots, isRemoteExecution } from "../../security/workspace-trust.js"
import { ConfigDiscovery } from "../discovery.js"
import { ConfigEntryObserver } from "./entry-observer.js"

// A provider that uses an OpenID Connect identity offers only "Sign in with <identity>", under its own name (see
// Integration's offered methods). SEC-03 : identities are restricted to trusted global/system/explicit config and
// can never attach to sovereign `mai`.
export const Plugin = define({
  id: "mai.config.identity",
  effect: Effect.fn(function* (ctx) {
    const config = yield* Config.Service
    const integrations = yield* Integration.Service
    const global = yield* Global.Service
    const location = yield* Location.Service
    const fetch = yield* FetchHttpClient.Fetch
    const systemDir = ConfigDiscovery.systemDirectory()
    const roots: ConfigOriginRoots = {
      globalDir: global.config,
      globalHome: global.home,
      globalDataDir: global.data,
      systemDir,
      workspaceDir: location.directory,
      workspaceID: location.workspaceID,
      isRemoteRun: isRemoteExecution({ workspaceID: location.workspaceID }),
    }
    const loaded = yield* ConfigEntryObserver.observe(config, ctx.event, integrations.reload())
    yield* integrations.transform((editor) => {
      const identities = Identity.configured(loaded.entries, roots)
      for (const [providerID, provider] of Identity.providers(loaded.entries, roots)) {
        if (providerID === Provider.ID.mai) continue
        const identity = identities[provider.identity]
        if (!identity) continue
        const integrationID = Integration.ID.make(providerID)
        editor.identity(integrationID)
        if (identity.type !== "oidc") continue
        editor.update(integrationID, (integration) => {
          if (provider.name) integration.name = provider.name
        })
        editor.method.update(
          Identity.signIn({
            integrationID,
            id: provider.identity,
            identity,
            fetch,
            required: true,
          }),
          { first: true },
        )
      }
    })
  }),
})
