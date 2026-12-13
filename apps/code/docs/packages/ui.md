# `ui` — `@mdevs/mai-ui`

Design system de mAI Code : composants, jetons, styles, mouvement, icônes et
dictionnaire anglais. Utilisé par l'application, `session-ui` et les greffons.

|                |                                            |
| -------------- | ------------------------------------------ |
| Dossier        | `packages/ui`                              |
| Typecheck      | `bun run typecheck`                        |
| Tests          | `bun run test` (`bun test src`)            |
| Règles locales | [`AGENTS.md`](../../packages/ui/AGENTS.md) |
| Publication    | `publishConfig.access: public`             |

## Structure

- `src/actions/`, `src/forms/`, `src/navigation/`, `src/overlays/`,
  `src/data-display/`, `src/layout/`, `src/feedback/`, `src/typography/`,
  `src/components/`.
- `src/styles/` : `index.css`, `theme.css`, `tokens/`, `tailwind/`,
  `utilities.css`, `scrollbar.css`, `base.css`.
- `src/theme/` : thèmes et contexte ; `src/motion/` : ressorts et réglages.
- `src/icons/` : `catalog.ts`, `registry.ts`, catalogue des icônes de l'app.
- `src/i18n/` : dictionnaire anglais de référence (`en.ts`).
- `src/assets/` : `fonts/` (`Inter.ttf`, `JetBrainsMonoNerdFontMono-Regular.woff2`),
  `audio/`, `icons/`, `favicon/`, `images/`. **Aucun `@font-face` dans ce
  paquet** : les faces sont déclarées par `@mdevs/ui`, à la racine mAI.
- `src/lab/`, `src/hooks/`, `src/context/`.

## Points d'entrée

Un sous-chemin par composant (`./button`, `./dialog`, `./menu`, `./tabs`,
`./toast`, `./tooltip`, `./typeahead`, `./text-shimmer`, `./loader`, …), plus
`./styles`, `./styles/tokens`, `./styles/tailwind`, `./theme`, `./icons/catalog`,
`./fonts/*`, `./audio/*`, `./hooks`, `./context`, `./i18n/*`.

## Commandes

```bash
bun run test
bun run dev                    # atelier Vite (lab)
bun run generate:tailwind
bun run generate:icon-usage
bun run generate:spinner
bun run generate:v2-oc2
bun run build
```

## Règles et pièges

- Un composant qui change de style doit rester compatible avec ses appelants :
  ne pas restyler un indicateur partagé pour un seul écran.
- Les icônes propres à un greffon vivent dans le greffon, pas dans le
  catalogue de l'application.
- `@mdevs/icons` et `@mdevs/ui` (racine mAI) sont référencés en `file:` : ce
  paquet n'en est pas une copie.
- Les fichiers `*.lab.tsx` sont des ateliers, exclus de la publication.

## Voir aussi

- [`app.md`](app.md), [`session-ui.md`](session-ui.md), [`gui-plugins.md`](gui-plugins.md)
