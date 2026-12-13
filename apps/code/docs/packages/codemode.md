# `codemode` — `@mdevs/mai-codemode`

Exécution de code confinée au-dessus d'outils décrits par schéma. L'agent écrit
un programme, Code Mode l'exécute, et chaque appel d'outil passe par l'hôte.

|                |                                                  |
| -------------- | ------------------------------------------------ |
| Dossier        | `packages/codemode`                              |
| Typecheck      | `bun run typecheck`                              |
| Tests          | `bun run test`                                   |
| Règles locales | [`AGENTS.md`](../../packages/codemode/AGENTS.md) |

## Structure

- `src/index.ts` : point d'entrée du paquet.
- `src/codemode/` : outils, schémas, catalogue, `search` et `scanTools`,
  OpenAPI, hooks, limite d'appels (`maxToolCalls`).
- Le langage (compilateur, VM, exécution, bibliothèque standard, instantanés)
  vit dans le paquet **`psychoscript`** (`0.16.0`), pas ici.

## Commandes

```bash
bun run test
bun run typecheck
bun run build
```

## Règles et pièges

- Une modification de langage se fait **dans `psychoscript`** : la publier, puis
  monter la version ici. `test/language-boundary.test.ts` vérifie que ce paquet
  n'importe que le point d'entrée du paquet.
- Une API d'hôte destinée à un script long doit survivre à
  `program.suspend()` / `Runtime.resume()` : garder des curseurs ou des
  identifiants en état JSON, jamais un itérateur asynchrone ouvert.
- Un flux non durable ne s'ajoute que si l'appelant accepte la coupure
  explicite (exemple : `StreamingResponse.body`).

## Voir aussi

- [`core.md`](core.md), [`ai.md`](ai.md)
