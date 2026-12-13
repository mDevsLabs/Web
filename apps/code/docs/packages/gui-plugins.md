# `gui-plugins` — `@mdevs/mai-gui-plugins`

Greffons d'interface **intégrés** à l'application : navigateur, terminal,
fichiers, revue, SSH, WSL, mise à jour. Un dossier par greffon.

|                |                                                                                                          |
| -------------- | -------------------------------------------------------------------------------------------------------- |
| Dossier        | `packages/gui-plugins`                                                                                   |
| Typecheck      | `bun run typecheck`                                                                                      |
| Tests          | `bun run test`                                                                                           |
| Règles locales | [`AGENTS.md`](../../packages/gui-plugins/AGENTS.md), [`README.md`](../../packages/gui-plugins/README.md) |

## Structure

- `src/renderer.ts` et `src/main.ts` : les **seuls** fichiers qui listent les
  greffons, par `compose` de `@mdevs/mai-plugin/gui/host`.
- `src/schemes.ts` : schémas d'URL à déclarer avant que Electron soit prêt.
- Un dossier par greffon : `browser`, `terminal`, `file`, `review`, `sources`,
  `ssh`, `wsl`, `pairing`, `updater`, `mcp-app`, `microsoft-office`, `goal`,
  `btw`, `debug`, `details`, `context`.
- Structure d'un greffon : `index.ts` (`Plugin.define`), `contract.ts`,
  `renderer.tsx`, `main.ts` optionnel, `i18n/<locale>.ts`, `icons/`.

## Commandes

```bash
bun run test
bun run typecheck
```

## Règles et pièges

- Pas d'import de `@mdevs/mai-app`, `@mdevs/mai-desktop` ni d'alias `@/` : le
  greffon ne connaît que le SDK. Le CSS s'injecte avec `?inline` et
  `ctx.add(Style, css)`.
- Pas d'état au niveau du module : l'état vit dans `setup` ou dans un store
  déclaré.
- `ctx.use(token)` peut être `pending` ou `inactive` : chaque action utilisateur
  doit répondre, jamais retomber sur un `return` silencieux.
- Les clés stockées vivent dans l'espace `plugin.<id>` ; une migration passe par
  `from` et ne supprime jamais une donnée utilisateur.
- `bun run lint` est cité par `AGENTS.md` mais **n'existe pas** dans ce fork :
  le lint Biome est désactivé pour `apps`. Vérifier avec `bun run typecheck`.

## Voir aussi

- [`plugin.md`](plugin.md), [`plugin-browser.md`](plugin-browser.md)
