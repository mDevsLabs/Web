# `ai` — `@mdevs/mai-ai`

Protocoles de modèle et fournisseur `mai`. Adapte les requêtes du moteur au
format OpenAI-compatible servi par la plateforme mAI.

|               |                                    |
| ------------- | ---------------------------------- |
| Dossier       | `packages/ai`                      |
| Typecheck     | `bun run typecheck` (deux projets) |
| Tests         | `bun run test`                     |
| `sideEffects` | `false`                            |

## Structure

- `src/providers/` : `mai.ts` (fournisseur souverain), `openai-compatible.ts`,
  `openai-compatible-responses.ts`, `openai-options.ts`, et
  `openai-compatible/` (décisions, embeddings, images, réponses, parole,
  transcriptions).
- `src/protocols/` : chat, embeddings, images, transcription, streaming.
- `src/route/`, `src/schema/`, `src/utils/`, `src/experimental/`.
- Fichiers de haut niveau : `provider.ts`, `model.ts`, `loop.ts`, `generation.ts`,
  `image.ts`, `speech.ts`, `transcription.ts`, `video.ts`, `embedding.ts`,
  `cost.ts`, `cache-policy.ts`, `fetch-middleware.ts`, `provider-error.ts`,
  `tool-history.ts`, `tool-runtime.ts`.
- `test/` : dont `recorded-golden.ts` et `recorded-runner.ts`, qui rejouent des
  échanges enregistrés.

## Points d'entrée

`@mdevs/mai-ai`, `./effect`, `./apis`, `./testing`, `./experimental`,
`./internal`, `./providers`, `./providers/mai`, `./providers/openai-compatible`,
`./providers/openai-compatible-responses`, et sous `./providers/openai-compatible/` :
`decisions`, `embeddings`, `images`, `responses`, `speech`, `transcriptions`.

## Commandes

```bash
bun run test
bun run typecheck
bun run setup:recording-env   # environnement des enregistrements rejoués
bun run build
```

## Règles et pièges

- `providers/` ne contient **que** `mai` et les protocoles OpenAI-compatibles :
  aucun fournisseur tiers. La politique de `core` refuserait un fournisseur
  ajouté ici.
- Le fournisseur `mai` lit sa base d'API via `@mdevs/mai-auth` et son jeton par
  `MAI_SESSION_TOKEN` : ne pas coder une URL ou un en-tête en dur.
- Le coût (`cost.ts`) et les capacités (`model.ts`) viennent du catalogue
  mAI ; ne pas inventer de prix.
- Un rejeu enregistré est la seule façon de tester un protocole sans réseau :
  mettre à jour l'enregistrement avec le script prévu, pas à la main.

## Voir aussi

- [`core.md`](core.md), [`../PRODUIT.md`](../PRODUIT.md)
