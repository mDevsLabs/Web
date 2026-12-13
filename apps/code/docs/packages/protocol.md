# `protocol` — `@mdevs/mai-protocol`

Surface HTTP du serveur local, décrite en `Effect HttpApi`. Source de la
spécification OpenAPI et du client typé.

|             |                                |
| ----------- | ------------------------------ |
| Dossier     | `packages/protocol`            |
| Typecheck   | `bun run typecheck`            |
| Tests       | `bun run test`                 |
| Publication | `publishConfig.access: public` |

## Structure

- `src/api.ts` : assemblage de tous les groupes.
- `src/groups/` : un groupe par domaine, 43 fichiers — `agent`, `artifact`,
  `automation`, `blob`, `command`, `config`, `credential`, `debug`, `env-secret`,
  `event`, `experimental`, `flag`, `form`, `fs`, `generate`, `integration`,
  `job`, `location`, `machine`, `mcp`, `media`, `message`, `migration`, `model`,
  `permission`, `persistent-pty`, `plugin`, `project`, `provider`, `pty`,
  `push`, `reference`, `rpc`, `server`, `session`, `shell`, `skill`, `space`,
  `usage`, `vcs`, `voice`, `websearch`, `worktree`.
- `src/middleware/` : autorisation et erreurs de schéma.
- `src/simulation/` : variantes pour le harnais de simulation.
- `src/client.ts`, `src/errors.ts`.

## Commandes

```bash
bun run generate          # OpenAPI + skill API de mAI (dans core)
bun run check:generated   # échoue si la sortie est périmée
bun run build
bun run test
```

## Règles et pièges

- Le client (`packages/client`) est **généré** depuis ces groupes : une
  signature modifiée ici se propage par `bun run generate`, jamais à la main.
- `check:generated` est la garde : une spécification OpenAPI non régénérée fait
  échouer la vérification.
- Un nouveau groupe se déclare dans `api.ts`, sinon il n'existe pas pour le
  client.
- Les contrats de charge utile viennent de `@mdevs/mai-schema` : ne pas les
  redéfinir ici.

## Voir aussi

- [`schema.md`](schema.md), [`client.md`](client.md), [`server.md`](server.md)
