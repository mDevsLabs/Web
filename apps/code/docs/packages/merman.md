# `merman` — `@mdevs/mai-merman`

Rendu de diagrammes Mermaid dans le terminal : disposition, palette et dessin
en caractères.

|             |                         |
| ----------- | ----------------------- |
| Dossier     | `packages/merman`       |
| Typecheck   | `bun run typecheck`     |
| Tests       | `bun run test`          |
| Publication | privé (`private: true`) |

## Structure

- `src/detect.ts` : reconnaissance du type de diagramme.
- `src/core/` : socle commun (mesure, cadre, couleurs).
- `src/flowchart/`, `src/sequence/`, `src/state/`, `src/gantt/`,
  `src/timeline/`, `src/gitgraph/` : un dossier par type.
- `src/palette.ts` : couleurs du terminal ; `src/diagnostics.ts` : erreurs de
  syntaxe.
- `src/markdown.ts`, `src/plugin.ts` : intégration au bloc de code et au
  greffon.
- `src/test/`, `src/layout-audit.test.ts`, `src/palette.test.ts`.

## Points d'entrée

`@mdevs/mai-merman/markdown`, `/palette`, `/plugin`.

## Commandes

```bash
bun run test
bun run audit:layouts     # vérifie les dispositions types
bun run typecheck
```

## Règles et pièges

- Un diagramme non reconnu ne casse pas le bloc : il s'affiche en texte.
- La palette suit le thème du terminal ; ne pas coder une couleur en dur.
- `audit:layouts` est la garde des dispositions : une modification de rendu
  doit la faire passer, pas être exclue.
- Le paquet dépend de `@opentui/core` : il sert la TUI, pas le navigateur.

## Voir aussi

- [`latex.md`](latex.md), [`tui.md`](tui.md)
