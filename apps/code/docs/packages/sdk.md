# `sdk` — `@mdevs/mai-sdk`

SDK public de mAI Code : contrats exposés, outil de script, exécution isolée.
C'est le paquet qu'un intégrateur installe pour piloter l'outil.

|              |                                               |
| ------------ | --------------------------------------------- |
| Dossier      | `packages/sdk`                                |
| Typecheck    | `bun run typecheck` (`-b`)                    |
| Tests        | `bun run test`                                |
| Vérification | `bun run verify:package` (tâche turbo dédiée) |

## Structure

- `src/index.ts` : expose `MaiCode` et `Tool`, réexporte `ClientError` et
  `MaiCodeEvent`, puis `contracts.ts`.
- `src/mai.ts`, `src/tool.ts` : surface publique.
- `src/workerd.ts` : exécution isolée.
- `src/logging.ts` : journalisation du SDK.
- `src/effect/`, `src/environment/`, `src/internal/`.

## Commandes

```bash
bun run test
bun run typecheck
bun run build
bun run verify:package
```

## Règles et pièges

- `verify:package` est la garde de publication : elle vérifie que le paquet
  empaqueté contient ce que le SDK promet. Ne pas la retirer de `turbo.json`.
- Le SDK dépend de `core` et de `server` : il ne peut pas être chargé dans un
  navigateur. Pour le navigateur, utiliser `packages/client`.
- Les contrats viennent de `contracts.ts` et, en amont, de
  `@mdevs/mai-schema` : ne pas les redéfinir.

## Voir aussi

- [`client.md`](client.md), [`protocol.md`](protocol.md)
