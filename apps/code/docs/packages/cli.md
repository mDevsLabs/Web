# `cli` — `@mdevs/mai-cli`

Binaire `mai` : commandes, TUI, serveur d'arrière-plan, appairage, mise à jour,
Agent Client Protocol.

|                |                                             |
| -------------- | ------------------------------------------- |
| Dossier        | `packages/cli`                              |
| Binaire        | `bin/mai.cjs` → `mai`                       |
| Typecheck      | `bun run typecheck`                         |
| Tests          | `bun run test`                              |
| Règles locales | [`AGENTS.md`](../../packages/cli/AGENTS.md) |

## Structure

- `src/index.ts` : entrée du binaire.
- `src/commands/commands.ts` : spécification Effect CLI ; `commands/handlers/`
  par famille (`auth/`, `mcp/`, `plugin/`, `session/`, `service/`, `machine/`…).
- `src/run/` : `ui.ts` (TUI), `run.ts` (mode non interactif), `noninteractive.ts`.
- `src/services/` : serveur d'arrière-plan, tunnel distant, mise à jour, URL de
  service, `standalone.ts`.
- `src/acp/` : serveur Agent Client Protocol.
- `src/framework/`, `src/config/`, `src/node/`, `src/ui/`, `src/util/`.
- `dev/` : hôte Vite (`./vite-host`).
- `script/` : `build.ts` (binaire natif), `build-node.ts`, `pack.ts`,
  `service-smoke.ts`, `ripgrep.ts`, `mai-pty.ts`, `verify-artifact.ts`.

## Commandes

```bash
bun run dev                    # depuis les sources
bun run build                  # binaire natif dist/cli-<arch>/bin/mai
bun run build:node
bun run pack
bun run test
bun run typecheck
```

Sous-commandes : `run`, `serve`, `api`, `acp`, `mini`, `stats`, `reload`,
`upgrade` / `update`, `uninstall`, `models`, `auth`, `session`, `service`,
`dev` (`status`, `sync`, `commands`), `mcp`, `plugin`, `machine`, `pair`, `debug`.
Installation rapide via `curl -fsSL https://mai-officiel.vercel.app/install.sh | bash`.
La liste complète et les détails sont dans [`../ARBORESCENCE.md`](../ARBORESCENCE.md) §4.

## Règles et pièges

- La CLI exige une session mAI : sans jeton, `mai login` est requis. Pas de
  repli sur un compte de service.
- `MAI_CODE_CLI_NAME` peut renommer le binaire à la compilation ; le nom par
  défaut est `mai`.
- `@opencode/pty` est une dépendance tierce conservée telle quelle (paquet
  natif amont) : c'est une exception documentée du renommage, pas un reste à
  supprimer.
- `pack:docker` exige Docker et un binaire Linux déjà construit.

## Voir aussi

- [`tui.md`](tui.md), [`server.md`](server.md), [`../PRODUIT.md`](../PRODUIT.md)
