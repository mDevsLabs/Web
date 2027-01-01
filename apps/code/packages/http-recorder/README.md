# @mdevs/mai-http-recorder

Enregistrez une fois le trafic HTTP et WebSocket réel d'Effect, puis rejouez-le à partir de cassettes JSON déterministes.

Utilisez-le pour les intégrations de fournisseurs, les nouvelles tentatives, l'interrogation périodique, les parcours en plusieurs étapes et tout test où des simulacres HTTP écrits à la main masquent trop la forme réelle des requêtes.

> Bêta publique. L'API dépend de la bêta d'Effect 4 et peut évoluer avec les modules de transport instables d'Effect.

## Installation

```sh
bun add effect@4.0.0-beta.107
bun add -d @mdevs/mai-http-recorder @effect/vitest@4.0.0-beta.107 vitest@^4
```

Le paquet prend en charge Node.js 22+ et Bun. Il n'est pas destiné aux navigateurs, aux workers ni à Deno.

Les déclarations publiées d'Effect `4.0.0-beta.107` contiennent actuellement des symboles non résolus. En attendant leur correction en amont, les consommateurs TypeScript ont besoin de :

```json
{
  "compilerOptions": {
    "skipLibCheck": true
  }
}
```

## Démarrage rapide

```ts
import { assert, describe, it } from "@effect/vitest"
import { Effect, Schema } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"
import { HttpRecorder } from "@mdevs/mai-http-recorder"

const User = Schema.Struct({
  id: Schema.Number,
  name: Schema.String,
})

const getUser = Effect.gen(function* () {
  const http = yield* HttpClient.HttpClient
  const response = yield* http.execute(HttpClientRequest.get("https://jsonplaceholder.typicode.com/users/1"))
  return yield* Schema.decodeUnknownEffect(User)(yield* response.json)
})

describe("getUser", () => {
  it.effect("loads a user", () =>
    Effect.gen(function* () {
      const user = yield* getUser

      assert.strictEqual(user.id, 1)
      assert.strictEqual(user.name, "Leanne Graham")
    }).pipe(Effect.provide(HttpRecorder.layerFetch("users/get-one"))),
  )
})
```

Lancez le test avec Vitest. La première exécution locale appelle la vraie API et enregistre :

```sh
bunx vitest run users.test.ts
```

```text
test/fixtures/recordings/users/get-one.json
```

Les exécutions suivantes rejouent cette cassette sans contacter le serveur distant. Avec `CI=true`, une cassette absente fait échouer le test au lieu de l'enregistrer.

```mermaid
flowchart TD
  Run[Lancer le test] --> Recorded{Cassette enregistrée ?}
  Recorded -->|Oui| Replay[Rejouer la cassette]
  Recorded -->|Non, en local| Record[Appeler le service et enregistrer]
  Recorded -->|Non, en CI| Fail[Échec : cassette absente]
```

Le code de l'application n'a pas besoin de savoir si une réponse est réelle ou rejouée.

## API

```ts
HttpRecorder.layer(name, options?)
HttpRecorder.layerFetch(name, options?)
HttpRecorder.layerSocket(name, options?)
HttpRecorder.layerWebSocketConstructor(name, options?)
HttpRecorder.hasCassetteSync(name, options?)
HttpRecorder.removeCassetteSync(name, options?)
```

C'est la totalité de l'API d'exécution. `layer` décore un `HttpClient` fourni par l'application ; `layerFetch` est la couche de commodité qui fournit le client `fetch` d'Effect. `layerWebSocketConstructor` décore le `Socket.WebSocketConstructor` d'Effect et enregistre chaque URL et protocole choisis dynamiquement. `layerSocket` est le décorateur de plus bas niveau, indépendant du transport, pour un `Socket.Socket` fourni par l'application.

Utilisez `hasCassetteSync` pour déclarer des tests conditionnés à des fixtures. `removeCassetteSync` supprime explicitement une cassette avant un rafraîchissement ciblé ; supprimer une cassette absente est sans effet. Les deux utilitaires appliquent la même validation de nom de cassette et le même répertoire par défaut que les couches d'enregistrement.

Utilisez `layer` pour enregistrer à travers un autre transport HTTP d'Effect :

```ts
import { NodeHttpClient } from "@effect/platform-node"
import { Layer } from "effect"

const recorder = HttpRecorder.layer("users/get-one").pipe(Layer.provide(NodeHttpClient.layerUndici))
```

