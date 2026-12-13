# `patchmark` — `@mdevs/mai-patchmark`

Rendu du markdown **en flux** : les blocs arrivent par morceaux, et le paquet
répare ce qui est incomplet avant de l'afficher.

|           |                      |
| --------- | -------------------- |
| Dossier   | `packages/patchmark` |
| Typecheck | `bun run typecheck`  |
| Tests     | `bun run test`       |
| Fuzz      | `bun run fuzz`       |

## Structure

- `src/stream.ts` : entrée du flux et découpage en événements.
- `src/blocks.ts`, `src/inline.ts` : structure des blocs et du texte en ligne.
- `src/heal.ts` : réparation d'un fragment incomplet (balise, liste, code).
- `src/html.ts`, `src/entities.ts` : HTML et entités.
- `src/types.ts`, `src/index.ts` : types et entrée du paquet.

## Commandes

```bash
bun run test
bun run fuzz     # scripts/fuzz-differential.ts
bun run typecheck
```

## Règles et pièges

- Le rendu doit être **monotone** : ajouter du texte ne réécrit pas ce qui est
  déjà affiché.
- `heal.ts` est le cœur du contrat : un fragment ouvert à la fin d'un flux ne
  doit pas produire de HTML invalide ni faire disparaître le texte déjà rendu.
- `fuzz` compare deux implémentations sur des entrées aléatoires : un écart est
  un défaut, pas un bruit.
- Ce paquet ne dépend pas de l'interface : il sert `session-ui`, pas le
  contraire.

## Voir aussi

- [`session-ui.md`](session-ui.md)
