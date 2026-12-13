# `latex` — `@mdevs/mai-latex`

Rendu LaTeX pour la TUI et le markdown : analyse, disposition, dessin en
caractères.

|             |                         |
| ----------- | ----------------------- |
| Dossier     | `packages/latex`        |
| Typecheck   | `bun run typecheck`     |
| Tests       | `bun run test`          |
| Publication | privé (`private: true`) |

## Structure

- `src/parser.ts`, `src/types.ts` : analyse de l'expression.
- `src/layout.ts`, `src/symbols.ts`, `src/limits.ts` : disposition et bornes.
- `src/render.ts`, `src/inline.ts` : dessin terminal et en ligne.
- `src/markdown.ts`, `src/plugin.ts` : intégration au markdown et au greffon.
- Tests côte à côte : `parser.test.ts`, `layout.test.ts`, `render.test.ts`,
  `inline.test.ts`, `markdown.test.ts`, `parser-render.test.ts`, plus
  `root.test.ts`, qui vérifie le point d'entrée de `render.ts`.

## Points d'entrée

`@mdevs/mai-latex/markdown`, `@mdevs/mai-latex/plugin`.

## Commandes

```bash
bun run test
bun run typecheck
```

## Règles et pièges

- Le rendu est en **caractères**, pas en image : la largeur se calcule avec
  `string-width` et les limites de `limits.ts` évitent un dessin qui déborde.
- Une expression non prise en charge doit s'afficher telle quelle, sans casser
  le bloc markdown.
- Les dépendances sont `@mdevs/mai-plugin` et `@opentui/core` : ce paquet
  appartient à la TUI, pas à l'interface Web.

## Voir aussi

- [`merman.md`](merman.md), [`tui.md`](tui.md)
