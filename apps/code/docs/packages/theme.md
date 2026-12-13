# `theme` — `@mdevs/mai-theme`

Thèmes du terminal pour la TUI.

|             |                                                                           |
| ----------- | ------------------------------------------------------------------------- |
| Dossier     | `packages/theme`                                                          |
| Typecheck   | `bun run typecheck`                                                       |
| Tests       | `bun run test`                                                            |
| Publication | paquet de l'espace de travail (`peerDependencies` de `@mdevs/mai-plugin`) |

## Structure

- `src/tui/` : définitions des thèmes du terminal.
- Dépend de `@opentui/core` et d'`effect`.

## Commandes

```bash
bun run test
bun run typecheck
bun run build
```

## Règles et pièges

- Un thème est une donnée, pas du code de rendu : il ne dessine rien lui-même.
- `@mdevs/mai-plugin` le déclare en pair **optionnel** : la TUI doit fonctionner
  sans thème personnalisé.
- La palette de `merman` et les couleurs de la TUI lisent les mêmes rôles : ne
  pas coder une couleur en dur dans un composant.

## Voir aussi

- [`tui.md`](tui.md), [`merman.md`](merman.md)
