# `simulation` — `@mdevs/mai-simulation`

Harnais reproductible : un manifeste décrit un scénario, un enregistrement le
rejoue, un serveur de contrôle pilote l'exécution. Sert à la TUI, à
l'application et au serveur.

|           |                       |
| --------- | --------------------- |
| Dossier   | `packages/simulation` |
| Typecheck | `bun run typecheck`   |
| Tests     | `bun run test`        |

## Structure

- `src/manifest.ts` : lecture du manifeste. L'instance est nommée par
  `MAI_CODE_DRIVE` (variable requise).
- `src/recording.ts` : enregistrement et rejeu.
- `src/control-server.ts` : serveur de contrôle du scénario.
- `src/backend/`, `src/frontend/`, `src/protocol/` : les deux côtés et leur
  protocole.
- `test/manifest.test.ts` : contrat du manifeste (dont `DRIVE_REGISTRY_DIR`).

## Commandes

```bash
bun run test
bun run typecheck
bun run build
```

## Règles et pièges

- Une simulation doit être **déterministe** : même entrée, même sortie. Une
  horloge ou un aléatoire réel casse le contrat.
- `MAI_CODE_DRIVE` est obligatoire pour nommer l'instance ; un manifeste sans
  nom échoue à la lecture.
- Le harnais ne remplace pas un test unitaire : il prouve un parcours, pas une
  règle isolée.

## Voir aussi

- [`tui.md`](tui.md), [`http-recorder.md`](http-recorder.md)
