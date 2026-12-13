# `session-ui` — `@mdevs/mai-session-ui`

Composants de session partagés par l'application et les greffons : timeline,
markdown, outils, revue, sources.

|                |                                                    |
| -------------- | -------------------------------------------------- |
| Dossier        | `packages/session-ui`                              |
| Typecheck      | `bun run typecheck`                                |
| Tests          | `bun run test` (`bun test src`)                    |
| Règles locales | [`AGENTS.md`](../../packages/session-ui/AGENTS.md) |

## Structure

- `src/timeline/` et `src/timeline-next/` : projection des messages, rangées,
  espacement, défilement.
- `src/components/` : `markdown.tsx`, `markdown-stream.ts`, `session-diff.ts`,
  `session-review.tsx`, `message-part.tsx`, `basic-tool.tsx`, `file.tsx`,
  `line-comment*`, `tool-*`, `copy.ts`.
- `src/pierre/` : intégration de `@pierre/diffs` et `@pierre/highlights`.
- `src/tools/` : sortie shell, ANSI, panneau MCP.
- `src/message/`, `src/sources/`, `src/media/`, `src/context/`, `src/styles/`,
  `src/v2/`, `src/lab/`.
- `src/import-boundaries.test.ts` : garde des frontières d'import.

## Points d'entrée

Sous-chemins explicites : `./timeline`, `./timeline/projection`,
`./timeline/row`, `./timeline-next`, `./markdown`, `./message-part`,
`./session-review`, `./session-diff`, `./pierre`, `./context`, `./sources`,
`./styles`, `./v2/*`, etc. Le paquet est privé : pas de tonneau global.

## Commandes

```bash
bun run test
bun run test:components   # config absente : échoue
```

## Règles et pièges

- Tout ici s'affiche dans des rangées de timeline : appliquer la section
  « Timeline stability » de `packages/app/AGENTS.md` (`:has()`, focus avec
  `preventScroll`, pas de travail par rangée).
- Typographie : `--line-height-compact` pour le texte de 13 px.
- La localisation passe par `i18n.t` / `i18n.plural` ; jamais de chaîne
  anglaise en dur.
- Une machine à états de message suit le modèle de `action-machine.ts` : union
  discriminée, `transition` pur, sélecteurs.

## Voir aussi

- [`app.md`](app.md), [`ui.md`](ui.md)
