# `desktop` — `@mdevs/mai-desktop`

Application de bureau Electron : fenêtres, menus natifs, greffons, stockage
SQLite local, mise à jour.

|                |                                                 |
| -------------- | ----------------------------------------------- |
| Dossier        | `packages/desktop`                              |
| Entrée         | `out/main/index.js`                             |
| Typecheck      | `bun run typecheck`                             |
| Tests          | `bun run test`                                  |
| Règles locales | [`AGENTS.md`](../../packages/desktop/AGENTS.md) |

## Structure

- `src/main/` : cycle de vie (`lifecycle/machine.ts`), fenêtres, IPC
  (`ipc-handlers/`, `ipc.ts`), greffons (`plugin/`), stockage SQLite,
  mise à jour, chemins natifs.
- `src/preload/` : pont `window.electron`.
- `src/renderer/` : montage de l'application et API MessagePort
  (`renderer/api.ts`).
- `src/shared/` : contrats communs aux trois processus.
- `script/` : `build.ts`, `pack.ts`, `dev.ts`, `dev-electron.ts`,
  `migration.ts`, `picker.ts`, `verify-bundles.ts`.
- `perf/startup.bench.ts` : mesure du lancement avec strobe.

## Commandes

```bash
bun run dev                       # application de développement
bun run build                     # resources/ + out/
bun run pack                      # paquet non signé dans dist/desktop/
bun run test
bun run typecheck
```

Variables de build : `MAI_CODE_CHANNEL` (`dev`, `beta`, `latest`/`prod`),
`MAI_CODE_VERSION`, `MAI_CODE_TARGET`.

## Règles et pièges

- Le renderer ne parle au processus principal que par `window.electron` et le
  client RPC MessagePort : pas d'import croisé.
- L'IPC se teste avec le format de message réel, pas avec un client simulé.
- La persistance passe par SQLite : éviter les opérations de fichiers, coûteuses
  et fragiles sur Windows.
- Le binaire CLI embarqué est placé hors de `app.asar` ; l'empaquetage échoue
  s'il manque.
- `bun run dev` et l'empaquetage sont deux modes distincts : le premier prend le
  CLI local, le second exige le binaire de la cible.
- Les libellés des menus natifs passent par le paquet de traduction
  (`nativeT(...)`), jamais par une chaîne anglaise en dur.

## Voir aussi

- [`app.md`](app.md), [`cli.md`](cli.md), [`gui-plugins.md`](gui-plugins.md)
