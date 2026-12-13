# `util` — `@mdevs/mai-util`

Utilitaires partagés par tout le dépôt : identifiants, chemins, processus,
verrous, reprises, texte, observation.

|           |                                                      |
| --------- | ---------------------------------------------------- |
| Dossier   | `packages/util`                                      |
| Typecheck | `bun run typecheck`, `bun run typecheck:dist`        |
| Tests     | `bun run test` (fichiers `*.test.ts` à côté du code) |

## Structure

- Identité et temps : `uuid.ts`, `duration.ts`, `hash.ts`.
- Système : `path.ts`, `fs-util.ts`, `glob.ts`, `flock.ts`, `effect-flock.ts`,
  `process.ts`, `process-signal.ts`, `cross-spawn-spawner.ts`,
  `no-timeout-fetch.ts`, `teardown.ts`, `open.ts`, `npm.ts`, `npm-config.ts`,
  `global-roots.ts`, `global.ts`.
- Texte et encodage : `text-boundary.ts`, `base64.ts`, `binary.ts`, `bom.ts`,
  `encode.ts`, `patch.ts`, `session-mention.ts`, `session-title-fallback.ts`,
  `session-turn.ts`, `execute-output.ts`.
- Observation : `observability.ts`, `heap-snapshot.ts`, `record.ts`,
  `retry.ts`, `abort.ts`, `qr.ts`, `runtime-import.ts`.
- Dossiers : `effect/`, `observability/`, `runtime/`.

## Commandes

```bash
bun run test
bun run typecheck
bun run typecheck:dist   # construit puis vérifie les types publiés
```

## Règles et pièges

- `uuid()` remplace `crypto.randomUUID()` : l'interface est servie en HTTP sur
  un LAN, où `randomUUID` n'existe pas (`[SecureContext]` seulement).
- `text-boundary.ts` découpe sans casser un caractère : ne pas découper une
  chaîne à l'index brut pour un flux.
- `flock` protège un état partagé entre processus : relâcher dans un
  `finally`, jamais à la fin d'un chemin heureux seulement.
- `no-timeout-fetch` existe pour les appels qui doivent survivre à une longue
  attente : ne pas l'utiliser par défaut.

## Voir aussi

- [`../ARBORESCENCE.md`](../ARBORESCENCE.md)
