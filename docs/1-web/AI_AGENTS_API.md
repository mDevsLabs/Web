# Guide de l'API mAI pour Agents IA (handlers réellement présents dans ce dépôt)

> **Document aligné sur le code présent dans ce dépôt (audit C-26)**
> Chaque route présentée comme active ci-dessous correspond à un handler `route.ts` vérifié dans ce checkout et exportant la méthode HTTP documentée. Aucun rewrite d'API (`/v1/audio/*`, `/v1/speech/*`, `/cloud/*`, `/v1/projects`, `/v1/devices`, `/v1/messages`, `/v1beta/*`) n'existe dans `next.config.ts` ; ces anciennes routes sont listées à part en section 5 comme **non implémentées dans ce dépôt** (tout reverse proxy externe éventuel n'est pas vérifié ici).

---

## Sommaire

1. [Surfaces réellement exposées dans ce dépôt](#1-surfaces-réellement-exposées-dans-ce-dépôt)
2. [Authentification & En-têtes](#2-authentification--en-têtes)
3. [Routes actives détaillées](#3-routes-actives-détaillées)
4. [Exemples d'intégration alignés sur les handlers actifs](#4-exemples-dintégration-alignés-sur-les-handlers-actifs)
5. [Routes historiques non implémentées dans ce dépôt](#5-routes-historiques-non-implémentées-dans-ce-dépôt)
6. [Codes d'erreurs courants](#6-codes-derreurs-courants)

---

## 1. Surfaces réellement exposées dans ce dépôt

| Méthode & Route | Application | Handler |
| :--- | :--- | :--- |
| `POST /api/code/v1/chat/completions` | Web (racine) | `app/api/code/v1/chat/completions/route.ts` |
| `GET /api/code/v1/models` | Web (racine) | `app/api/code/v1/models/route.ts` |
| `GET /api/site/v1/images/usage` | Web (racine) | `app/(chat)/api/site/v1/images/usage/route.ts` |
| `GET /api/site/v1/status` | Web (racine) | `app/(chat)/api/site/v1/status/route.ts` |
| `GET /api/site/v1/plan` | Web (racine) | `app/(chat)/api/site/v1/plan/route.ts` |
| `GET /api/site/v1/usage` | Web (racine) | `app/(chat)/api/site/v1/usage/route.ts` |
| `GET /api/site/search` | Web (racine) | `app/(chat)/api/site/search/route.ts` |

> L'ancien arbre autonome `apps/site/` (et ses routes `/api/v1/*`) a été supprimé du dépôt.

---

## 2. Authentification & En-têtes

| En-tête | Format | Description |
| :--- | :--- | :--- |
| `Authorization` | `Bearer <API_KEY>` ou cookie de session selon la route | Jeton d'authentification attendu par la route ciblée |
| `Content-Type` | `application/json` | Requis pour les requêtes `POST` |

Les plafonds exacts (tokens hebdomadaires, images quotidiennes, stockage) font autorité côté serveur (`lib/plans/tier-limits.ts`).

---

## 3. Routes actives détaillées

### A. API mAI Code (application racine)

- `GET /api/code/v1/models` : liste les modèles accessibles au compte authentifié (`app/api/code/v1/models/route.ts`).
- `POST /api/code/v1/chat/completions` : proxy de complétion compatible OpenAI avec réservation atomique du quota hebdomadaire (`app/api/code/v1/chat/completions/route.ts`).
- `GET /api/site/v1/images/usage` : consultation du quota journalier d'images (`app/(chat)/api/site/v1/images/usage/route.ts`).

### B. API Site (`/api/site/*`)

- `GET /api/site/v1/status` : statut de service (`app/(chat)/api/site/v1/status/route.ts`).
- `GET /api/site/v1/plan` et `GET /api/site/v1/usage` : forfait et consommation réelle du compte.
- `GET /api/site/search` : recherche dans l'index `content/site-docs/` (`lib/site/search-index.ts`).
- `GET /api/site/github/{activity,releases,stats}` : proxy GitHub BFF.
- `POST /api/site/support/upload` et `POST /api/site/assistant` : support et assistant du Site.

---

## 4. Exemples d'intégration alignés sur les handlers actifs

### Exemple TypeScript (mAI Code sur l'application racine)

```typescript
const baseUrl = "https://mai-officiel.vercel.app/api/code/v1";

const modelsRes = await fetch(`${baseUrl}/models`, {
  headers: { Authorization: `Bearer ${process.env.MAI_API_KEY}` },
});
console.log(await modelsRes.json());

const completionRes = await fetch(`${baseUrl}/chat/completions`, {
  method: "POST",
  headers: {
    Authorization: `Bearer ${process.env.MAI_API_KEY}`,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    model: "mAI-2.5-Opal",
    messages: [{ role: "user", content: "Bonjour mAI !" }],
  }),
});
console.log(await completionRes.json());
```

### Exemple cURL (usage d'images côté racine)

```bash
curl -sS "https://mai-officiel.vercel.app/api/site/v1/images/usage" \
  -H "Authorization: Bearer ${MAI_API_KEY}"
```

---

## 5. Routes historiques non implémentées dans ce dépôt

Les endpoints ci-dessous apparaissaient dans une version antérieure du guide mais n'ont **aucun handler `route.ts` ni rewrite** dans `next.config.ts` de ce dépôt. Ils ne doivent pas être appelés tant qu'un handler ou une règle de routage vérifiable n'est pas ajouté.

| Ancien chemin documenté | État dans ce dépôt |
| :--- | :--- |
| `/v1/audio/usage`, `/v1/speech/usage`, `/v1/audio/voices`, `/v1/audio/models`, `/v1/audio/speech`, `/v1/speech` | Non implémenté |
| `/v1/messages` | Non implémenté |
| `/v1beta/models/:model:generateContent` | Non implémenté |
| `/cloud/storage`, `/v1/cloud/storage`, `/cloud/files`, `/v1/cloud/files`, `/cloud/upload`, `/cloud/download/:id`, `/cloud/delete/:id`, `/cloud/rename/:id` | Non implémenté |
| `/v1/projects`, `/v1/projects/:id` | Non implémenté |
| `/verify-code`, `/api-keys` | Non implémenté |
| `/v1/devices`, `/v1/devices/others`, `/v1/devices/:id` | Non implémenté |
| Racine `/v1/images/generations` | Non implémenté (ancien `apps/site` supprimé) |

---

## 6. Codes d'erreurs courants

| Code HTTP | Description | Action recommandée |
| :--- | :--- | :--- |
| `401 Unauthorized` | Session ou clé API absente ou invalide | Vérifier l'en-tête `Authorization` |
| `403 Forbidden` | Modèle ou fonctionnalité non autorisé pour le forfait | Utiliser un modèle autorisé |
| `429 Too Many Requests` | Quota ou limite de débit atteint | Respecter `Retry-After` / `resetAt` |
| `503 Service Unavailable` | Vérification de quota ou dépendance critique indisponible (échec fermé) | Réessayer ultérieurement |
| `500 Internal Server Error` | Erreur interne serveur ou fournisseur amont | Réessayer avec backoff |
