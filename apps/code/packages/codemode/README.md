# @mdevs/mai-codemode

Voici notre vision du Code Mode : un interpréteur léger et pur pour un langage proche de JavaScript, construit autour de l'appel d'outils. Le langage lui-même est [psychoscript](https://github.com/anomalyco/psychoscript) ; la liste de prise en charge de son interpréteur indique ce qui est pris en charge.

Plutôt que d'essayer d'isoler du JavaScript arbitraire, CodeMode n'exécute que les fonctionnalités du langage que nous implémentons. Les programmes ne peuvent accéder directement ni au réseau, ni au système de fichiers, ni aux processus, ni aux API de l'application. Ils ne communiquent avec l'extérieur que par les outils fournis par l'hôte, qui peut aussi limiter la durée d'exécution, les appels d'outils, la taille de sortie et les données.

L'idée du Code Mode a été introduite par Cloudflare. Lisez [leur article](https://blog.cloudflare.com/code-mode/) pour découvrir le concept et leur approche fondée sur des isolats.

## Différences avec JavaScript

- **Seules les API prises en charge sont disponibles.** Les programmes peuvent utiliser les outils fournis, les fonctions intégrées de JavaScript prises en charge et les globales que l'hôte ajoute par des extensions. Les minuteries, `process`, l'accès au système de fichiers, les paquets et `export` sont indisponibles.
- **Le travail inachevé est interrompu.** Les appels d'outils et les fonctions asynchrones démarrent dès qu'on les appelle. Quand le programme se termine, tout ce qui tourne encore est interrompu. Les rejets non gérés de promesses non attendues sont renvoyés comme avertissements.
- **Résultats à la manière d'une console interactive.** Sans `return` explicite, la dernière expression de premier niveau devient le résultat. `undefined` devient `null`.

Une syntaxe non prise en charge renvoie un diagnostic `UnsupportedSyntax` avec l'emplacement dans le code. Les lacunes actuelles sont suivies dans la liste de prise en charge de l'interpréteur psychoscript.

## Organisation

Le langage (compilateur, machine virtuelle, environnement d'exécution, bibliothèque standard, instantanés et pilote Effect) est le paquet [`psychoscript`](https://www.npmjs.com/package/psychoscript). `src/codemode/` est le Code Mode construit dessus : les outils et leurs schémas, le catalogue et les espaces de noms, la recherche, scanTools, OpenAPI, les hooks, maxToolCalls, CodeMode.make et Extension.make.

## Démarrage rapide

```ts
import { CodeMode, Namespace, Tool } from "@mdevs/mai-codemode"
import { Effect, Schema } from "effect"

const lookupOrder = Tool.make({
  description: "Look up an order by ID",
  input: Schema.Struct({ id: Schema.String }),
  output: Schema.Struct({ id: Schema.String, status: Schema.String }),
  execute: ({ id }) => Effect.succeed({ id, status: "open" }),
})

const runtime = CodeMode.make({
  tools: { orders: { lookup: lookupOrder } },
})

const result = await Effect.runPromise(
  runtime.execute(`
    const order = await tools.orders.lookup({ id: "order_42" })
    return { id: order.id, needsAttention: order.status !== "complete" }
  `),
)
```

`result` est toujours un [`CodeMode.Result`](#résultats).

## API

### `Tool.make`

`input` et `output` acceptent soit un schéma Effect, soit un document JSON Schema utilisé uniquement pour l'affichage. Une entrée en schéma Effect est décodée avant `execute` ; une sortie en schéma Effect est décodée et copiée de façon sûre avant que le programme la voie. Les JSON Schema ne font que façonner la signature visible par le modèle. Sans `output`, la signature utilise `Promise<void>`.

Les descriptions et les schémas sont des contrats visibles par le modèle. L'autorisation relève d'`execute`.

Définissez `freeform: true` sur un outil dont l'entrée est un unique champ texte obligatoire pour que les programmes puissent passer directement cette chaîne. Pour `{ patchText: string }`, le catalogue affiche `tools.patch(patchText: string)`, et `tools.patch("*** Begin Patch...")` transmet `{ patchText: "*** Begin Patch..." }` à la validation, aux hooks et à l'exécuteur. La forme objet fonctionne toujours.

Les enregistrements imbriqués sont le raccourci pour les espaces de noms ordinaires. Utilisez `Namespace.make` quand un espace de noms a besoin d'une description :

```ts
const runtime = CodeMode.make({
  tools: {
    orders: Namespace.make({
      description: "Purchases, fulfillment, and shipment tracking",
      tools: { lookup: lookupOrder },
    }),
  },
})
```

Les descriptions d'espaces de noms sont facultatives et participent à la recherche pour tous les outils descendants. Les noms viennent toujours des clés des enregistrements : l'enveloppe ne répète donc pas `orders`. Les points dans les clés créent des chemins imbriqués ; les autres caractères utilisent la notation entre crochets, comme `tools.context7["resolve-library-id"](...)`.

### `CodeMode.execute` et `CodeMode.make`

`CodeMode.execute({ ...options, code })` s'exécute une fois. `CodeMode.make(options)` crée un environnement réutilisable :

```ts
const runtime = CodeMode.make({ tools, limits: { timeoutMs: 30_000 } })

runtime.catalog() // descriptions structurées des outils
runtime.execute(source) // Effect<CodeMode.Result, never, ToolServices>
```

L'environnement Effect est déduit des outils fournis. Les `hooks` entourent chaque appel du programme vers l'hôte : `tool.before` et `tool.after` reçoivent `{ name, input, key }`, avec l'entrée décodée et la clé d'idempotence `<runId>:<callId>` de l'appel ; `extension.before` et `extension.after` reçoivent `{ extension, name, args }`. Un hook `after` reçoit aussi l'issue de l'appel (`success` avec sa valeur, `failure` avec son erreur, ou `interrupted`). Un hook `before` s'exécute avant que l'appel atteigne l'hôte, et son échec le refuse : la fonction hôte n'est jamais appelée et le programme intercepte l'échec comme une erreur levée. Un appel refusé échoue comme l'appel lui-même : un appel d'outil ou une globale asynchrone rejette sa promesse, une globale synchrone lève une erreur.

Les arguments des outils passent vers l'hôte comme ceux des extensions, sous forme de copies (données simples, `Date`, `Map`, `Set`, `URL`, `Headers`, erreurs), puis le Code Mode les convertit en JSON au regard du schéma de l'outil : une `Date` devient sa chaîne ISO, un `Set` ses éléments, un `URLSearchParams` sa chaîne de requête, une `Error` `{ name, message, ...champs propres }`, et les valeurs `Map` et `RegExp` deviennent `{}`. Les extensions échangent les `ArrayBuffer` et les tableaux typés comme des copies du même type. Encodez les valeurs binaires en texte ou en valeurs simples avant de les passer à un outil. Le `toJSON` propre à un programme n'est pas appelé, mais ses accesseurs de lecture le sont : chacun s'exécute une fois, avant la fonction hôte, et sa valeur passe comme donnée ; une propriété qui n'a qu'un accesseur d'écriture est omise. Une promesse ou une fonction dans un argument fait échouer l'appel : attendez-la ou passez ses données.

### Suspendre et reprendre une exécution

`CodeMode.make` renvoie un `CodeMode.Runtime`, qui peut aussi exécuter un programme pas à pas : `runtime.program(code, bindings?, { runId }?)` crée un `CodeMode.Program`, et rien ne s'exécute avant `program.run()`. Chaque appel à l'hôte reçoit une clé stable `<runId>:<callId>` (avec un UUID généré si `runId` est omis), enregistrée dans l'instantané et transmise aux outils par `execute(input, { key })` et aux hooks par `call.key`. `run()` exécute le programme dans la fibre courante jusqu'à sa fin ou sa suspension, et donne un `CodeMode.Outcome` : un `Result`, ou :

```ts
type Suspended = {
  ok: "suspended"
  state: CodeMode.Snapshot // JSON ; CodeMode.toBytes / CodeMode.fromBytes le convertissent
}

const runtime = CodeMode.make({ tools })

// en ligne
const outcome = yield * runtime.program(code).run()

// en arrière-plan, suspendu depuis une autre fibre
const program = runtime.program(code, undefined, { runId: "run-1" })
const fiber = yield * Effect.forkChild(program.run())
const suspended = yield * program.suspend() // le même Suspended que celui renvoyé par run()
const outcome = yield * Fiber.join(fiber)

// plus tard, dans ce processus ou un autre construit à partir de la même version
yield * runtime.resume(CodeMode.toBytes(suspended.state)).run()
```

Un programme ne s'exécute qu'une fois : le relancer est un défaut, créez-en un autre avec `runtime.program` ou `runtime.resume`. `run()` possède les appels à l'hôte de l'exécution : l'interrompre interrompt le programme et tous les appels en cours (et annule tout travail d'outil durable démarré).

#### Outils idempotents et durables, et suspension sûre

L'`execute` d'un outil est soit une fonction simple, soit enveloppé par `Tool.idempotent` ou `Tool.durable` :

```ts
// simple (par défaut) : la suspension est refusée pendant son exécution
Tool.make({
  description: "...",
  input: ...,
  output: ...,
  execute: (input, { key }) => compute(input),
})

// idempotent : peut être relancé sans risque ; interrompu à la suspension, relancé à la reprise avec la même clé
Tool.make({
  description: "...",
  input: ...,
  output: ...,
  execute: Tool.idempotent((input, { key }) => Db.get(input.name)),
})

// durable : continue pendant une suspension, rattaché par ses données JSON à la reprise
Tool.make({
  description: "...",
  input: ...,
  output: ...,
  execute: Tool.durable({
    start: (input, { key }) => Jobs.submit(input, key).pipe(Effect.map((id) => ({ id }))),
    wait: ({ id }, { key }) => Jobs.wait(id),
    cancel: ({ id }) => Jobs.kill(id),
  }),
})
```

- **Simple (`execute: (input, { key }) => ...`) :** non durable. La suspension est refusée tant que l'appel est en cours.
- **`Tool.idempotent(execute)` :** travail idempotent ou en lecture seule, relançable sans risque. Si une suspension survient pendant l'appel, la machine virtuelle le détache et l'interrompt sans déclencher `tool.after`, l'enregistre comme en file dans l'instantané et le relance à la reprise avec la même `key`, sans le compter deux fois dans `maxToolCalls`.
- **`Tool.durable({ start, wait, cancel })` :** travail qui survit à une exécution suspendue :
  - `start(input, { key }) => Effect<Data /* Json */>` lance le travail et renvoie des `data` JSON (dont le type est déduit dans `wait` et `cancel`) ;
  - `wait(data, { key }) => Effect<Output>` se rattache au travail en cours et attend son résultat ;
  - `cancel(data) => Effect<void>` arrête le travail quand l'exécution est réellement interrompue ou se termine, jamais lorsqu'elle est suspendue.

  Pendant `start`, l'appel bloque la suspension. Une fois les données JSON renvoyées, l'appel passe à l'état `started`, ses données sont enregistrées dans l'instantané et la suspension est autorisée. `wait` n'est pas lié à l'`await` JavaScript du programme : la machine virtuelle appelle `wait(data)` dès le retour de `start`, puis de nouveau pour chaque appel `started` au début de `resume`, quoi que le programme fasse de la promesse de l'appel (l'attendre immédiatement, la passer à `Promise.all`, chaîner `.then` ou la garder dans une variable pour l'attendre plus tard).

`program.suspend(options?)` enregistre l'état de l'exécution et l'arrête aussitôt, et `run()` renvoie le même `Suspended`. La suspension n'est autorisée que si chaque appel en cours est en file, idempotent (`Tool.idempotent`, ou un `Host.fn` marqué `{ type: "async", idempotent: true }`), ou durable et à l'état `started` (`Tool.durable` ou `Host.durableFn`). Si un autre appel à l'hôte est en cours (outil simple, appel durable encore dans `start`, `search` ou appel d'extension simple), `suspend` échoue avec une `CodeMode.SuspendError` qui nomme chaque appel bloquant dans `running` par sa `key` et son `path` (`tools.x.y`, `search`, `fetch`), et l'exécution continue sans être touchée. Les appels d'outils en file mais non démarrés ne bloquent pas : ils démarrent à la reprise. Les résultats déjà en attente dans la boîte de réception font partie de l'état. Une suspension après la fin de l'exécution donne son résultat ; une suspension demandée avant le démarrage de `run()` attend ce démarrage (indéfiniment s'il n'a jamais lieu).

La suspension est immédiate : le programme partage le fil d'exécution avec l'appelant et se trouve donc à une frontière d'étape. Ses vérifications, l'enregistrement de l'état et son contrôle au regard d'`options.maxBytes` ont lieu avant toute modification de l'exécution : un état impossible à enregistrer ou trop volumineux fait donc échouer la suspension de la même façon.

Une exécution reprise conserve les limites avec lesquelles elle a été enregistrée : `timeoutMs` compte le temps actif sur toutes les reprises, et `maxToolCalls` chaque appel admis de l'exécution (le Code Mode les garde dans les `metadata` de l'exécution, enregistrées avec l'état). Un état ne se reprend qu'avec la même construction de psychoscript et les mêmes globales de l'hôte (les mêmes globales d'extensions, avec les mêmes hooks `snapshot`). L'état est vérifié à l'exécution du programme repris : son `run()` échoue avec une `CodeMode.SnapshotError` s'il ne peut pas être repris ici ou s'il est mal formé. Les fonctions intégrées sont enregistrées par leur nom et seules leurs modifications sont copiées.

### `Extension.make`

Les extensions sont des fonctions de l'hôte qu'un programme appelle directement comme des globales, par exemple `fetch`. Contrairement aux outils, elles ne figurent pas dans le catalogue, ne comptent pas dans `maxToolCalls` et ne sont pas décrites au modèle ; l'hôte décide de leur sens.

```ts
const web = Extension.make({ name: "web", globals: { fetch: async (url: string) => globalThis.fetch(url) } })
const runtime = CodeMode.make({ tools, extensions: [web] })
```

Une fonction simple est le raccourci d'un `Host.fn` synchrone : elle peut renvoyer une valeur, une Promise ou un Effect. L'Effect d'une globale synchrone s'exécute entièrement avant le retour de l'appel, ce qui permet à l'hôte de proposer des appels bloquants comme `fs.readFileSync` ; une fonction `async` donne au programme une promesse. Utilisez `Host.fn` pour tout ce que le raccourci ne peut pas exprimer : une fonction asynchrone non déclarée `async`, un appel idempotent relançable après une suspension, une fonction avec des hooks d'instantané ou une fonction constructible. Les besoins d'un Effect rejoignent l'environnement comme ceux d'un outil, l'hôte peut donc fournir des services propres à chaque exécution, comme la session appelante :

```ts
import { Extension, Host } from "@mdevs/mai-codemode"

const web = Extension.make({
  name: "web",
  globals: {
    fetch: Host.fn(
      (args) =>
        Effect.gen(function* () {
   const session = yield* Session
   yield* session.authorize(args[0] as string)
          return yield* Effect.promise(() => globalThis.fetch(args[0] as string))
        }),
      { type: "async" },
    ),
  },
})
const runtime = CodeMode.make({ extensions: [web] })
const result = yield * runtime.execute(code).pipe(Effect.provideService(Session, session))
```

`Host.fn` conserve les autres options de psychoscript. `constructible: true` permet d'appeler la fonction avec `new`, comme une classe telle que `Bun.Glob` ; `new` l'appelle comme un appel simple et le programme obtient ce qu'elle renvoie. `takesFunctions: true` permet à une fonction issue d'un résultat de repasser dans un argument, pour que `copy(dest, file(src))` sache ce qu'il a reçu ; sans cela, les fonctions des arguments sont omises, comme pour les outils. `{ type: "async", idempotent: true }` marque un appel relançable après une suspension, et `Host.durableFn` crée un appel qui survit à une exécution suspendue, comme `Tool.durable` : `start` lance le travail et renvoie des `data` JSON, `wait` s'y rattache (de nouveau après une reprise) et `cancel` l'arrête quand l'exécution se termine réellement. `Host.namespace` résout à la demande des fonctions hôtes par leur chemin, comme un espace de noms d'outils.

Toute valeur qui traverse dans un sens ou dans l'autre est convertie, jamais partagée : les arguments entrent sous forme de copies (un accesseur du programme s'exécute et passe comme sa valeur ; une propriété à accesseur d'écriture seul est omise), les résultats sortent sous forme de copies, et une fonction contenue dans un résultat s'appelle de la même façon. Les globales et les fonctions propres au programme ne repassent jamais : elles sont omises, comme dans les arguments d'outils. Une globale qui masque une fonction intégrée ou une autre extension provoque une erreur dans `CodeMode.make`.

Les fonctions contenues dans un résultat n'ont pas de forme en données : une exécution suspendue les perd par défaut, et les appeler après une reprise lève une `TypeError`. Une fonction hôte peut les préserver à travers la suspension avec ses propres hooks `snapshot`. `encode` reçoit la valeur renvoyée par la fonction, telle quelle, et renvoie des données simples (valeurs JSON et `Uint8Array`) ; à la reprise, `decode` reçoit ces données une fois par valeur et renvoie une valeur hôte de même forme, dont les fonctions sont ensuite appelées par les copies restaurées du programme :

```ts
const web = Extension.make({
  name: "web",
  globals: {
    fetch: Host.fn(
      async (args) =>
        makeResponse({ url: args[0] as string, body: await (await globalThis.fetch(args[0] as string)).bytes() }),
      {
        type: "async",
        snapshot: {
          encode: (value) => (value as Response & { [saved]: { url: string; body: Uint8Array } })[saved],
          decode: (data) => makeResponse(data as { url: string; body: Uint8Array }),
        },
      },
    ),
  },
})
```

Une suspension échoue (et l'exécution continue) quand `encode` lève une erreur ou renvoie des données qui ne sont pas simples. Un instantané enregistré avec les hooks d'une fonction hôte ne se reprend que dans un environnement dont les globales de mêmes noms ont aussi des hooks `snapshot`.

Une globale peut aussi être un objet de fonctions, comme `fs`, ou une donnée simple comme `path.sep`. Chaque fonction hôte accessible depuis elle est un point d'entrée au même titre qu'une globale : les appels déclenchent les hooks `extension` avec leur chemin pour nom (`fs.readFile`, `fs.promises.readFile`).

Les programmes chargent les globales comme le code Node charge des modules. `import` et `require` désignent une globale par son nom de module Node, avec ou sans `node:` ; `fs/promises`, `url`, `util` et `buffer` pointent vers les globales qui les fournissent, et une extension peut ajouter ses propres noms (`modules: { bun: "Bun" }` fait que `import { file } from "bun"` charge `Bun`). Il n'y a pas de paquets : tout le reste lève une erreur.

```js
import fs, { readFile } from "node:fs" // la globale `fs`, si l'hôte en fournit une
import { URL } from "url"
const crypto = require("crypto")
const { default: same } = await import("fs")
```

### Outils OpenAPI

`OpenAPI.fromSpec` convertit un document OpenAPI 3.x en un outil par opération prise en charge. Les `operationId` à points créent des espaces de noms :

```ts
const api = OpenAPI.fromSpec({ spec, auth: { resolve } })
const runtime = CodeMode.make({ tools: { mai: api.tools } })
```

Le résultat synchrone est `{ tools, skipped }`. Les opérations dont l'encodage des paramètres n'est pas pris en charge, dont le corps de requête n'a pas de contenu JSON, qui relèvent de WebSocket ou SSE, ou qui renvoient du binaire sont signalées dans `skipped`.

L'authentification est résolue par l'hôte et jamais montrée au modèle. Les outils générés exigent `HttpClient.HttpClient`. Les signatures de requête omettent les propriétés `readOnly` ; les signatures de réponse omettent les propriétés `writeOnly`. Ces JSON Schema façonnent les signatures visibles par le modèle mais ne filtrent pas les valeurs à l'exécution : les propriétés imbriquées des corps JSON et les réponses décodées du serveur passent inchangées. Les options sont détaillées dans `src/codemode/openapi/types.ts`.

## La couche langage

Le Code Mode repose sur [psychoscript](https://github.com/anomalyco/psychoscript), qui exécute des programmes sur les globales hôtes fournies par Host et Runtime.make. Consultez son README pour cette API.

## Résultats

Chaque exécution renvoie :

```ts
type Result =
  | {
      readonly ok: true
      readonly value: CodeMode.DataValue
      readonly warnings?: ReadonlyArray<CodeMode.Diagnostic>
      readonly logs?: ReadonlyArray<string>
      readonly truncated?: boolean
      readonly toolCalls: ReadonlyArray<CodeMode.ToolCall>
    }
  | {
      readonly ok: false
      readonly error: CodeMode.Diagnostic
      readonly logs?: ReadonlyArray<string>
      readonly truncated?: boolean
      readonly toolCalls: ReadonlyArray<CodeMode.ToolCall>
    }
```

`value` est sûr pour le JSON. `warnings` contient des diagnostics non bloquants, `logs` la sortie console du programme, et `truncated` indique que la sortie conservée a été coupée par `maxOutputBytes`. `toolCalls` conserve les appels admis dans l'ordre, y compris après un échec.

Types de diagnostics :

| Type                    | Signification                                                                                 |
| ----------------------- | --------------------------------------------------------------------------------------------- |
| `ParseError`            | Le code est vide ou ne peut pas être analysé.                                                 |
| `UnsupportedSyntax`     | Le JavaScript analysé sort du sous-ensemble pris en charge.                                   |
| `UnknownTool`           | Le programme a désigné un outil indisponible.                                                 |
| `InvalidToolInput`      | L'entrée de l'outil a échoué au décodage par schéma ou à la copie sûre.                       |
| `InvalidToolOutput`     | La sortie de l'outil a échoué au décodage par schéma ou à la copie sûre.                      |
| `InvalidDataValue`      | Les données du programme ont violé le contrat des données simples.                            |
| `ToolCallLimitExceeded` | Le programme a dépassé `maxToolCalls`.                                                        |
| `TimeoutExceeded`       | Délai dépassé ; en avertissement, un travail d'arrière-plan a été interrompu après le retour. |
| `ToolFailure`           | Un outil a refusé ou échoué.                                                                  |
| `ExecutionFailure`      | Le programme a levé une erreur ou une autre erreur d'exécution est survenue.                  |
| `Truncated`             | Avertissement seulement : d'autres avertissements ont été omis à cause de `maxOutputBytes`.   |

Les échecs et défauts de l'hôte rapportent leurs messages et leurs causes. Les sorties invalides incluent l'erreur de validation ou de copie. L'interruption se propage sans devenir un diagnostic d'erreur.

## Découverte

`runtime.catalog()` renvoie pour chaque outil visible des descripteurs structurés : chemin exact, description et signature TypeScript générée. Les hôtes composent à partir d'eux leurs propres instructions destinées au modèle ; `CodeMode.searchSignature` et `CodeMode.toolExpression(path)` fournissent les formes exactes d'appel.

La fonction intégrée synchrone `search(...)` est toujours disponible. Elle permet la recherche par chemin exact, la recherche limitée à un espace de noms, le parcours avec une requête vide et la pagination, et renvoie des chemins appelables avec leurs signatures complètes. Son résultat peut être utilisé directement, attendu ou chaîné avec `then`, `catch` et `finally` : les programmes fonctionnent quelle que soit la façon dont ils le traitent. La recherche compte dans `maxToolCalls`. Elle porte aussi sur les descriptions des `Namespace` englobants. Une simple chaîne est la requête : `search("issues")` équivaut à `search({ query: "issues" })`.

## Limites d'exécution

| Limite           | Valeur par défaut | Porte sur                                        |
| ---------------- | ----------------- | ------------------------------------------------ |
| `timeoutMs`      | illimitée         | La durée totale d'exécution.                     |
| `maxToolCalls`   | illimitée         | Les appels d'outils admis.                       |
| `maxOutputBytes` | illimitée         | La valeur de résultat et les journaux conservés. |

Les limites d'exécution n'ont aucune valeur par défaut.

Une configuration de limite invalide lève une `RangeError`. Les avertissements disposent d'un budget distinct égal à `maxOutputBytes`. La troncature ne fait pas échouer l'exécution ; une valeur trop volumineuse devient une chaîne avec un marqueur intégré. Les délais interrompent les appels d'outils et les boucles actives, tandis qu'un résultat renvoyé avant l'expiration du nettoyage reste un succès, avec un avertissement `TimeoutExceeded`. La concurrence des appels d'outils n'est pas restreinte. Les données à la frontière sont limitées à 32 niveaux d'imbrication.