L'espace de noms `HttpRecorder` expose aussi les types de configuration `RecorderOptions`, `SocketRecorderOptions`, `RedactOptions`, `RequestMatcher`, `RequestSnapshot` et `CassetteMetadata`.

## WebSockets

Les applications réelles choisissent souvent les URL WebSocket à l'intérieur de leurs services métier. Effect représente cette capacité par `Socket.WebSocketConstructor` ; la production fournit l'implémentation de la plateforme, tandis que les tests peuvent la décorer sans modifier le code de l'application.

```ts
import { NodeSocket } from "@effect/platform-node"
import { it } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { Socket } from "effect/socket"
import { HttpRecorder } from "@mdevs/mai-http-recorder"

const roundTrip = Effect.fn("Echo.roundTrip")(function* (url: string, message: string) {
  const socket = yield* Socket.makeWebSocket(url)
  const writer = yield* socket.writer
  const pull = yield* Socket.readerString(socket)
  yield* writer.write(message)
  const [echoed] = yield* pull
  yield* writer.write(new Socket.CloseEvent(1000, "done"))
  return echoed
})

it.effect("round trips a message", () =>
  roundTrip("wss://ws.postman-echo.com/raw", "hello").pipe(
    Effect.scoped,
    Effect.provide(
      HttpRecorder.layerWebSocketConstructor("echo/round-trip").pipe(
        Layer.provide(NodeSocket.layerWebSocketConstructor),
      ),
    ),
  ),
)
```

L'application de production ne fournit que `NodeSocket.layerWebSocketConstructor`. L'enregistreur apparaît dans le câblage des tests et observe chaque appel à `Socket.makeWebSocket`, y compris les URL choisies à l'exécution.

L'acquisition d'un lecteur avec `socket.reader` ou `Socket.readerString` ouvre la connexion dans la portée courante, et chaque `pull` renvoie le lot de trames suivant. Toute fermeture, propre ou non, fait échouer `pull` avec une `SocketCloseError`. N'écrivez que tant qu'un lecteur est ouvert.

Les cassettes WebSocket conservent une transcription ordonnée des trames textuelles ou binaires du client et du serveur. La relecture libère les trames serveur enregistrées jusqu'à atteindre une trame client, attend que l'application écrive la trame correspondante, puis continue. L'ordre causal est ainsi préservé sans reproduire les temps du réseau.

Les trames textuelles du client contenant du JSON sont comparées de façon canonique : l'ordre des clés n'a donc pas d'importance. Les champs modifiés ou ajoutés, le texte non JSON et les trames binaires doivent correspondre exactement après caviardage. Cette bêta ne propose volontairement aucun comparateur WebSocket personnalisé.

Une cassette de constructeur enregistre, pour chaque connexion, l'URL, les protocoles demandés, les trames et la fermeture finale. La relecture valide l'URL et les protocoles avant d'ouvrir la socket simulée. Fermer avant que toutes les trames enregistrées soient consommées fait échouer le test.

Utilisez `layerSocket` quand une couche de protocole consomme déjà un `Socket.Socket` fourni par l'application, y compris pour des transports autres que WebSocket. Cette abstraction de bas niveau n'ayant ni URL ni protocoles, ses cassettes s'identifient par leur nom et l'ordre des connexions. Une connexion est enregistrée lorsque la portée de son lecteur se termine par une fermeture normale (`1000`) ou réussit sans échec de socket ; les fermetures anormales, les échecs et les interruptions n'enregistrent rien.

Les trames textuelles subissent le même caviardage des champs JSON et du corps que les corps HTTP. Les trames binaires sont stockées sans perte en base64. Les types de trames du client et du serveur doivent correspondre à la relecture.

## Rafraîchir une cassette

Supprimez exactement les enregistrements à remplacer, puis relancez leurs tests :

```sh
rm test/fixtures/recordings/users/get-one.json
bun run test users.test.ts
```

Il n'existe volontairement aucun mode public d'écrasement. La suppression rend visible et vérifiable l'ensemble des enregistrements rafraîchis.

## Caviardage

Les réglages sûrs par défaut retirent la plupart des en-têtes et masquent les identifiants courants dans les en-têtes, les URL et les corps JSON. Complétez-les à la construction de la couche :

