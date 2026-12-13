# `client` — `@mdevs/mai-client`

Client du serveur local, en trois transports : Promise, Effect et Solid. Le
contrat vient du protocole et le code généré couvre chaque route.

|             |                                |
| ----------- | ------------------------------ |
| Dossier     | `packages/client`              |
| Typecheck   | `bun run typecheck`            |
| Tests       | `bun run test`                 |
| Publication | `publishConfig.access: public` |

## Structure

- `src/promise/` et `src/effect/` : mêmes routes, deux styles d'appel ;
  `src/promise/api.ts`, `src/effect/api.ts` pour la surface générée.
- `src/solid/` : pont réactif pour l'interface.
- `src/contract.ts` : contrat partagé entre les transports.
- `src/service.ts`, `src/service-probe.ts`, `src/service-version.ts`,
  `src/service-contender.ts`, `src/service-timing.ts` : découverte et
  versionnage du serveur.
- `src/mcp.ts`, `src/pty-handoff.ts`, `src/rpc-runtime.ts`,
  `src/shared-events.ts`.

## Commandes

```bash
bun run generate          # régénère src/promise/generated, src/effect/generated, src/effect/api
bun run check:generated   # échoue si la sortie ne correspond plus au protocole
bun run test
```

## Règles et pièges

- Les dossiers `generated/` et `src/effect/api` sont **générés** : corriger
  `packages/protocol`, puis régénérer.
- `effect` et `solid-js` sont des pairs optionnels : ne pas les importer depuis
  un transport qui ne les déclare pas.
- Un appel de service vérifie la version du serveur : un serveur plus ancien
  est signalé, pas utilisé en silence.

## Voir aussi

- [`protocol.md`](protocol.md), [`server.md`](server.md), [`sdk.md`](sdk.md)
