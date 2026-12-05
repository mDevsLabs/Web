# Intégration de mAI API (Instabox / Ollama)

Ce document décrit l'intégration côté serveur de l'API compatible OpenAI hébergée sur **Instabox** (`https://mai.tunnel.to/v1`) dans **mAI Web**, ainsi que le mécanisme de synchronisation dynamique et les différences de format OpenAI observées ou anticipées.

---

## 1. Architecture et sécurité

- **Clé secrète côté serveur uniquement** : `MAI_API_KEY` est lue exclusivement dans des modules `"server-only"` (`lib/ai/instabox-client.ts`, `lib/ai/instabox-models.ts`) et dans le script CLI/cron (`scripts/updateModels.ts`, `updateModels.ts`). Elle n'est jamais exposée aux composants clients ni transmise au navigateur.
- **SDK officiel OpenAI** : `createInstaboxOpenAIClient()` instancie `new OpenAI({ baseURL: getInstaboxBaseUrl(), apiKey: getInstaboxApiKey(), ... })` avec `baseURL` par défaut à `https://mai.tunnel.to/v1` (surchargeable via `MAI_API_BASE_URL`) et un délai d'attente de `120_000 ms` (`INSTABOX_DEFAULT_TIMEOUT_MS`, relevé de `60_000 ms` après mesure en direct à `73,6 s` sur `mAI-1.5-Light` en streaming).
- **Adaptateur AI SDK v3** : `createInstaboxLanguageModel()` implémente un `LanguageModel` AI SDK v3 (`doGenerate` et `doStream`) au-dessus de `client.chat.completions.create(...)`, appelé automatiquement par `getLanguageModel()` dans `lib/ai/providers.ts`.
- **Découverte dynamique (`GET /v1/models`)** :
  - À l'exécution, `lib/ai/instabox-models.ts` appelle `client.models.list()` avec un cache mémoire TTL de **2 minutes** (`INSTABOX_CATALOG_TTL_MS = 120_000`) et un timeout de **5 secondes** (`INSTABOX_FETCH_TIMEOUT_MS = 5_000`).
  - Tout nouveau modèle installé sur Instabox apparaît automatiquement dans `fetchModelsForUser()` et `fetchUserModels()` sans modification manuelle du code, et son identifiant exact est enregistré pour le routage.
  - Lors de la synchronisation planifiée (`scripts/updateModels.ts` / `updateModels.ts`), `fetchInstaboxSyncModels()` récupère également `/v1/models` et synchronise les entrées en base PostgreSQL Neon avec `fournisseur = 'mai-api'`.
- **Migration SQL** : `lib/db/migrations/0094_mai_instabox_models.sql` étend la contrainte `openrouter_models_fournisseur_check` à `'mai-api'`, adapte la fonction PL/pgSQL `public.sync_openrouter_models` aux identifiants sans préfixe `/` et pré-enregistre les métadonnées des 8 modèles initiaux.

---

## 2. Catalogue et règles d'accès par forfait

| Modèles | Accès | Badge sélecteur |
|---|---|---|
| `mAI-1-Light`, `mAI-1.2-Light`, `mAI-1.5-Light` (et tout futur modèle `*-Light` / `:free`) | Tous les utilisateurs (**Free**, Plus, Pro, Max) | **`Gratuit`** (sans badge `Recommandé`) |
| `mAI-1`, `mAI-1.2-Apex`, `mAI-1.2-Opal`, `mAI-1.5-Apex`, `mAI-1.5-Opal` (et tout nouveau modèle dynamique non-Light) | **Plus, Pro, Max** uniquement | Aucun badge `Gratuit` ni `Recommandé` |

Une surcharge administrateur `overrides.isFree` en base Neon reste prioritaire si un nouveau modèle dynamique doit être rendu gratuit ou restreint ultérieurement.

---

## 3. Vérification en direct et incompatibilités OpenAI

### 3.1 Vérification en direct sur `https://mai.tunnel.to/v1`

Testé en direct le `2026-11-29` avec la clé `MAI_API_KEY` de `.env` (préfixe `mai_sk...`, 55 caractères), directement via le SDK `OpenAI` et via l'adaptateur `createInstaboxLanguageModel` (`doGenerate` et `doStream`) :

- **`GET /v1/models`** : HTTP `200`, retourne 8 modèles (`mAI-1`, `mAI-1-Light`, `mAI-1.2-Apex`, `mAI-1.2-Opal`, `mAI-1.2-Light`, `mAI-1.5-Apex`, `mAI-1.5-Opal`, `mAI-1.5-Light`).
- **`mAI-1-Light`** :
  - Non-streaming : HTTP `200`, réponse valide (`"Bonjour !"` / `"Bonjour ! Comment puis-je vous aider aujourd'hui ?"`), `usage` retourné (`prompt_tokens`, `completion_tokens`, `total_tokens`).
  - Streaming (`doStream` et SDK brut) : HTTP `200`, `"OK."` sur 3 chunks SSE.
- **`mAI-1.2-Light`** :
  - Non-streaming : HTTP `200`, réponse valide (`"Bonjour ! Je suis là pour t’aider. 😊"`), `response_format: { type: "json_object" }` valide (`"{\"ok\":true}"`).
  - Streaming (`doStream` et SDK brut) : HTTP `200`, `"OK."` / `"**OK.**"`.
