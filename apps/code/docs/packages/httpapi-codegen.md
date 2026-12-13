# `httpapi-codegen` — `@mdevs/mai-httpapi-codegen`

Génère du code TypeScript depuis une `Effect HttpApi`. Utilisé par
`packages/client` pour produire ses transports.

|             |                            |
| ----------- | -------------------------- |
| Dossier     | `packages/httpapi-codegen` |
| Typecheck   | `bun run typecheck`        |
| Tests       | `bun run test`             |
| Publication | privé (`private: true`)    |

## Structure

- `src/index.ts` : seul module, l'API de génération.
- Dépend de `effect` (le modèle `HttpApi`) et de `prettier` (mise en forme de
  la sortie).

## Commandes

```bash
bun run test
bun run typecheck
```

## Règles et pièges

- La sortie est du code : elle ne s'édite pas à la main, elle se régénère.
- Une modification de forme impacte `packages/client` ; lancer
  `bun run check:generated` dans `packages/client` après le changement.
- Le paquet n'est pas publié : il ne fait pas partie du SDK.

## Voir aussi

- [`client.md`](client.md), [`protocol.md`](protocol.md)
