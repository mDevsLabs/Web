# `app` — `@mdevs/mai-app`

Interface Web et de bureau de mAI Code (SolidJS + Vite) : sessions, composeur,
revue de code, réglages, projets.

|                |                                                                                                  |
| -------------- | ------------------------------------------------------------------------------------------------ |
| Dossier        | `packages/app`                                                                                   |
| Typecheck      | `bun run typecheck`, `bun run typecheck:e2e`                                                     |
| Tests          | `bun run test:unit`, `bun run test:browser`, `bun run test:e2e`                                  |
| Règles locales | [`AGENTS.md`](../../packages/app/AGENTS.md), [`e2e/AGENTS.md`](../../packages/app/e2e/AGENTS.md) |

## Structure

- `src/runtime/` : serveur, i18n (`i18n/language.tsx`), persistance
  (`persistence/README.md`), hôte des greffons (`runtime/plugin/`).
- `src/session/` : timeline, composeur, revue, commandes de session.
- `src/composer/`, `src/home/`, `src/new-session/`, `src/workspaces/`,
  `src/servers/`, `src/automations/`, `src/usage/`, `src/voice/`,
  `src/secrets/`, `src/providers/`, `src/settings/`, `src/shell/`,
  `src/lab/`, `src/tips/`.
- `src/assets/` : vide ; les polices viennent du design system `@mdevs/ui`.
- `e2e/` : `regression/` (une suite gardienne par aire), `utils/` (harnais et
  serveur simulé), `stability/`, `QUARANTINE.md`.
- `perf/` : 13 benchmarks strobe, voir `perf/README.md`.

## Points d'entrée

`@mdevs/mai-app`, `./desktop`, `./desktop-menu`, `./loopback`,
`./i18n/desktop-native`, `./vite`, `./index.css`.

## Commandes

```bash
bun run dev                  # Vite, port par défaut
bun run dev -- --port 4444
bun run build
bun run test:unit
bun run test:e2e
bun run test:e2e:built       # build de production servi par e2e/utils/serve.ts
bun run test:stability       # hors CI
```

Interface locale : serveur `bun dev serve --port 4096` depuis `apps/code`, puis
`bun dev -- --port 4444` ici, et ouvrir `http://localhost:4444`.

## Règles et pièges

- `AGENTS.md` est la source des règles transversales (machines à états,
  Suspense, typographie, polices, chargement, défilement, stabilité de la
  timeline, i18n, tests). Ne pas les recopier.
- `LOCALES = ["fr"]` : l’interface est entièrement en français et le sélecteur de langue est masqué tant qu’une seule locale est déclarée.
- Les tests d'interface vivent dans `e2e/regression`, pas dans une suite
  séparée. `test:components` est déclaré mais son fichier
  `playwright.components.config.ts` est absent : la commande échoue.
- `bun run dev:web` (racine) passe par le proxy de
  `app.mai-officiel.vercel.app` : les changements locaux ne s'y voient pas.

## Voir aussi

- [`session-ui.md`](session-ui.md), [`ui.md`](ui.md), [`gui-plugins.md`](gui-plugins.md)