```ts
HttpRecorder.layerFetch("anthropic/messages", {
  redact: {
    headers: ["x-project-token"],
    allowRequestHeaders: ["anthropic-version"],
    queryParameters: ["session-id"],
    jsonFields: ["user_id"],
    url: (url) => url.replace(/\/accounts\/[^/]+/, "/accounts/{account}"),
    body: (body) => body.replaceAll(/usr_[a-z0-9]+/g, "usr_redacted"),
  },
})
```

| Option                 | Rôle                                                                           |
| ---------------------- | ------------------------------------------------------------------------------ |
| `headers`              | Ajoute des noms d'en-têtes sensibles, conservés sous la forme `[REDACTED]`.    |
| `allowRequestHeaders`  | Préserve d'autres en-têtes de requête non sensibles pour la comparaison.       |
| `allowResponseHeaders` | Préserve d'autres en-têtes de réponse non sensibles pour la relecture.         |
| `queryParameters`      | Ajoute des noms de paramètres d'URL sensibles.                                 |
| `jsonFields`           | Masque récursivement les clés JSON correspondantes des requêtes et réponses.   |
| `url`                  | Stabilise une URL après le caviardage intégré.                                 |
| `body`                 | Stabilise les corps de requête et de réponse après le caviardage JSON intégré. |

Avant d'écrire, l'enregistreur analyse la cassette entière à la recherche de formats d'identifiants courants et de valeurs issues de variables d'environnement ressemblant à des secrets. Une cassette non sûre fait échouer l'opération sans remplacer l'enregistrement existant.

Le caviardage est une défense supplémentaire, pas un substitut à la relecture. Examinez les différences des cassettes avant de les versionner.

## Correspondance et ordre

Une requête à l'exécution réserve de façon atomique la première interaction enregistrée, non utilisée, qui lui correspond. Des requêtes distinctes peuvent être rejouées dans n'importe quel ordre ou en parallèle.

Des requêtes identiques répétées consomment leurs réponses dans l'ordre de la cassette, ce qui modélise de façon déterministe les nouvelles tentatives, l'interrogation périodique et les tests de cache. Une discordance ne consomme rien, et les clés des objets JSON sont mises sous forme canonique avant la comparaison.

Les requêtes parallèles sont enregistrées dans l'ordre de leur départ, même si leurs réponses se terminent dans le désordre. Chaque interaction ne peut être réservée qu'une fois, et laisser des interactions inutilisées provoque un échec à la fermeture de la couche.

Fournissez une règle d'équivalence personnalisée quand une requête contient des données volontairement changeantes :

```ts
HttpRecorder.layerFetch("events/create", {
  match: (incoming, recorded) =>
    incoming.method === recorded.method && new URL(incoming.url).pathname === new URL(recorded.url).pathname,
})
```

## Configuration

```ts
interface RecorderOptions {
  readonly directory?: string
  readonly metadata?: Readonly<Record<string, JsonValue>>
  readonly redact?: RedactOptions
  readonly match?: RequestMatcher
}

type SocketRecorderOptions = Omit<RecorderOptions, "match">
```

`directory` vaut par défaut `<cwd>/test/fixtures/recordings`.

Consultez [`examples/`](./examples) pour des exemples HTTP et WebSocket complets.

## Cassettes

Les cassettes sont des fichiers JSON lisibles, destinés à être versionnés avec vos tests. Les interactions HTTP sont stockées dans l'ordre des requêtes. Les cassettes WebSocket conservent l'ordre observé des trames du client et du serveur. Le texte reste lisible ; les corps et trames binaires sont stockés sans perte en base64.

## Limites actuelles

- Les réponses sont mises en mémoire tampon à l'enregistrement et à la relecture : cette bêta ne convient pas aux tests qui vérifient la temporalité des flux, l'annulation ou la contre-pression.
- La relecture WebSocket préserve la chronologie et le contenu des trames, pas les temps réels du réseau ni la contre-pression.
- Les cassettes WebSocket au niveau du constructeur reproduisent les codes et raisons de fermeture, mais pas les sous-protocoles choisis, les en-têtes de négociation, la temporalité ni les échecs de transport. Les cassettes de `layerSocket`, de plus bas niveau, ne contiennent que les trames.
- Les connexions WebSocket réelles échouées ou interrompues ne sont pas enregistrées.
- Les transcriptions WebSocket restent en mémoire jusqu'à la fin de la connexion ; évitez cette bêta pour des sessions sans limite.
- Le paquet exige actuellement la bêta d'Effect exacte indiquée plus haut.
- La version `1` du format de cassette n'a pas encore d'outil de migration.

## Licence

MIT
