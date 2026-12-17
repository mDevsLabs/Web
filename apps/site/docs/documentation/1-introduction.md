---
title: Premiers pas avec l'API mAI
description: Comprendre les endpoints compatibles OpenAI, les modèles disponibles et exécuter une première requête API.
category: API
order: 1
---

# Premiers pas avec l'API mAI

L'API développeur mAI expose des endpoints compatibles avec les principaux clients OpenAI (cURL, SDK TypeScript/JavaScript et Python). Consultez l'espace [Requêtes](/account/requests) et [Clés API](/account/keys) dans votre compte pour tester vos appels.

## Point d'entrée principal

- **Chat Completions** : `POST /api/v1/chat/completions` (et `GET /api/v1/models` pour lister les identifiants accessibles selon votre forfait).
- **Authentification** : en-tête `Authorization: Bearer <VOTRE_CLE_API>` (voir [Authentification de l'API](/docs?doc=2-authentification)).

## Exemple avec cURL

```bash
curl -fsSL https://mai-officiel.vercel.app/api/v1/chat/completions \
  -H "Authorization: Bearer $MAI_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "model": "mai-3-omni",
    "messages": [
      { "role": "user", "content": "Explique l’architecture des modes Agent et Plan." }
    ]
  }'
```

## Exemple avec le SDK TypeScript (`openai` / `ai`)

```ts
import OpenAI from "openai";

const client = new OpenAI({
  apiKey: process.env.MAI_API_KEY,
  baseURL: "https://mai-officiel.vercel.app/api/v1",
});

const response = await client.chat.completions.create({
  model: "mai-3-apex",
  messages: [{ role: "user", content: "Résume les limites du forfait Pro." }],
});

console.log(response.choices[0]?.message?.content);
```

## Modèles API principaux

- `mai-3-opal`, `mai-3-apex`, `mai-3-omni` *(série mAI-3 Cloud)*
- `mAI-3-OSS`, `mAI-3-Coder-OSS`, `mAI-3-Omni-OSS` *(hybride Cloud & Open Source)*
- `mai-2.5-opal`, `mai-2.5-apex`, `mai-2.5-omni`, `mai-2`, `mai-2-mini`

Pour les détails complets sur chaque modèle, consultez [Modèles d'IA mAI](/docs?doc=modeles-et-api).
