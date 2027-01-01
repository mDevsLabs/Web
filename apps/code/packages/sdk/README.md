# @mdevs/mai-sdk

Hôte intégré **mAI Code** pour applications Promise et Effect. Le SDK exécute le routeur HTTP assemblé du serveur en mémoire, sans ouvrir de port ni ajouter de saut réseau.

```ts
import { MaiCode } from "@mdevs/mai-sdk"

await using mai = await MaiCode.create()
const session = await mai.sessions.create({
  location: { directory: "/workspace" },
})
```

Passez les plugins Promise importés dans `plugins`, ou enregistrez-en un plus tard avec `await mai.plugin(plugin)`.

L'API Promise utilise les mêmes valeurs, erreurs, options de requête et flux `AsyncIterable` que `@mdevs/mai-client`.

Les hôtes embarqués sont silencieux par défaut. Définissez `log` pour recevoir des entrées de journal structurées :

```ts
await using mai = await MaiCode.create({
  log: {
    level: "warn",
    emit: (entry) => console.error(entry.message, entry.attributes, entry.cause),
  },
})
```

`close()` et `Symbol.asyncDispose` libèrent les ressources du routeur, les services de Location, les fibres et les enregistrements de plugins à portée.

## Plugins sélectionnés par session

Utilisez `instances` lorsque des sessions d'un même répertoire ont besoin de plugins applicatifs différents. L'application choisit une clé stable à partir des métadonnées de la session ; le SDK construit et met en cache une instance pour cette clé et la Location actuelle de la session.

```ts
import { MaiCode } from "@mdevs/mai-sdk"
import { threads } from "./threads"
import { slackPlugin } from "./slack-plugin"

await using mai = await MaiCode.create({
  database: { path: "./sessions.db" },
  instances: {
    key(session) {
      const threadID = session.metadata?.threadID
      if (typeof threadID !== "string") throw new Error("Session has no thread ID")
      return threadID
    },
    configure: async (threadID) => ({
      plugins: [slackPlugin(await threads.get(threadID))],
    }),
  },
})

const session = await mai.sessions.create({
  location: { directory: "/workspace" },
  metadata: { threadID: "thread-42" },
})
await mai.sessions.prompt({ sessionID: session.id, text: "Review the changes" })
```

`threads` et `slackPlugin` sont des modules de l'application. `key` est synchrone et doit seulement choisir une identité, pas initialiser des plugins. `configure` renvoie des définitions de plugins ; leur initialisation reçoit le `ctx.location` de l'instance choisie.

