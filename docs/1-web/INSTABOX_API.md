# Intégration du catalogue de modèles mAI Cloud

Ce document décrit l'intégration côté serveur de l'API compatible OpenAI dédiée
aux modèles open-weight mAI (`mAI-1`, `mAI-1.2`, `mAI-1.5`, `mAI-3-*OSS`), ainsi
que la synchronisation dynamique du catalogue et les mesures de compatibilité.

---

## 1. Architecture applicative et sécurité

- **Clé secrète côté serveur uniquement** : `MAI_API_KEY` est lue exclusivement
  dans les modules `"server-only"` (`lib/ai/instabox-client.ts`,
  `lib/ai/instabox-models.ts`) et le script CLI (`scripts/updateModels.ts`).
  Elle n'est jamais exposée aux composants clients ni transmise au navigateur.
- **Adaptateur AI SDK** : `createInstaboxLanguageModel()` implémente un
  `LanguageModel` (`doGenerate` et `doStream`) appelé automatiquement par
  `getLanguageModel()` dans `lib/ai/providers.ts`.
- **Découverte dynamique (`GET /v1/models`)** :
  - À l'exécution, `lib/ai/instabox-models.ts` interroge la liste des modèles
    avec un cache mémoire TTL de **2 minutes** et un délai de **5 secondes**.
  - Tout nouveau modèle publié apparaît automatiquement dans
    `fetchModelsForUser()` et `fetchUserModels()` sans modification manuelle du
    code.
  - Lors de la synchronisation (`scripts/updateModels.ts`), les entrées sont
    enregistrées avec l'identifiant de source `mai-api`.
- **Migration SQL** : `lib/db/migrations/0094_mai_instabox_models.sql` ajoute la
  prise en charge des identifiants sans préfixe `/` et pré-enregistre les
  métadonnées des modèles initiaux.

---

## 2. Catalogue et règles d'accès par forfait

| Modèles | Accès | Badge sélecteur |
|---|---|---|
| `mAI-1-Light`, `mAI-1.2-Light`, `mAI-1.5-Light` (et tout futur modèle `*-Light` / `:free`) | Tous les utilisateurs (**Free**, Plus, Pro, Max) | **`Gratuit`** (sans badge `Recommandé`) |
| `mAI-1`, `mAI-1.2-Apex`, `mAI-1.2-Opal`, `mAI-1.5-Apex`, `mAI-1.5-Opal` (et tout nouveau modèle dynamique non-Light) | **Plus, Pro, Max** uniquement | Aucun badge `Gratuit` ni `Recommandé` |

Une surcharge administrateur `overrides.isFree` reste prioritaire si un modèle
dynamique doit être rendu gratuit ou restreint ultérieurement.

---

## 3. Mesures de compatibilité protocolaire

Les adaptateurs `lib/ai/instabox-client.ts` et `lib/ai/instabox-models.ts`
gèrent plusieurs écarts observés par rapport au format OpenAI strict :

- **Identifiants à casse mixte sans préfixe `/`** : conservation de la casse
  exacte dans le catalogue et la validation.
- **Repli sur paramètres optionnels rejetés (`HTTP 400` / `HTTP 422`)** : en cas
  de rejet de paramètres comme `stream_options`, `seed`, `response_format`,
  `presence_penalty`, `frequency_penalty` ou `tool_choice`, l'adaptateur relance
  automatiquement la requête sans ces champs (`stripUnsupportedOptionalParams`).
- **Raisonnement `<think>...</think>`** : le parseur `createThinkStreamSplitter()`
  sépare les balises de réflexion (y compris fragmentées entre deux morceaux SSE)
  vers les événements `reasoning-delta` et `text-delta`.
- **Normalisation des erreurs et médias** : les messages d'erreur portant un
  champ `detail` sont normalisés avec leur code HTTP, et les pièces jointes
  (`image_url`, fichiers texte, messages `tool`) sont adaptées au contrat attendu.
