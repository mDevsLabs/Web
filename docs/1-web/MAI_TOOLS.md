# mAI Tools 1.0.0 — Système central d'applications

`mAI Tools` (`/tools`) est le système central d'applications de mAI. Il unifie les **Native Apps**, les **Applications de la communauté**, les **Connected Apps** et les **Bots** (`/agents`), tout en maintenant les **Skills** comme entité distincte (onglet dédié) et **Vibe** isolé (exposé en lecture seule informative).

---

## 1. Distinction Application vs Bot vs Skill

| Entité | Rôle | Emplacement |
|---|---|---|
| **Application (`mAI Tools`)** | Module installable et activable avec manifeste versionné (`1.0.0`), 8 permissions granulaires, paramètres/secrets et UI optionnelle (déclarative JSON ou iframe isolée). | `/tools`, tables `App`, `AppVersion`, `AppInstallation`, `PluginInstallation`, `McpServer`, `IntegrationConnection` |
| **Bot** | Assistant personnalisé (instructions, modèle, starter prompts, outils) édité dans `/agents` et projeté comme fiche installable dans `mAI Tools`. Hérite de la lecture seule en mode Plan. | `/agents` + projection dans `lib/tools-platform/registry.ts` |
| **Skill** | Compétence/prompt réutilisable et paramétrable attachable à une conversation (`Chat`, `Agent`, `Plan`), s'appuyant sur les applications installées. | `/tools?tab=skills`, table `Skill` |

---

## 2. Manifeste unifié & 8 permissions granulaires

- **Contrat** : [`lib/tools-platform/manifest.ts`](../../lib/tools-platform/manifest.ts) (`appManifestSchema`, `manifestVersion: "1.0.0"`).
- **Permissions** : [`lib/tools-platform/permissions.ts`](../../lib/tools-platform/permissions.ts) — `read`, `write`, `create`, `delete`, `sensitive`, `personal_data`, `network`, `desktop_local`.
- **Règles impératives** :
  - `Plan` : `read` uniquement, bloqué côté serveur (`evaluateToolAccess`, `filterToolsForPlanMode`, `/api/code/mcp/[target]?mode=plan`).
  - `Chat` : capacités `read` exposées automatiquement ; mutations externes bloquées.
  - `Agent` : `always_ask` obligatoire et non débrayable pour `delete` et `sensitive` ; choix `always_ask` ou `session_allow` pour les écritures non destructives.
  - Révocation dynamique (`PATCH /api/tools/installations/[id]/permissions`) : bloque immédiatement les outils demandant la permission révoquée, invalide les approbations de session (`AppSessionApproval`) et purge les jetons si `network` ou `personal_data` est retiré.

---

## 3. Applications de la communauté, Isolation & Sécurité

- **Moteur déclaratif HTTP REST** ([`lib/tools-platform/http-executor.ts`](../../lib/tools-platform/http-executor.ts)) : aucun code arbitraire exécuté sur Next.js. Exécution soumise à allowlist d'hôtes HTTPS, protection SSRF DNS-pinned (`validateAndResolveUrl` + `safeFetchText`), et plafonds durs (`30 s` max, `1 Mo` requête, `2 Mo` réponse, `60 req/min` par utilisateur/app).
- **Isolation stricte des secrets** ([`lib/tools-platform/community-store.ts`](../../lib/tools-platform/community-store.ts)) :
  - `AppAuthorSecret` (ex. OAuth `clientSecret` de l'auteur A) chiffré sous `app_author:<appId>:owner:<ownerUserId>`, invisible aux installateurs B ;
  - `AppInstallationSecret` (jetons de l'installateur B) chiffré sous `app_install:<installationId>:user:<userId>`, invisible à l'auteur A.
- **UI isolée** ([`components/tools/community-app-sandbox.tsx`](../../components/tools/community-app-sandbox.tsx), [`lib/tools-platform/iframe-bridge.ts`](../../lib/tools-platform/iframe-bridge.ts)) : UI déclarative JSON native + `<iframe sandbox="allow-scripts allow-forms" referrerPolicy="no-referrer">` avec consentement explicite et validation stricte `event.source === iframe.contentWindow && event.origin === expectedOrigin`.
- **Cycle de vie & Banc de test** :
  - Création & versions : `POST /api/apps`, `PATCH /api/apps/[id]` (mise à jour auto si permissions inchangées/réduites, confirmation requise via `pendingUpdateVersion` en cas d'élargissement).
  - Banc de test intégré : `POST /api/apps/[id]/test` (validation manifeste, dry-run ou exécution bornée, sortie sanitisée sans secret).
  - Publication & revue admin : `POST /api/apps/[id]/publish` (`private | unlisted | public`), modération `POST /api/admin/apps/[id]/review` (`draft → pending_review → published | rejected`).
- **Audit unifié** : `GET /api/tools/audit` consolide `ToolExecution` et `McpLog` par application.
