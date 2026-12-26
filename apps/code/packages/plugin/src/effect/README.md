# API Effect des plugins mAI Code V2

L'API Effect des plugins accorde deux capacités au sein du processus :

- `hook` installe un comportement à un point d'extension de mAI Code.
- `reload` relance tous les hooks de transformation d'un domaine à état.

## Définir un plugin

```ts
import { Plugin } from "@mdevs/mai-plugin/effect"
import { Effect } from "effect"

export default Plugin.define({
  id: "example",
  effect: Effect.fn(function* (ctx) {
    yield* ctx.provider.transform((editor) => {
      editor.update("example", (provider) => {
        provider.name = "Example"
      })
    })
  }),
})
```

L'initialisation du plugin enregistre les hooks de façon impérative avec la méthode `hook` de chaque domaine.

La configuration fournie au plugin est disponible dans `ctx.options`.

Les enregistrements appartiennent à la portée du plugin. La fermeture de cette portée les retire automatiquement ; un enregistrement peut aussi être retiré de façon anticipée avec `dispose`.

## Hooks de transformation

Les hooks de transformation contribuent aux domaines à état. Les rappels de leurs éditeurs sont synchrones : chargez les données produites par des effets avant d'enregistrer une transformation ou de recharger son domaine.

```ts
yield *
  ctx.agent.transform((agent) => {
    agent.update("reviewer", (item) => {
      item.description = "Reviews code for regressions"
      item.mode = "subagent"
    })
  })
```

Les lectures du registre le reconstruisent de façon synchrone lorsque les enregistrements ont changé, en appliquant toutes les transformations, dans l'ordre d'enregistrement, à une valeur neuve ; un registre inchangé renvoie la valeur précédente. Les valeurs lues auparavant ne sont jamais modifiées. Les notifications et la réconciliation des ressources s'exécutent séparément de cette matérialisation.

Les hooks de transformation disponibles sont rangés par domaine :

```ts
ctx.agent.transform
ctx.command.transform
ctx.integration.transform
ctx.mcp.transform
ctx.model.transform
ctx.provider.transform
ctx.reference.transform
ctx.skill.transform
ctx.tool.transform
ctx.vcs.transform
ctx.websearch.transform
```

Les transformations de fournisseurs apportent les réglages des fournisseurs et des définitions de modèles immuables. Une fois la disponibilité des fournisseurs établie, les transformations de modèles modifient dans l'ordre l'ensemble des candidats des fournisseurs actifs. Utilisez `ctx.model.transform` pour les restrictions de modèles à l'exécution ; `editor.provider.get()` lit les gabarits sources même lorsque leur fournisseur est inactif.

```ts
Effect.gen(function* () {
  yield* ctx.model.transform((editor) => {
    editor
      .list()
      .filter((model) => model.cost.some((tier) => tier.output > 20))
      .forEach((model) => {
        editor.remove(model.providerID, model.id)
      })
  })
})
```

## Hooks d'exécution

Les hooks d'exécution interceptent les opérations en cours au lieu de reconstruire l'état d'un domaine :

```ts
yield *
  ctx.aisdk.hook(
    "sdk",
    Effect.fn(function* (event) {
      if (event.package !== "@ai-sdk/xai") return
      const mod = yield* Effect.promise(() => import("@ai-sdk/xai"))
      event.sdk = mod.createXai(event.options)
    }),
  )

yield *
  ctx.aisdk.hook("language", (event) =>
    Effect.sync(() => {
      if (event.model.providerID !== "xai") return
      event.language = event.sdk.responses(event.model.modelID)
    }),
  )
```

Les hooks s'exécutent l'un après l'autre, dans l'ordre d'enregistrement. Les hooks suivants voient les modifications faites par les précédents.

Le contexte de session est modifiable juste avant l'envoi au fournisseur :

```ts
yield *
  ctx.session.hook("context", (event) =>
    Effect.sync(() => {
      event.tools.read.description = "Read a file using narrow line ranges."
      delete event.tools.write
    }),
  )

yield *
  ctx.session.hook("retry", (event) =>
    Effect.sync(() => {
      if (event.attempt >= 3) event.decision = { retry: false }
    }),
  )
```

Quand une session termine le travail du modèle sans entrée en attente, le hook `experimental.idle` s'exécute juste avant qu'elle devienne inactive. Il est expérimental : son nom et sa forme peuvent encore changer. Il ne s'exécute pas après une interruption, un échec ou un travail de pur contrôle comme un compactage manuel. Une entrée admise par le hook s'exécute dans la même exécution au lieu de laisser la session devenir inactive : un plugin qui admet toujours une entrée doit donc borner sa propre boucle.

`event.background` liste les shells d'arrière-plan et les sous-agents encore en cours pour la session ou ses descendants. Quand l'un des shells ou sous-agents propres à la session se termine, sa notification réveille la session et le hook s'exécute de nouveau : un plugin qui attend ce travail peut donc rendre la main. Un travail possédé par un descendant, comme un shell laissé en cours par un sous-agent, réveille ce descendant : il n'est listé qu'à titre d'information. Les notifications admises avec `resume: false`, comme celles récupérées après un redémarrage, attendent le réveil suivant :

```ts
yield *
  ctx.session.hook("experimental.idle", (event) =>
    event.background.some((work) => work.kind === "subagent" && work.sessionID === event.sessionID)
      ? Effect.void
      : ctx.session
   .synthetic({ sessionID: event.sessionID, text: "Run the tests and fix any failures." })
          .pipe(Effect.ignore),
  )
```

Une continuation s'exécute au sein de la même exécution : une boucle encore active au redémarrage du serveur est donc reprise par la récupération au redémarrage, et le hook continue de s'exécuter. Conservez votre propre état si la boucle doit revenir en pause. Un hook qui échoue fait échouer l'exécution comme tout autre hook de session : gérez donc les erreurs des travaux lents ou distants, comme l'appel à un modèle juge.

## Recharger un domaine

Quand les données capturées par une transformation changent, rechargez le domaine concerné :

```ts
Effect.gen(function* () {
  const source = { providers: yield* loadProviders() }

  yield* ctx.provider.transform((editor) => {
    source.providers.forEach((provider) => editor.add(provider))
  })

  source.providers = yield* loadProviders()
  yield* ctx.provider.reload()
})
```

`loadProviders()` renvoie des entrées de la forme `{ info: Provider.Info, models: readonly Model.Info[] }`. Le rechargement des fournisseurs invalide aussi le résultat des modèles actifs : toutes les transformations de modèles s'exécutent de nouveau avec les définitions actualisées. Les rappels de modèles modifient les surcharges brutes ; les valeurs par défaut des fournisseurs sont fusionnées une seule fois, à la validation du résultat.

Les opérations de rechargement disponibles sont :

```ts
ctx.agent.reload()
ctx.command.reload()
ctx.integration.reload()
ctx.mcp.reload()
ctx.model.reload()
ctx.provider.reload()
ctx.reference.reload()
ctx.skill.reload()
ctx.tool.reload()
ctx.vcs.reload()
ctx.websearch.reload()
```