- **`mAI-1.5-Light`** :
  - Non-streaming (`maxOutputTokens: 2048`) : HTTP `200` en `18,1 s` (`"OK"`), avec `outputTokens: 269` consommés en interne avant le mot visible ; retourne `content: ""` lorsque `max_tokens` est trop bas (`64` ou `512`), et a retourné `502 tunnel disconnected` sans `max_tokens` ou `Request timed out` sous un timeout de `45 s`.
  - Streaming (`maxOutputTokens: 2048`) : HTTP `200` (`"Salut !"` en 4 chunks / `"Salut mAI !"` en `73,6 s`).

> **Point de vigilance Next.js (`.env.local` vs `.env`)** : `.env.local` contenait lors du test une ancienne clé (`mp-23c...`, 51 caractères) qui renvoie HTTP `401 {"detail":"Invalid or missing API key."}` et **écrase `.env`** sous Next.js si elle n'est pas mise à jour ou retirée.

### 3.2 Incompatibilités et écarts au format OpenAI observés en direct

1. **Catalogue `/v1/models` minimal et public** :
   - Ne fournit que `id`, `object: "model"`, `created: 0` et `owned_by: "mDevsLabs"` (aucun `architecture`, `context_length`, `max_output_tokens`, `pricing`, `supported_parameters` ni `reasoning`).
   - Les identifiants utilisent une casse mixte sans préfixe `/` (`mAI-1.5-Light`) ; l'adaptateur et PostgreSQL (`0094_mai_instabox_models.sql`, `openrouter-models.ts`, `updateModels.ts`) conservent la casse exacte et acceptent les IDs sans `/`.
   - `GET /v1/models` répond HTTP `200` sans clé valide, contrairement à `/v1/chat/completions` (`401`).
2. **Raisonnement interne masqué sur `mAI-1.5-Light` (réponses vides sous `max_tokens <= 512`)** :
   - Sur `mAI-1.5-Light`, la passerelle `uvicorn`/Ollama consomme des tokens en réflexion interne sans les sérialiser dans `reasoning`, `reasoning_content` ni `<think>...</think>`.
   - Avec `max_tokens: 64` ou `512`, la réponse renvoie HTTP `200` avec `completion_tokens: 64` / `512` et `message.content: ""` (en stream : 1 chunk `{ delta: {}, finish_reason: "stop" }`). Avec `max_tokens: 2048` sur `"OK"`, `outputTokens: 269` aboutit bien à `"OK"`.
   - Ajouter `/no_think` dans le message utilisateur ne contourne pas ce comportement à `512` tokens.
3. **Latence élevée et timeout proxy tunnel (`502 tunnel disconnected`)** :
   - `mAI-1.5-Light` appelé sans `max_tokens` a produit un `502 tunnel disconnected` (Caddy), et un appel streaming simple a pris `73,6 s`. `INSTABOX_DEFAULT_TIMEOUT_MS` a donc été porté à `120_000 ms` dans `lib/ai/instabox-client.ts`.
4. **`finish_reason: "stop"` systématique même en cas de troncature `max_tokens`** :
   - Sur `mAI-1.2-Light` avec `max_tokens: 128`, une réponse coupée en plein mot (`"... (sel"`) à `completion_tokens: 128` renvoie `finish_reason: "stop"` au lieu de `"length"`.
5. **`stream_options: { include_usage: true }` ignoré et premier delta sans `role`** :
   - En streaming SSE sur les trois modèles, aucun chunk final ne transporte `usage` (`usage: null` partout), et le premier chunk émet directement `delta: { content: "..." }` sans `delta: { role: "assistant" }`.
6. **`tools` / `tool_choice` non honorés en `tool_calls`** :
   - Sur `mAI-1.2-Light`, passer `tools` + `tool_choice: "auto"` ne rejette pas la requête (`HTTP 200`), mais `prompt_tokens` reste inchangé (`255`, identique à un appel sans `tools`) et le modèle répond en texte libre sans champ `tool_calls`. Sur `mAI-1.5-Light`, l'appel avec `tools` a dépassé `90 s` (`Request timed out`).
7. **Format d'erreur FastAPI (`detail`)** :
   - En HTTP `401`, l'API renvoie `{"detail":"Invalid or missing API key."}` plutôt que `{"error":{"message":...}}`. `instabox-client.ts` et `server-error-message.ts` propagent `error.status` pour mapper les erreurs côté serveur.

### 3.3 Mesures de compatibilité intégrées pour backends Ollama / OpenAI

En complément des points ci-dessus, `lib/ai/instabox-client.ts` applique :

- **Repli sur paramètres optionnels rejetés (`HTTP 400` / `HTTP 422`)** : en cas de rejet de paramètres comme `stream_options`, `seed`, `response_format`, `presence_penalty`, `frequency_penalty` ou `tool_choice`, l'adaptateur relance automatiquement la requête sans ces paramètres optionnels (`stripUnsupportedOptionalParams`).
- **Raisonnement `<think>...</think>`** : le parseur `createThinkStreamSplitter()` sépare également d'éventuelles balises `<think>...</think>` (y compris coupées entre deux chunks SSE) vers les événements `reasoning-delta` et `text-delta` AI SDK v3.
- **Pièces jointes et messages système/outils** : les messages `tool`, `image_url`, fichiers texte inline et `tool_calls` streaming sont normalisés vers le contrat attendu.
