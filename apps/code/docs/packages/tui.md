# `tui` — `@mdevs/mai-tui`

Interface terminal de mAI Code, en OpenTUI + SolidJS. Elle parle au serveur
local par `@mdevs/mai-client`.

|                |                                             |
| -------------- | ------------------------------------------- |
| Dossier        | `packages/tui`                              |
| Typecheck      | `bun run typecheck`                         |
| Tests          | `bun run test`                              |
| Règles locales | [`AGENTS.md`](../../packages/tui/AGENTS.md) |

## Structure

- `src/component/` : dialogues, listes, indicateurs, `dialog-experiments.tsx`.
- `src/routes/` : écrans de la TUI.
- `src/prompt/` : composeur de terminal.
- `src/context/`, `src/config/` (dont `flag.ts`), `src/plugin/` (découverte),
  `src/theme/`, `src/util/`.
- `src/mini/` : interface minimale (`mai mini`).
- `src/simulation/`, `src/devtools/`.
- `perf/transcript-resize.tsx` : repère de redimensionnement du transcript.

## Points d'entrée

`@mdevs/mai-tui`, `./config`, `./config/keybind`, `./config/v1`,
`./plugin/discovery`, `./editor`, `./mini`, `./mini/tool`,
`./model-preference`, `./util/form`, `./logo`, `./component/spinner`,
`./component/spinner-renderable`.

## Commandes

```bash
bun run test
bun run typecheck
```

La TUI se lance par la CLI : `bun run dev` depuis `apps/code`.

## Règles et pièges

- Une expérience temporaire passe par le registre `experiments` de
  `src/component/dialog-experiments.tsx`, avec la clé `config.experimental`
  correspondante. Le cadre est permanent : ne pas le supprimer quand le
  registre est vide.
- `tui` importe `@mdevs/mai-core` dans deux fichiers seulement
  (`component/dialog-worktree-name.tsx`, `config/flag.ts`) : ne pas élargir ce
  couplage, passer par le client.
- Les conditions d'import (`#attention-sounds`, `#string-width`,
  `#zed-sqlite`, `#runtime-plugin-support`) séparent Bun et Node : ne pas les
  contourner par un import direct.

## Voir aussi

- [`cli.md`](cli.md), [`simulation.md`](simulation.md)