- La même clé et la même Location partagent une seule instance active. Des répertoires ou des identifiants d'espace de travail différents donnent toujours des instances distinctes, même avec la même clé applicative.
- `configure` s'exécute quand l'instance est absente du cache, pas à chaque prompt. Les instances chargées vivent jusqu'à la fermeture de l'hôte ; changez la clé applicative ou redémarrez l'hôte pour reconstruire leur configuration initiale. Les transformations et rechargements de plugins restent disponibles pendant cette durée.
- La lecture des métadonnées, des messages, de la boîte de réception et du contexte d'une session n'initialise pas les plugins ; les listes de permissions et de formulaires lisent des services d'instance et acquièrent donc l'instance de la session. Un échec de configuration, ou un plugin fourni signalé en échec après activation (y compris un échec d'initialisation ou un identifiant en collision avec une entrée `plugins` de l'hôte, ce dernier conservant l'identifiant), empêche l'acquisition des capacités, sans repli sur une autre instance. Une requête ultérieure peut réessayer une construction échouée.
- Le middleware HTTP de prompt existant acquiert aussi les capacités pour une nouvelle tentative idempotente. Après un redémarrage, cette tentative peut reconstruire les plugins avant de renvoyer l'admission d'origine ; la préparation du prompt et les hooks ne sont pas relancés. Un échec de configuration peut donc bloquer la tentative même si son entrée était déjà enregistrée.
- Le choix d'une instance n'est pas une frontière d'autorisation ni d'isolation du stockage. Les API de session des plugins et le stockage durable fondé sur l'identifiant de plugin conservent leur portée normale.
- Sans `instances`, le partage par Location habituel est conservé. Les plugins communs à l'hôte restent distincts de la configuration choisie par session ; conservez la politique de catalogue à l'échelle de l'hôte quand une génération sans Location en a besoin.

### Redémarrage et durée de vie

Le sélecteur est installé avant le début de la récupération automatique. Ses rappels doivent pouvoir charger les données de l'application sans dépendre de la poignée `mai` renvoyée ni d'un enregistrement ultérieur. Les fonctions sont reconstruites, pas sérialisées.

Utilisez un `database.path` persistant pour récupérer les sessions après un redémarrage ; la base par défaut est en mémoire. Workerd utilise le stockage du Durable Object qu'on lui injecte. Après un redémarrage, la prochaine opération qui exige des capacités, ou la vidange de récupération, reconstruit l'instance choisie à partir des métadonnées de session enregistrées et des données de l'application.

Les ressources des plugins Promise s'acquièrent dans `setup` et se libèrent dans sa fonction de nettoyage. La configuration Effect peut acquérir des ressources dans la portée d'instance fournie et exiger des services fournis au point d'entrée du SDK (voir la section Effect).

## Workerd

Utilisez le point d'entrée Workerd dans un Durable Object Cloudflare. Gardez un seul hôte pendant toute la vie de l'instance de l'objet, au lieu d'en créer un par requête.

```ts
import { MaiCodeWorkerd } from "@mdevs/mai-sdk/workerd"
import myPlugin from "./my-plugin"

export class MaiCodeDO {
  private readonly mai: Promise<MaiCodeWorkerd.Interface>

  constructor(state: DurableObjectState) {
    this.mai = state.blockConcurrencyWhile(() =>
      MaiCodeWorkerd.create({
        storage: state.storage,
        config: { default_agent: "build" },
        plugins: [myPlugin],
      }),
    )
  }

  async fetch() {
    const mai = await this.mai
    return Response.json(await mai.server.info())
  }

  async alarm() {
    const mai = await this.mai
    await mai.alarm()
  }
}
```

`blockConcurrencyWhile` retient tous les événements du Durable Object jusqu'à ce que l'hôte soit prêt, et réinitialise l'objet si l'initialisation échoue. La Promise conservée donne aux gestionnaires de requêtes un accès direct au même hôte après le démarrage. La configuration est un objet JavaScript typé, et les plugins sont des valeurs importées, intégrées au Worker.

## Effect

L'API native Effect reste disponible depuis `@mdevs/mai-sdk/effect` :

```ts
import { MaiCode } from "@mdevs/mai-sdk/effect"

const mai = yield * MaiCode.create()
const session = yield * mai.sessions.get({ sessionID })
```

Le point d'entrée Workerd pour Effect est `@mdevs/mai-sdk/workerd/effect` (transmettez la méthode `alarm()` du Durable Object à `mai.alarm`, ou à `mai.workspace.suspendIdle()` si vous consommez `MaiCodeWorkerd.layer`).

La configuration Effect utilise les mêmes clés et règles de durée de vie, avec des valeurs `Session.Info` canoniques et une fabrique qui renvoie un Effect. `configure` peut exiger des services ; `MaiCode.create` et `MaiCode.layer` portent ces besoins, que l'application satisfait là où elle construit le SDK, comme pour tout autre rappel Effect :

```ts
import { MaiCode } from "@mdevs/mai-sdk/effect"
import { Effect, Layer, Schema } from "effect"
import { Threads } from "./threads-effect"
import { slackPlugin } from "./slack-plugin-effect"

const threadMetadata = Schema.decodeUnknownSync(Schema.Struct({ threadID: Schema.String }))
const mai = MaiCode.layer({
  database: { path: "./sessions.db" },
  instances: {
    key: (session) => threadMetadata(session.metadata).threadID,
    configure: (threadID) =>
      Effect.gen(function* () {
        const threads = yield* Threads
        return { plugins: [slackPlugin(yield* threads.get(threadID))] }
      }),
  },
}).pipe(Layer.provide(Threads.layer))
```

Les ressources acquises dans `configure` appartiennent toujours à l'instance, pas à la portée dans laquelle le SDK a été construit. Les deux points d'entrée Workerd acceptent aussi `instances`. Les types publics `MaiCode.InstanceOptions` et `MaiCode.InstanceConfiguration` décrivent les rappels Promise ou Effect correspondants.
