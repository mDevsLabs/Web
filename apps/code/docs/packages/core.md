# `core` — `@mdevs/mai-core`

Le moteur de mAI Code : sessions d'agent, outils, permissions, MCP, LSP,
instantanés Git, terminal, base SQLite et politique de configuration.

|                |                                                                                                              |
| -------------- | ------------------------------------------------------------------------------------------------------------ |
| Dossier        | `packages/core`                                                                                              |
| Typecheck      | `bun run typecheck` (inclut `tsconfig.tests.json`)                                                           |
| Tests          | `bun run test` (`script/test.ts`)                                                                            |
| Règles locales | [`AGENTS.md`](../../packages/core/AGENTS.md), [`src/tool/AGENTS.md`](../../packages/core/src/tool/AGENTS.md) |

## Structure

46 dossiers dans `src/`, plus un fichier voisin par domaine
(`session.ts`, `tool.ts`, `permission.ts`, `provider.ts`, `config.ts`,
`snapshot.ts`, `git.ts`, `pty.ts`, `filesystem.ts`, `skill.ts`,
`usage-limits.ts`…).

Les dossiers à connaître en premier :

| Dossier                                   | Rôle                                                                                        |
| ----------------------------------------- | ------------------------------------------------------------------------------------------- |
| `session/`                                | Boucle d'agent, exécution d'outils, compaction, flux de messages.                           |
| `tool/`                                   | Service d'outils, `plugin/` des outils intégrés, politique par modèle.                      |
| `plugin/`                                 | Greffons serveur, `provider/mai.ts` (fournisseur unique), `skill/mai/` (doc API embarquée). |
| `config/`                                 | Découverte, normalisation, `plugin/policy.ts` (`provider.use : deny *`, `allow mai`).       |
| `database/`                               | SQLite + Drizzle, migrations dans `database/drizzle/`.                                      |
| `permission/`                             | Demande et décision de permission, y compris `Permission.invocation`.                       |
| `mcp/`                                    | Serveurs MCP, découverte d'outils, OAuth.                                                   |
| `pty/`, `persistent-pty/`                 | Terminal et terminal persistant.                                                            |
| `machine/`                                | Lien chiffré entre machines (x25519).                                                       |
| `vcs/`, `worktree/`, `space/`, `project/` | Git, arbres de travail, espaces, projets.                                                   |

Les autres dossiers (`account`, `artifact`, `automation`, `blob-store`,
`codemode`, `credential`, `effect`, `env-secret`, `environment`, `event`,
`experimental`, `filesystem`, `flag`, `formatter`, `identity`, `image`,
`instance`, `instructions`, `integration`, `job`, `kv`, `modal`, `oauth`,
`push`, `reference`, `ripgrep`, `shell`, `skill`, `wellknown`, `workspace`)
suivent la même règle : lire le fichier voisin ou l'`index.ts` avant d'y
toucher.

## Commandes

```bash
bun run db               # drizzle-kit
bun run migration        # migrations SQLite
bun run generate:api-skill
bun run test
bun run typecheck
bun run fix-node-pty     # appelé par le postinstall de apps/code
```

## Règles et pièges

- **SQLite ≤ 3.39.4** : sur macOS, `bun:sqlite` charge la bibliothèque du
  système. Pas de `concat()`, `string_agg()`, `jsonb`, `->`, `->>` ni
  `unixepoch()`. Détail dans `packages/core/AGENTS.md`.
- Le registre d'outils est **scopé à la Location** : ne pas le rendre global.
- Une permission se prend depuis le contexte d'invocation
  (`Permission.invocation(context)`), jamais depuis une valeur recopiée.
- Une erreur typée attendue devient `ToolFailure` ; ne pas utiliser
  `catchCause` : une interruption ou un défaut doit survivre.
- La politique de fournisseur est un refus par défaut : `deny *` puis
  `allow mai`. Un fournisseur ajouté par un greffon est filtré.

## Voir aussi

- [`../PRODUIT.md`](../PRODUIT.md), [`ai.md`](ai.md), [`server.md`](server.md)
