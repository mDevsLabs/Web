# `script` — `@mdevs/mai-script`

Assistants de build partagés : empaquetage et surlignage. Petit paquet, utilisé
par la CLI et le SDK.

|             |                                                               |
| ----------- | ------------------------------------------------------------- |
| Dossier     | `packages/script`                                             |
| Tests       | `bun run test`                                                |
| Publication | paquet de l'espace de travail (`dependencies` de `apps/code`) |

## Structure

- `src/index.ts` : entrée commune.
- `src/pack.ts` : empaquetage (`@mdevs/mai-script/pack`).
- `src/highlights.ts` : surlignage pour la sortie de terminal.
- Dépend de `semver` : la version cible d'un paquet empaqueté compte.

## Commandes

```bash
bun run test
```

## Règles et pièges

- C'est un paquet de **build** : il ne doit pas être importé par du code
  d'exécution de l'application.
- Les trois exports (`"."`, `"./pack"`, `"./highlights"`) sont la surface
  publique ; ne pas en ajouter un quatrième sans usage réel.

## Voir aussi

- [`cli.md`](cli.md), [`sdk.md`](sdk.md)
