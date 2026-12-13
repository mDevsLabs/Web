# `server` — `@mdevs/mai-server`

Serveur HTTP local de mAI Code (`mai serve`) : exposition du protocole, flux
d'événements, authentification de service, routes mAI.

|             |                                                  |
| ----------- | ------------------------------------------------ |
| Dossier     | `packages/server`                                |
| Typecheck   | `bun run typecheck`                              |
| Tests       | `bun run test` (délègue à `core/script/test.ts`) |
| Publication | `publishConfig.access: public`                   |

## Structure

- `src/api.ts` : montage de l'API.
- `src/handlers/` : un fichier par domaine, 45 fichiers — `agent`, `artifact`,
  `automation`, `blob`, `command`, `config`, `credential`, `debug`, `env-secret`,
  `event`, `flag`, `form`, `fs`, `generate`, `integration`, `job`, `location`,
  `machine`, `mcp`, `media`, `message`, `migration`, `model`, `permission`,
  `persistent-pty`, `persistent-pty-handoff`, `plugin`, `project`, `provider`,
  `pty`, `pty-socket`, `push`, `reference`, `rpc`, `server`, `session`,
  `session-error`, `shell`, `skill`, `space`, `usage`, `vcs`, `voice`,
  `websearch`, `worktree`.
- `src/middleware/` : autorisation, traçage.
- `src/event-feed.ts` : flux SSE.
- `src/mai-auth-routes.ts` : routes d'authentification mAI côté serveur local.
- `src/pairing.ts`, `src/remote-access.ts` : appairage d'un navigateur ou d'une
  application, accès distant.
- `src/workerd.ts`, `src/workerd-machine-link.ts` : exécution isolée (workerd).

## Commandes

```bash
bun run test
bun run typecheck
bun run probe:workerd            # sonde du mode isolé
bun run probe:workerd-machine-link
```

## Règles et pièges

- Un handler reste mince : il valide, appelle un service de `core` ou de
  `ai`, et rend une réponse typée.
- Les routes `/mai/*` d'authentification ne doivent jamais journaliser un
  jeton.
- L'accès distant (`remote-access`) expose le serveur : il exige une
  confirmation explicite côté CLI (`mai pair --remote --yes`).
- Le serveur ne fait pas de DDL et n'écrit pas de compteur de quota : il
  relaie l'état du compte mAI.

## Voir aussi

- [`protocol.md`](protocol.md), [`core.md`](core.md), [`cli.md`](cli.md)
