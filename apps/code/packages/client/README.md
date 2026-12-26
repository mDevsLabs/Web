# @mdevs/mai-client

Cible de génération privée pour les clients dérivés directement de la surface `HttpApi` Effect de **mAI Code**.

## Points d'entrée

- `@mdevs/mai-client` : client Promise sans Effect, fondé sur `fetch`.
- `@mdevs/mai-client/effect` : client réseau Effect complet, qui utilise un `HttpClient` fourni par l'environnement.

La surface générée comprend tous les groupes HTTP standards de l'API concrète du serveur. Le compilateur de build lit `@mdevs/mai-server/api` ; le code Effect généré importe une projection locale au client, construite à partir de Protocol, et un test d'équivalence de génération empêche toute dérive du transport. Les transports particuliers, comme la connexion WebSocket du PTY, restent hors du client HTTP générique. Lancez `bun run generate` après une modification du contrat, et `bun run check:generated` pour détecter un écart avec la sortie versionnée.

Le point d'entrée Effect utilise des valeurs décodées canoniques telles que `Session.ID`, `Location.Ref` et `Prompt`. Ces types proviennent du paquet léger `@mdevs/mai-schema` et sont réexportés pour que les appelants ne dépendent que de la surface du client. Protocol gère la construction des points d'accès et le placement des middlewares ; Server fournit les clés de middleware concrètes utilisées par l'API au moment du build.

La racine Promise reste structurelle et ne dépend ni de Core ni d'Effect à l'exécution. `/effect` dépend uniquement d'Effect, Schema et Protocol, et peut être intégré sans risque dans un bundle navigateur. Des tests de frontières de bundle font respecter les deux graphes d'importation.

Les consommateurs Effect construisent des entrées décodées canoniques :

```ts
import { AbsolutePath, Location, MaiCode, Prompt } from "@mdevs/mai-client/effect"

const client = yield * MaiCode.make({ baseUrl: "https://mai.example" })
yield *
  client.sessions.create({
    location: Location.Ref.make({ directory: AbsolutePath.make("/workspace") }),
  })
yield * client.sessions.prompt({ sessionID, prompt: Prompt.make({ text: "Hello" }) })
```
