# `http-recorder` — `@mdevs/mai-http-recorder`

Enregistre et rejoue le trafic HTTP et WebSocket en cassettes déterministes,
pour les tests de `ai` et des protocoles sans réseau.

|             |                                    |
| ----------- | ---------------------------------- |
| Dossier     | `packages/http-recorder`           |
| Typecheck   | `bun run typecheck` (code + tests) |
| Tests       | `bun run test`                     |
| Node        | `>= 22`                            |
| Publication | `publishConfig.access: public`     |

## Structure

- `src/index.ts`, `src/api.ts`, `src/options.ts` : surface et options.
- `src/cassette/` : format et lecture des cassettes.
- `src/http/` et `src/websocket/` : capture des deux transports.
- `src/replay/` : rejeu déterministe.
- `src/redaction/` : retrait des valeurs sensibles avant écriture.

## Commandes

```bash
bun run test
bun run typecheck
bun run build
bun run verify:package
```

## Règles et pièges

- Une cassette ne contient **jamais** un jeton : la rédaction s'applique avant
  l'écriture, pas après.
- Un enregistrement rejoué doit être stable (même ordre, mêmes en-têtes) :
  c'est la condition pour qu'un test de protocole ait un sens.
- `effect` est un pair obligatoire : le paquet ne l'embarque pas.

## Voir aussi

- [`ai.md`](ai.md), [`simulation.md`](simulation.md)
