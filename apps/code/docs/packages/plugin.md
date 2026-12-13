# `plugin` — `@mdevs/mai-plugin`

SDK de greffons : serveur (Effect et Promise), TUI, et fenêtre (GUI). Il porte
aussi le protocole d'hôte des greffons d'interface.

|                |                                                |
| -------------- | ---------------------------------------------- |
| Dossier        | `packages/plugin`                              |
| Typecheck      | `bun run typecheck`                            |
| Tests          | `bun run test`                                 |
| Règles locales | [`AGENTS.md`](../../packages/plugin/AGENTS.md) |

## Structure

- `src/effect/` : SDK serveur en Effect ; `src/promise/` : même surface en
  Promise.
- `src/tui/` : greffons de la TUI.
- `src/gui/` : SDK de fenêtre, contrats `file`, `review`, `browser`, `updater`,
  et modules internes `host.ts`, `builtin.ts`, `updater.ts`.
- `src/runtime-modules.ts` : la liste des modules chargés selon l'hôte.
- `src/storage.ts`, `src/worktree.ts`, `src/app.ts`, `src/message.ts`,
  `src/permission.ts`, `src/rpc.ts`.

## Points d'entrée

`@mdevs/mai-plugin`, `/effect`, `/host`, `/runtime`, `/tui`, `/gui`,
`/gui/main`, `/gui/host`, `/gui/builtin`, `/gui/file`, `/gui/review`,
`/gui/browser`, `/gui/updater`, `/gui/vite`. Le joker `./gui/*` est `null` :
seuls les sous-chemins listés existent.

## Commandes

```bash
bun run test
bun run typecheck
bun run generate   # noms d'icônes du SDK depuis le catalogue de l'application
bun run build
```

## Règles et pièges

- En version Effect, chaque domaine **étend** l'interface du client API
  (`@mdevs/mai-client/effect/api`). Ne pas redéfinir une fonction qui existe déjà.
- `src/gui/` ne se charge jamais dans le serveur ni dans la TUI :
  `runtime-modules.ts` l'exclut, pour que le bundle CLI ne grossisse pas.
- `gui/host`, `gui/builtin` et `gui/updater` sont réservés à l'espace de
  travail : `tsconfig.build.json` les laisse hors de `dist`.
- Un nouveau champ de déclaration s'ajoute une seule fois, dans
  `Plugin.Declarations` : l'hôte, les greffons intégrés et les bundles lisent
  la même définition.

## Voir aussi

- [`gui-plugins.md`](gui-plugins.md), [`plugin-browser.md`](plugin-browser.md)
