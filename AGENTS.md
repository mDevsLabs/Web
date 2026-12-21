<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# mAI Web

Plateforme d'IA multi-fonction: chat, Agent autonome, Skills, MCP, plugins,
mémoire, projets, génération d'images et de synthèse vocale, tâches planifiées.
Interface et documentation **en français**.

---

## Règles impératives de travail

- **Confidentialité de l'infrastructure** : ne jamais rédiger (dans le code, les commentaires, la documentation, les messages de commit ou les réponses) de détails sur les serveurs, bases de données, images Docker ou toute autre information sensible d'infrastructure.
- **Aucun sous-agent** : ne jamais employer ni déléguer à des sous-agents. Exécuter toutes les analyses, modifications et vérifications directement.
- **Préférence pour les petits fichiers** : privilégier plusieurs petits fichiers clairs et ciblés plutôt qu'un seul gros fichier. Découper les modules longs par responsabilité métier ou technique.

---

## 1. Architecture : Next.js Full-Stack, Neon & GitHub Actions

L'application Next.js 16 prend directement en charge la persistance, l'authentification et l'intégration des modèles d'IA sur PostgreSQL Neon.

| Composant | Rôle & Technologie | Emplacement |
|---|---|---|
| Application Full-Stack | Next.js 16 (App Router, React 19), Server Actions, Server-only | `app/`, `components/`, `lib/`, `hooks/` |
| Base de données | PostgreSQL Neon & Drizzle ORM | `lib/db/schema.ts`, `lib/db/queries/` |
| Authentification | Neon natif (codes OTP `verification_codes`, sessions, blacklist) | `lib/auth/verification.ts`, `lib/auth/server-auth.ts` |
| Ordonnanceur CRON | **Aucun ordonnanceur automatique** (planificateur `cron-master.yml` supprimé) ; ticks déclenchés manuellement | `scripts/cron/`, `lib/cron/` |
| Modèles d'IA & LLMs | Fournisseurs directs (OpenRouter GPT, Comet API) | `lib/ai/models.ts`, `lib/ai/models.server.ts` |
| Usage & Quotas | Quotas hebdomadaires en jetons (`weekly_usage.tokens_used`, `TIER_LIMITS.*.chatWeeklyTokens`, `resolveBillableTotal`) ; utilitaire d'affichage en % (`usage-engine.ts`) | `lib/plans/tier-limits.ts`, `lib/plans/usage-engine.ts` |

Conséquences pratiques:

- **Persistance directe sur Neon** : Toutes les écritures et lectures critiques (utilisateurs, OTP, messages, fils de discussion, projets) s'exécutent directement sur PostgreSQL Neon via Drizzle avec transactions sécurisées.
- **Modèles mAI-3 et mAI-2.5** : Le modèle par défaut (`DEFAULT_CHAT_MODEL` dans `lib/ai/models.ts`) est `mai-3-omni` (génération mAI-3 : `mai-3-opal`, `mai-3-apex`, `mai-3-omni`). Les alias souverains historiques `mai-2.5-opal`, `mai-2.5-apex` et `mai-2.5-omni` restent routés vers les backends OpenRouter GPT (`openai/gpt-6.1-sol`, `openai/gpt-6.1-terra`, `openai/gpt-6-luna`) avec le prompt d'identité souverain injecté via `lib/ai/mai-identity.ts`.
- **Ordonnancement des 5 ticks cron** (`/api/cron/agent`, `/api/cron/planning`, `/api/cron/vibe`, `/api/cron/notifications`, `/api/cron/quizzly`) : **aucun ordonnanceur automatique périodique n'est actif**. Le planificateur GitHub Actions `cron-master.yml`, `vercel.json` `crons` et les ticks paresseux (`lib/cron/lazy.ts`, `/api/cron/daily`) ont été supprimés. L'ordonnancement de production est **événementiel via Upstash QStash** (`lib/cron/schedule.ts`, activé par `CRON_EVENT_DRIVEN=on`) lors de la création ou du réordonnancement de tâches `/api/planning` et `/api/agent/schedules`, ou déclenché à la demande via `scripts/cron/run-tick.mjs`. **Raison CU** : à 10–15 min, un ping périodique réveillait le compute 96–144×/j ; l'offre gratuite Neon (100 CU-hours/mois, 0,25 CU, auto-suspend 5 min) ne tient pas ce rythme.
- **Comptabilisation et enforcement des quotas hebdomadaires** : L'enforcement serveur des quotas (Chat, Agent, Planning, Traduction, Titres) repose exclusivement sur les jetons hebdomadaires (`weekly_usage.tokens_used` comparé à `TIER_LIMITS[tier].chatWeeklyTokens`, incluant les jetons de reasoning via `resolveBillableTotal`). Le module `lib/plans/usage-engine.ts` fournit uniquement un utilitaire d'affichage en pourcentage pour l'interface et n'est pas utilisé comme barrière de quota. Le blocage de quota de requêtes publiques mAI est levé.
- Le détail de l'Agent est dans **`docs/1-web/AGENT_ENGINE.md`**.
- Les connexions OAuth aux applications externes (Google, GitHub), leurs
  portées, leurs jetons et l'ajout d'un connecteur sont dans
  **`docs/1-web/INTEGRATIONS.md`**.
- L'API publique pour agents externes est dans **`docs/1-web/AI_AGENTS_API.md`**.
- Les règles spécifiques par domaine sont réparties dans **`docs/1-web/AGENTS.md`**,
  **`docs/2-vibe/AGENTS.md`**, **`docs/4-coder/AGENTS.md`**
  et **`docs/5-site/AGENTS.md`**.


## 2. Stack

| Domaine | Choix |
|---|---|
| Framework | Next **16.5.3** (App Router, `cacheComponents`, `reactCompiler`), React 19.3 |
| Interception | `proxy.ts` — **pas** `middleware.ts` (renommé en Next 16) |
| Styles | Tailwind CSS **v4 CSS-first** (aucun `tailwind.config.js`) |
| UI | `@mdevs/ui` (variante `chatgpt`, `MdevsIsland`), `@mdevs/icons`, `cva`, `cmdk`, `sonner`, `framer-motion` |
| Base | `drizzle-orm` + `postgres` (PG) · `zod` v4 |
| Auth | `next-auth` 5 (beta), `jose`, `bcrypt` |
| État client | `swr` (jamais React Query ni Redux) |
| AI | `ai` 7 + `@ai-sdk/react` + `@ai-sdk/openai` |
| Lint/format | **Biome** via `ultracite`. Il n'y a **ni ESLint ni Prettier** |
| Tests | `vitest` (unit) + `playwright` (e2e) |

`components.json` déclare le style shadcn maison **`radix-maia`**.
`biome.jsonc` **exclut** du lint: `components/ui`, `components/ai-elements`,
`components/elements`, `lib/utils.ts`, `hooks/use-mobile.ts`, et les catalogues
générés `lib/plugins/*.generated.ts`.

## 3. Arborescence

```
app/
├── (auth)/ login, register, NextAuth
├── (chat)/ l'application authentifiée
│ ├── api/ Routes BFF et API locales
│ ├── agents/ archived/ audio/ chat/[id]/ images/ library/
│ ├── mcp/ planning/ projects/ skills/ tools/
│ ├── settings/ page.tsx + agent/page.tsx
│ └── vibe/ app sociale portée sous /vibe (pages générées)
├── api/cron/ ticks Agent et planification
├── globals.css ← design system (tokens + primitives)
└── layout.tsx polices, ThemeProvider, Toaster
components/
├── agent/ agents/ ai-elements/ chat/ common/ onboarding/ planning/ settings/ tools/
├── site/ Site officiel intégré (site.css généré depuis globals.source.css) + router.tsx
├── vibe/ Vibe portée (vibe.css généré) + router.tsx
│ └── stories/ rail, anneau, lecteur et compositeur de stories
└── ui/ primitives Radix (exclus du lint)
content/
└── site-docs/ documentation, news, changelogs et fiches modèles du Site (lus à l'exécution)
lib/
├── agent/ ai/ auth/ chat/ commands/ db/ editor/ integrations/ mcp/ plans/ plugins/
├── projects/ prompts/ security/ skill-templates/ notifications/
├── vibe/ services, hooks et contextes de Vibe (api, theme)
└── constants.ts errors.ts ratelimit.ts types.ts utils.ts
hooks/ dont use-tier, use-notifications
tests/ unit/ e2e/ pages/ prompts/
docs/ README.md, 1-web/, 2-vibe/, 4-coder/, 5-site/, 6-blackline/
apps/vibe/ source Vite d'origine (référence, hors build Next)

```

Alias: `@/*` → racine du dépôt (d'où `app/…`, `lib/…`).

## 4. Design system — `app/globals.css`

Tailwind v4: **tous les tokens sont des variables CSS**, déclarées dans
`:root` puis redéfinies dans `.dark`, et exposées au namespace Tailwind via
`@theme inline`. Il n'y a pas de fichier de configuration Tailwind.

### Règle de couleur

L'interface est **achromatique par défaut**. Une couleur n'apparaît que
lorsqu'elle porte une information, et il n'existe que **quatre** accents:

| Token | Rôle |
|---|---|
| `--success` | validation, permission accordée |
| `--warning` | quota, donnée épinglée, « Important» |
| `--info` | information, tags |
| `--destructive` | erreur, action destructive, champ obligatoire |

→ utiliser `text-success`, `bg-warning/10`, `ring-info/20`, etc.
**Ne jamais** écrire `emerald-500`, `amber-600`, `sky-600` dans un composant:
c'était la source principale d'incohérence avant la refonte. Ajouter une
couleur passe par `globals.css`.

### Primitives de surface

Quatre `@utility` encapsulent ce qui était dupliqué ~13 fois par fichier:

| Primitive | Remplace |
|---|---|
| `surface-card` | `rounded-2xl border border-border/60 bg-card/60 backdrop-blur-md p-4 sm:p-6` |
| `surface-muted` | encadré explicatif / info / avertissement |
| `chip` | pastille filtrante — **état actif via `data-active`, jamais une classe conditionnelle** |
| `field-input` | champ de saisie, focus porté par l'anneau |

## 5. Forfaits

Quatre forfaits: **Free**, **Plus**, **Pro**, **Max**.

Vocabulaire canonique: `free | plus | pro | max`, rang 0→3.
`normalizeTierKey` (dans `lib/plans/tier-limits.ts`, **pas** dans `plan.ts`) mappe
l'alias backend `gratuit` → `free`, et **retombe sur `free`** pour toute valeur
inconnue — fail-safe obligatoire: un tier illisible ne doit jamais accorder de
privilège. `lib/auth/plan.ts` expose le vocabulaire et les gardes de comparaison
(`isPaidTier`, `tierAtLeast`, `tierMeetsMinimum`); `tierAtLeast` est typé
`PaidTier` et **ne peut pas** exprimer un seuil « free» — pour autoriser tous les
forfaits en exigeant la connexion, utiliser `requireAuthenticatedTier()`
(`lib/auth/plan-guard.ts`).

| Source de vérité | Fichier |
|---|---|
| Vocabulaire, rangs, gardes | `lib/auth/plan.ts` |
| Quotas et plafonds (Next) | `lib/plans/tier-limits.ts` |
| Durées de run Agent, timeouts techniques | `lib/plans/tier-capabilities.ts` |
| Miroir backend Vibe | `lib/vibe/server/api/backend/config.ts` |
| Limites appliquées à Vibe côté client | `lib/vibe/services/tierLimits.ts` |

`lib/plans/tier-limits.ts` est le **point d'entrée** de toute limite produit.
Les constantes de quotas y sont ajoutées **avec** leurs getters, et le client
ne recalcule jamais: il lit ce que le serveur applique.

### 5.1 Ce qui est payant, ce qui est borné

Deux régimes différents, à ne pas confondre: une **interdiction** (paywall) ou un
**quota** (tous les forfaits y ont droit, à des degrés divers).

| Fonctionnalité | Free | Régime |
|---|---|---|
| **Bots** (`/agents`, `app/(chat)/api/agents/**`) | 8 bots | quota — ouvert à tous les forfaits |
| **Mode Agent** du chat (`lib/agent/gate.ts`) | refusé | paywall |
| **Commandes personnalisées** (`app/(chat)/api/commands/**`) | refusé | paywall |
| **Stories Vibe** (`lib/vibe/server/api/backend/vibe-stories.ts`) | 1 par jour | quota |
| **Résultats de mAI Search, par source** | 50 | quota — 50 / 100 / 150 / 200 selon le forfait |

La limite de bots est portée par `TIER_LIMITS.free.agents` et appliquée par
`getTierAgentLimit`: aucun nombre ne doit être écrit en dur dans une route, et le
miroir backend n'existe pas pour cette grandeur (les bots vivent dans la base
Next). Les trois derniers points sont verrouillés par
`tests/unit/agents-quota-models.test.ts`.

Le volume de mAI Search est plafonné par `getTierSearchResultsMax`
(`lib/plans/tier-limits.ts`) et résolu par `resolveMaiSearchResultCount`
(`lib/search/sources.ts`). **Le serveur tranche**: la borne s'applique *par
source*, et la préférence du compte est un **plafond** que le client peut
rétrécir mais jamais élargir. La borne absolue du produit est 1 à 200
(`MAI_SEARCH_RESULT_COUNT_MIN` / `_MAX`); le plafond du forfait est
appliqué par-dessus. Un tier illisible vaut `free` — la limite se réduit, elle
ne s'étend jamais.

### 5.2 Deux plafonds média distincts

Ils sont différents **en direction contraire**, et un agent qui les « unifie»
casse l'un des deux contrats:

| Plafond | Valeur | Autorité |
|---|---|---|
| Envoi d'un média (`POST /v1/upload-file`, posts, bannières) | 50 Mo en Free, **1 Go** en Plus/Pro/Max | `MEDIA_UPLOAD_LIMITS_BYTES` (`lib/vibe/server/api/backend/config.ts`), appliqué par `handleUploadFile` |
| Média d'une **story** (photo ou vidéo) | **50 Mo, tous forfaits** | `STORY_MEDIA_MAX_BYTES` (`lib/vibe/server/api/backend/vibe-stories.ts`), recontrôlé serveur par un `HEAD` sur l'objet |

Puisque l'upload accepte 1 Go pour les payants, le passage par `upload-file` ne
garantit plus la borne de la story: `POST /v1/stories` relit donc la taille réelle
de l'objet (`file_size_bytes` envoyé par le navigateur étant falsifiable).

### 5.3 Le coffre de secrets est une variable d'environnement, pas une option

`MCP_ENCRYPTION_KEY` chiffre **trois** choses: les jetons des intégrations
externes (Google, GitHub), l'« état» OAuth scellé — qui porte l'identité du
compte qui se connecte — et les secrets des serveurs MCP. Elle est lue par
`lib/mcp/encryption.ts` et **aucun repli n'existe**: une clé dérivée de
`DATABASE_URL` serait devinable par quiconque connaît l'URL de la base.

| Symptôme | Cause |
|---|---|
| « Le coffre de secrets n'est pas configuré sur cette instance» | `MCP_ENCRYPTION_KEY` absente de l'environnement |
| « Service Unavailable. API Key missing.» | requête sans `Authorization` vers une route privée du backend |

Le premier est un **problème de déploiement**, pas de code: la variable doit
être posée dans le **même environnement Vercel** que l'application Next — les
seules `*_CLIENT_ID` ne suffisent pas. `GET /api/integration` expose
`vaultConfigured` par connecteur, et la fiche du plugin affiche un encart
explicite au lieu d'un échec opaque au clic.

Conséquence d'une rotation: les jetons déjà chiffrés deviennent **illisibles**.
Les lignes `IntegrationConnection` survivent (l'interface affiche encore
« Connecté»), mais le porteur est muet — l'utilisateur doit reconnecter.

### 5.4 Clés IA : clé d'instance OpenRouter (BYOK persistant désactivé)

Depuis la migration `0106`, `mprojects_api_keys.api_key` ne stocke plus qu'une
empreinte SHA-256 des clés API **mAI** (`mai-…`) et `getUserApiKey`
(`lib/db/api-keys.ts`) retourne toujours `null`. Aucun stockage persistant de
clé OpenRouter personnelle (`sk-or-…`) n'est actif : toutes les requêtes de la
plateforme utilisent `OPENROUTER_API_KEY` de l'instance.

`resolveOpenRouterApiKey` (`lib/ai/providers.ts`) conserve toutefois la règle de
priorité suivante si un appelant interne lui fournit explicitement une clé
`sk-or-…` :

1. la clé OpenRouter explicitement passée en paramètre (`sk-or-…`) ;
2. `OPENROUTER_API_KEY` de l'instance.

Fournir une clé ne donne **aucun** droit de modèle supplémentaire : le `modelId`
reste validé contre le catalogue et le forfait du compte en amont.

## 6. Base de données

- Schéma: `lib/db/schema.ts` (un seul fichier, lu par `drizzle-kit`)
- Requêtes: `lib/db/queries.ts` et les `lib/agent/*-queries.ts`
- Migrations: `lib/db/migrations/`, Drizzle
- Moteur: PostgreSQL (Neon)

### 6.1 Écrire une migration

Les deux fichiers — le `.sql` **et** l'entrée `meta/_journal.json` — vont dans
le **même commit**. Un `.sql` sans entrée de journal est un **no-op silencieux**;
une entrée sans `.sql` fait planter le job.

```sql
-- Migration NNNN: pourquoi (le QUOI est évident dans le SQL).
-- Idempotente: sûre à rejouer sur une base déjà migrée.

--> statement-breakpoint
ALTER TABLE "X" ADD COLUMN IF NOT EXISTS "y" boolean DEFAULT false NOT NULL;
```

Contraintes impératives:

- **Idempotence obligatoire**: `IF NOT EXISTS`, `IF EXISTS`,
  `ON CONFLICT DO NOTHING`, `DO $$ … EXCEPTION WHEN duplicate_object THEN NULL`.
  Drizzle ne compare **aucun checksum**: réappliquer est silencieusement toléré,
  une entrée déjà appliquée n'est jamais rejouée.
- **`when` strictement croissant, ajouté en dernier dans le tableau.** Le
  runtime itère le **tableau** et compare au watermark numérique: une entrée
  insérée avec un `when` périmé est ignorée **sans erreur**.
- **Nommage**: `NNNN_snake_case_descriptif.sql`, préfixe 4 chiffres.
- **Pas de `DROP COLUMN` ni de changement destructif** — les migrations sont
  additives; le rollback applicatif consiste à redéployer l'artefact
  précédent.
- Le runner est `lib/db/migrate.ts` (`pnpm db:migrate`). Il exécute ~40 étapes
  de réparation **avant** les migrations Drizzle, chacune en `try/catch` +
  `noteIgnoredStep(error)`. Sept SQLSTATE sont tolérés (`42701`, `42703`,
  `42710`, `42883`, `42P01`, `42P07`, `42P16`); **tout autre échec fait
  échouer le job** sauf `MIGRATIONS_STRICT=false`.
- **Le runner épingle son schéma** (`lib/db/working-schema.ts`): le
  `search_path` est un paramètre de **connexion**, pas une propriété de la
  base. Une URL qui transporte `options=-c search_path=`, un rôle configuré
  ainsi, ou un relais qui le réinitialise laisse la session sans schéma: les
  CREATE non qualifiés échouent alors en `3F000` et les ALTER en `42P01` —
  y compris sur des tables qui existent. Le runner détermine donc le schéma
  qui porte les tables de l'application, l'y épingle, le **vérifie**, et
  journalise le `search_path` reçu. Ne jamais écrire une migration qui dépend
  du `search_path` de la session.
- **Un `SELECT` dans un catalogue se trompe de colonne sans bruit**:
  `pg_constraint` n'a pas de `table_name` (c'est
  `information_schema.table_constraints` qui la porte). Interroger
  `pg_constraint` avec `table_name` échoue en `42703` et fait échouer **toute
  la transaction** de migration: les migrations suivantes ne sont pas
  appliquées et le journal n'avance pas. Le nom de la table vient de
  `pg_class`, joint par `conrelid`.
- `scripts/check-db-schema.mjs` est la garde bloquante du déploiement
  (`REQUIRED_TABLES`, `REQUIRED_COLUMNS`). Toute colonne ajoutée par une
  migration y entre.

### 6.2 Pas de DDL au runtime

`ensureTableTypes` / `ensureColumnDefaults` (`lib/db/queries.ts`) sont
**derrière `DB_RUNTIME_DDL_REPAIR=true`**, désactivé par défaut et
contractuel (`tests/unit/db-migration-safety.test.ts`).

Corollaire: **toute colonne ajoutée à `schema.ts` exige une migration**, sinon
les requêtes échouent en `42703`. Ajouter une colonne à `lib/db/schema.ts` sans
migration a déjà laissé `UserMemory` inutilisable sur une base neuve.

Le backend Vibe (`lib/vibe/server/api/backend/`) fait exception: il utilise `ensureDMTables()`,
`ensureMAIAccount()`, `ensureMAIConversations()` et `ensurePostColumns()` au
chargement pour sa compatibilité interne. Ne pas confondre les deux politiques.

### 6.3 Invariant d'identité canonique

Les colonnes `user_id`/`"userId"` historiques contiennent tantôt `users.id`,
tantôt l'e-mail, tantôt le pseudonyme. **L'écriture n'accepte que `users.id`** ;
la tolérance e-mail/pseudonyme en lecture est transitoire et n'est active que
si `CHAT_OWNER_LEGACY_MATCH=true`.

Trois invariants à ne pas rouvrir :

- **`UNIQUE (lower(email))` et `UNIQUE (lower(username))`** sur `users`. Sans
  eux, une adresse libérée puis réattribuée rouvre conversations, projets,
  fichiers et quotas de l'ancien titulaire. Le schéma `users` n'étant pas
  versionné dans Drizzle, la contrainte s'écrit dans une migration manuelle.
- **Aucun pseudonyme purement numérique** : `^(?=.*[a-z_])[a-z0-9_]{2,30}$`.
  `"42"` se confondrait avec l'ID 42 dans les colonnes polymorphes.
- **Aucune sous-requête `IN (SELECT username|email …)`** pour résoudre un
  propriétaire : elle transforme un pseudonyme en identité.

Le module de frontière est `lib/auth/identity-scope.ts`
(`readIdentityCandidates`, `resolveCanonicalIdentity`,
`resolveReadIdentityVariants`). Le backend Vibe applique la même règle dans
`lib/vibe/server/api/backend/config.ts` (`getUserQuotaBoost`, `verifyToken`).

Audit et migration :

```bash
# Audit (aucune écriture) : pseudonymes numériques, doublons, valeurs héritées
pnpm exec tsx scripts/migrate-chat-owner-canonical.ts
# Réécriture des propriétaires hérités vers users.id
pnpm exec tsx scripts/migrate-chat-owner-canonical.ts --apply
# Comptes à pseudonyme numérique
psql "$DATABASE_URL" -c "SELECT id, username FROM users WHERE username ~ '^[0-9]+$'"
```

## 7. Conventions de code

- **Commentaires, identifiants de commit et messages d'erreur en français.**
  L'interface est monolingue.
- Explication du **pourquoi** en tête de fichier; le *quoi* est dans le code.
- Un `server-only` (`import "server-only"`) sur tout module qui touche la base
  ou les secrets. Un module destiné au client **ne doit pas** importer
  `lib/api/error-response` (il est `server-only`): extraire la logique pure
  dans `lib/` et garder la fabrication de `Response` dans la route.
- Les secrets d'agents ne sont **jamais** devinés ni transmis par l'API: email
  vide, clés utilisateur absentes.
- Un tier illisible ⇒ `free`. Une préférence de notification illisible ⇒ on
  envoie quand même et on journalise.
- `pnpm check` avant de dire « fini». `pnpm typecheck`, `pnpm test:unit`
  également.

### 7.1 Notifications: une table, deux applications

La table `Notification` (Postgres hôte) est l'**unique source de vérité** de
l'état lu/non lu. Les notifications de mAI et de Vibe y vivent ensemble, distinguées
par `origin` (`mai` | `vibe`).

| Règle | Conséquence |
|---|---|
| `origin` déduit du `type` | `lib/notifications/types.ts` fait autorité; la base, le schéma Drizzle et la liste TypeScript doivent être **alignés** |
| La réplication est **idempotente** | Index unique partiel `(origin, sourceId)`; un rejeu de tick ne duplique rien |
| Le tick est le seul réplicateur | `app/api/cron/notifications`, planifié via le bail `cron_ticks` (GitHub Actions, Vercel, ticks paresseux) — **ne pas créer un second réplicateur ni un ordonnanceur hors de ce bail** |
| Le tick ne lit que la source | Vibe est lu en lecture seule; l'écriture va dans la table de l'hôte |
| Le « lu» se **propage** à la source | Marquer lu dans la cloche mAI prévient Vibe, sinon la page d'origine afficherait encore le point non lu |
| Le gate `enabled` ne s'applique qu'à `origin = "mai"` | Une notification Vibe a déjà été décidée par sa source; la rejuger la ferait disparaître |
| Le pont d'identité Vibe est l'**email** | L'hôte identifie par une chaîne, Vibe par un entier: aucun identifiant commun |

Les préférences de notification sont **un seul écran** (onglet Notifications des
paramètres), groupé par application. Chaque groupe reste le seul endroit où sa
décision est prise: mAI → `user_notification_prefs`, Vibe → `user_settings`
(backend). Les deux enregistrements sont indépendants: un échec Vibe ne
bloque pas mAI.

Le haptique et les animations Vibe **restent** dans les paramètres Vibe: ce sont
des réglages d'**appareil**, pas de compte.

### 7.2 mAI Search: les préférences font autorité

Les réglages de recherche (langue, nombre de résultats, sources activées,
filtre de sécurité) vivent sur `user_preferences` et sont **appliqués par le
serveur**: `POST /api/mai-search` lit les préférences du compte et impose
sources, langue, volume et filtre. Le client propose, le serveur tranche — un
appel direct ne peut pas élargir le périmètre.

La préférence des sources est un **plafond**, pas une liste figée: le client
peut **rétrécir** le périmètre (c'est ce qui rend les onglets « Actualités» et
« Images» possibles) mais jamais l'élargir. L'intersection est faite par
`resolveSources` (`app/(chat)/api/mai-search/route.ts`), qui est **testée**.

Le vocabulaire des sources est dans `lib/search/sources.ts` (client-safe):
**ne pas le confondre** avec `lib/search/types.ts`, qui porte l'index de
recherche interne (16 clés: `chat`, `message`, `skill`…).

Wikipédia est une **source à part entière** (`lib/search/wikipedia.ts`), pas
seulement un repli: ses articles portent `origin: "wikipedia"` et sont
distingués par un badge. Le repli automatique en cas d'échec de You.com est
**conservé** en plus.

Trois règles de rapidité, à ne pas réintroduire:

- **Les clés du moteur sont essayées EN PARALLÈLE** (`raceFirst`,
  `lib/search/you-client.ts`). Elles l'étaient en séquence: trois clés ×
  trois points d'entrée, c'était jusqu'à 36 s d'attente pour un résultat
  disponible sur la clé suivante.
- **Les replis partent EN MÊME TEMPS** que les sources principales. Les
  replis n'étaient pas des replis mais des *étapes*: chaque source lente
  s'additionnait au délai total.
- **Le nombre de résultats est borné PAR SOURCE**, pas au total: borner le
  total vidait l'onglet « Actualités» dès que l'onglet « Web» était plein.
- **La clé de cache porte le VOLUME**, en seaux de 25: sans elle, la
  première recherche venue fixerait la longueur du cache pour toutes les
  autres, et un compte gratuit à 50 servirait 50 liens à un compte Max qui
  en demande 200.

Le volume demandé est borné par le **forfait** (50 / 100 / 150 / 200) et
résolu par `resolveMaiSearchResultCount`. Le moteur peut servir plus que
demandé: il rend alors `truncated`, et l'interface dit ce qu'elle a obtenu.
La **synthèse**, elle, travaille toujours sur un sous-ensemble de 8 sources:
le volume affiché et le volume rédigé sont deux choses distinctes.

Les **icônes de sites** viennent d'un service unique,
`lib/search/favicon.ts` (client-safe, partagé par le moteur et l'interface).
Le service S2 de Google est déprécié: il renvoie des 404 et fait échouer
l'affichage. Un seul hôte est autorisé dans la CSP `img-src` — **la CSP et
`images.remotePatterns` doivent rester alignées**
(`tests/unit/security-headers.test.ts`).

L'analyse d'une saisie (longueur minimale, jetons, détection d'adresse) est
dans `lib/search/query.ts` — pur, client-safe, **testé**. Le serveur et
l'interface l'utilisent tous les deux: deux implémentations divergeraient.

Le modèle de la synthèse est **validé** contre le catalogue et le forfait du
compte (`app/(chat)/api/mai-search/summary/route.ts`), comme le fait le mode
Agent. Un `modelId` arbitraire venu du client ne doit jamais être exécuté.

L'historique des recherches est **écrit** à chaque recherche
(`MaiSearchQuery`) et se lit par `GET /api/mai-search/recent`. Il est filtré
par compte côté serveur: la ligne d'un autre compte ne matche jamais.

## 8. Commandes

```bash
pnpm dev # next dev
pnpm build # next build
pnpm check # ultracite check (Biome)
pnpm fix # ultracite fix (Biome, réécrit TOUT le dépôt)
pnpm typecheck # tsc --noEmit
pnpm test:unit # vitest run
pnpm test # playwright (e2e)
pnpm db:generate # drizzle-kit generate
pnpm db:migrate # tsx lib/db/migrate.ts
pnpm db:studio # drizzle-kit studio

node scripts/build-vibe-css.mjs # régénère components/vibe/vibe.css
node scripts/build-vibe-routes.mjs # régénère les 15 pages app/(chat)/vibe/**
node scripts/build-blackline.mjs # compile le jeu vers public/blackline/
node scripts/build-blackline-css.mjs # régénère components/blackline/blackline.css
```

> `pnpm fix` formate **tout** le dépôt, y compris `*.sql` et `*.md`. En cas
> de travail parallèle dans l'arbre, préférer:
> `node node_modules/@biomejs/biome/bin/biome check --write <fichiers>`

## 8.1 Intégration Vibe (`/vibe`)

Vibe, l'application sociale, est **portée** depuis `apps/vibe/` (app Vite
conservée en référence, non compilée par Next) sous `/vibe`. Guide complet:
`docs/2-vibe/INTEGRATION.md`; portage des composants: `components/vibe/README.md`.
Règles dédiées pour agents: `docs/2-vibe/AGENTS.md`. Fonctionnalité à règles
propres: les **Stories** (`docs/2-vibe/STORIES.md`) — cycle de 24 h, archive,
quota journalier par forfait, et deux plafonds média qui ne doivent pas être
unifiés.

Quatre règles à ne pas contourner:

- **`components/vibe/vibe.css` et les pages `app/(chat)/vibe/**/page.tsx` sont
  générés** (`scripts/build-vibe-css.mjs`, `scripts/build-vibe-routes.mjs`).
  Corriger la source, jamais la sortie.
- **Tout Vibe vit sous `.vibe-root`** (thème, `data-theme`, `data-animations`),
  donc les classes dépendant du thème s'écrivent `vibe-dark:` — jamais `dark:`,
  qui suit `<html>` (la variante est déclarée dans `app/globals.css`).
- **Les URL passent par `components/vibe/router.tsx`**: `toVibePath`,
  `stripVibeBasePath`, `toVibeAbsoluteUrl`. Un chemin écrit à la main mène hors
  de `/vibe` (404 chez le destinataire). `/vibe/@pseudo` est réécrit vers
  `/vibe/u/[username]` par `next.config.ts`.
- **`lib/vibe/context/ThemeContext.tsx`: l'ordre des clés de cinq tables de
  réglages est l'ordre d'affichage** (protégé par un override `useSortedKeys`).

`components/vibe/vibe.css` et `apps/vibe/**` sont exclus de Biome; le code
porté contient deux overrides documentés dans `biome.jsonc`.

## 8.3 Intégration Site Officiel (`/site`)

Le site officiel mAI vit **directement et uniquement** dans l'application hôte
sous `/site` (l'ancien arbre autonome `apps/site/` et le doublon
`apps/site/public/` ont été supprimés). Guide complet: `docs/5-site/INTEGRATION.md`;
règles dédiées: `docs/5-site/AGENTS.md`.

Six règles à ne pas contourner:

- **`components/site/site.css` est généré** (`scripts/build-site-css.mjs`,
  source: `components/site/globals.source.css` + `components/site/styles/utilities.css`).
  Ne jamais modifier `site.css` directement.
- **Contenu & assets uniques**: le Markdown/JSON (docs, news, changelogs, fiches
  modèles) vit dans `content/site-docs/` (tracé via `outputFileTracingIncludes`
  dans `next.config.ts`, hors `./docs/**` exclu), et les médias statiques dans
  `public/site/`.
- **Tout le site vit sous `.site-root`**, préservant le thème sombre et le
  design achromatique du chat mAI principal.
- **Les liens et la navigation passent par `components/site/router.tsx`**:
  `<Link>`, `toSitePath`, `stripSiteBasePath`, `useSiteRouter`.
- **SSO transparent**: l'utilisateur authentifié sur mAI est automatiquement
  authentifié sur `/site` via `AuthProvider` (`initialToken`, `initialUser`).
- **E-mails du Site**: importer `@/lib/site/email`.

> **Applications de bureau & Releases CI**: **mAI Desktop (`apps/desktop`)** est
> l'unique application de bureau (le paquet autonome `apps/code/packages/desktop`
> et les jobs `code-windows`/`code-macos`/`code-linux` ont été retirés). mAI
> Desktop n'embarque que le binaire CLI `mai` (`Resources/cli`) et conserve
> `local-runtime-view.ts`. La page `/site/downloads` ne référence que mAI
> Desktop. Dans `.github/workflows/build.yml`, le job `publish` publie les
> releases stables sur `main` (et tags `v*` sans `-`) et les pré-releases
> **bêta** sur `canary` (et tags `v*-*`).

## 8.4 Intégration Blackline (`/blackline`)

Blackline (`apps/blackline`) est un FPS 3D Three.js **monté** par l'hôte sous
`/blackline` — ce n'est ni un portage React, ni un iframe, ni une application
de bureau. Guide complet: `docs/6-blackline/INTEGRATION.md`; règles
dédiées: `docs/6-blackline/AGENTS.md`.

Cinq règles à ne pas contourner:

- **`components/blackline/blackline.css` est généré**
  (`scripts/build-blackline-css.mjs`). Ne jamais modifier ce fichier
  directement.
- **Tout Blackline vit sous `.blackline-root`**, élément posé par
  `app/(chat)/blackline/layout.tsx`. Le jeu est écrit pour posséder le
  document: sa feuille déclarait `:root`, `html` et `body`, et ses
  composants étaient sur des sélecteurs nus.
- **Le jeu ne touche jamais `<html>`**: ses classes et ses variables CSS
  passent par `apps/blackline/src/root.ts`, qui pointe sur la racine du jeu.
- **La confirmation d'âge n'est jamais stockée sur le compte**: la question
  PEGI 16 est reposée à chaque lancement par défaut. L'opt-out « Ne plus
  demander » vit dans le `localStorage` de **l'appareil** (clé versionnée
  `mai.blackline.age-confirmation`), jamais en base ni dans un cookie, et se
  révoque depuis Paramètres → Applications → Blackline.
- **La progression reste locale**: seuls les *réglages* sont partagés par
  compte (`BlacklineSettings`, migration 0064). Blackline a volontairement
  retiré la synchronisation en ligne.
- **Le jeu se démonte**: `window.blackline.unmount()` est appelé par l'hôte
  en quittant la page, et `Game.dispose()` arrête la boucle de rendu puis
  relâche le contexte WebGL. Sans cela, le moteur tourne dans le vide et le
  navigateur refuse d'ouvrir un nouveau contexte.

## 8.5 Économie des ressources (RAM et charge)

L'hôte mAI fait tourner plusieurs applications dans la même page. Leurs
ressources restent, elles: animations, lecteurs audio, sockets temps réel,
rafraîchissements périodiques, boucle de rendu 3D. Trois mécanismes les
maîtrisent, et ils ne se doublent pas.

| Mécanisme | Fichier | Rôle |
|---|---|---|
| **Noyau de chat chargé à la demande** | `components/chat/chat-host.tsx` | Le noyau (`streamdown`, `shiki`, `mermaid`, `codemirror`, le compositeur) n'est téléchargé que sur `/` et `/chat/*`. Les autres routes du groupe ne le chargent pas. |
| **Mode économie** | `lib/resources/economy.tsx` | Un signal unique — animations coupées (`MotionConfig` + `data-economy` sur `<html>`), son et temps réel suspendus. Actif si l'onglet est caché, si une activité lourde tourne, ou si l'utilisateur l'a demandé. |
| **Démontage du moteur 3D** | `apps/blackline/src/game.ts` | `Game.dispose()` arrête la boucle, retire les écouteurs et relâche le contexte WebGL. |

Deux règles à ne pas contourner:

- **Le mode économie est un réglage d'APPAREIL**, pas de compte: il vit dans
  le `localStorage` (`mai.economy-mode`). Un portable et un poste fixe n'ont
  pas les mêmes ressources.
- **Une activité lourde se déclare et se libère**:
  `registerHeavyTask("id")` renvoie la fonction de libération, à utiliser
  comme nettoyage d'effet React. Une activité jamais libérée garderait
  l'interface en économie pour toujours.

## 8.6 Quizzly (`/quizzly`)

Quizzly est l'application de révision (collège et lycée), montée par l'hôte
sous `/quizzly` dans son propre groupe de routes `app/(quizzly)/quizzly`.
Ce n'est pas le plugin de chat qui génère un quiz à la demande.

Cinq règles à ne pas contourner:

- **Groupe de routes propre**, session via `requireUser` dans le layout. Le
  groupe `(chat)` ne doit pas envelopper `/quizzly`.
- **Les questions vivent dans les JSON** de `lib/quizzly/curriculum`, versionnés
  avec le module. Sans ce dossier, `/quizzly` ne charge plus le programme.
- **Seule la progression du compte est en Postgres** : `QuizzlyProfile`,
  `QuizzlyQuizProgress`, `QuizzlyQuest`, `QuizzlyQuestDraw`, `QuizzlyReport`
  (migrations 0073, 0074 et 0081). Le niveau se déduit de l'XP, il n'a pas
  de colonne.
- **`lib/quizzly/rules.ts` tranche** (cœurs, XP, gemmes, niveau, quêtes).
  Une bonne réponse à la première validation d'un quiz réussi vaut 1 XP.
  Une quête quotidienne réclamée vaut 10 XP. Une quête hebdomadaire vaut
  des gemmes. Le tirage est global, figé pour le jour ou la semaine ISO
  Europe/Paris, une quête par mesure. `queries.ts` est `server-only`.
  L'interface ne s'accorde pas de récompenses.
- **Le nom affiché n'est pas sur le profil Quizzly** : il vient de
  `profiles.display_name` (Vibe), partagé avec Blackline.

## 9. Points d'attention historiques

Des pièges déjà payés, à ne pas réintroduire:

- **`loader: null` de Next 16**: tout handler de page doit être `async`.
- **Un cookie de session n'est pas une session.** `getMaiUser`
  (`lib/auth/session.ts`) est l'unique juge: la signature HS256 locale est un
  chemin **rapide**, pas une autorité — un refus local ne clôt rien, l'API qui a
  émis le jeton tranche, et elle est la seule source d'identité dès lors que le
  payload n'est pas vérifié. Rendre le refus local définitif enferme
  l'utilisateur dans l'application (cookie présent → middleware satisfait,
  `getMaiUser` → `null` → ni historique, ni API, ni menu utilisateur, ni
  `/login`). C'est exactement ce qu'un `MAI_JWT_SECRET` local divergent produit
  en dev. Le middleware ne lit que l'`exp` (`lib/auth/token-liveness.ts`), et
  `components/chat/session-recovery.tsx` garantit une sortie visible.
- `params` et `searchParams` sont des **Promises** dans les routes:
  `{ params }: { params: Promise<{ id: string }> }` puis `await params`.
- Le champ `users.tier` est un `varchar(50)` **libre**, absent de
  `lib/db/schema.ts`: `drizzle-kit` n'en produira jamais le DDL. Toute
  contrainte l'impliquant doit être écrite à la main (migration **et**
  `lib/db/migrate.ts` **et** éventuellement `scripts/check-db-schema.mjs`).
- `lib/db/queries.ts` conserve un repli vers les colonnes historiques de
  `users` (`custom_instructions`, …) pour les environnements non migrés.
- Les quotas de tokens du chat sont vérifiés côté serveur; l'interface ne
  fait qu'afficher. Le serveur tranche.
- `Notification.permission` ne peut être demandée que depuis un geste
  utilisateur — d'où la modale au chargement avec un bouton explicite.

## 10. Ne pas réveiller Neon — règles d'économie CU-hours

Neon fonctionne à faible CU avec auto-suspend après quelques minutes
d'inactivité (paramètres exacts, endpoint et quota : `docs/private/OPERATIONS.md`).
Chaque requête SQL isolée prolonge la fenêtre d'activité d'au moins 5 minutes :

1. **Middleware sans Postgres** : `proxy.ts` exempte `/ping`, BotID (`x-is-human: false`),
   `/api/cron/*`, `/api/app-version` et `/api/health`, et lit la maintenance via
   `getMaintenanceState()` (Edge Config → Redis → Postgres en dernier recours).
2. **Pooler & driver HTTP** : toutes les connexions (`lib/db/queries/connection.ts`,
   `lib/maintenance/maintenance-service.ts`, `lib/vibe/server/db.ts`) passent par
   `withPooler(sanitizeConnectionString(url))` ; en production `idle_timeout: 5`,
   `max: 3`, et les lectures serverless sans transaction utilisent `getHttpDb()` /
   `getHttpSql()` (`@neondatabase/serverless`). `DB_RUNTIME_DDL_REPAIR` reste
   absent en production (jamais de DDL au runtime).
3. **Temps réel & polling** : le flux SSE Vibe applique un backoff progressif
   (1 s → 5 s → 15 s) et se ferme au bout de 5 min (`stream_end`) ; `dm_typing`
   passe par Redis pub/sub (jamais écrit en base) ; les compteurs de connexions
   et la purge `DELETE` sont throttlés/déportés. Côté client, tout polling utilise
   `usePageVisible()` + `useIdle(600_000)` (aucun appel quand onglet masqué ou
   utilisateur inactif >= 10 min ; pause complète si `RealtimeService.isConnected`).
4. **CRON événementiels** : aucun CRON périodique (ni workflows GitHub, ni lazy ticks).
   Les tâches planifiées réveillent l'app uniquement à leur échéance exacte via
   QStash (`lib/cron/schedule.ts`, `CRON_EVENT_DRIVEN=on`).
5. **Sessions JWT + Redis & caches publics** : `getMaiUser()` / `resolveSessionIdentity()` valident les JWT HS256 localement et vérifient la révocation (`auth:revoked:*`) ainsi que l'état du compte (`auth:account-state:*`, `blocked` + `tokenVersion`) dans Redis avec un **cache mémoire local de 60 s (`ACCOUNT_STATE_TTL_MS = 60_000`)**, sans interroger Neon sur les lectures ordinaires tant que Redis répond (et en maintenant les lectures en ligne lors d'une micro-coupure Neon si l'état est en Redis). Les mutations de compte (`bumpAccountTokenVersion`, connexion, inscription, blocage) publient immédiatement le nouvel état dans Redis. `getMaiUserStrict()` / `requireSensitiveUser()` (et les misses/indisponibilités Redis via `getHttpSql()`) restent stricts et interrogent Neon. Les catalogues publics (`models`, `changelog`, `plugins`) utilisent `"use cache"` (`cacheLife("hours")`, `cacheTag`) avec invalidation via `POST /api/admin/cache/revalidate`.

## 11. Invariants d'infrastructure

Trois hypothèses sont portées par le code mais décidées au déploiement. Les
casser ne produit aucune erreur visible : les limites de sécurité se relâchent
ou les sessions cessent d'être révocables.

### 11.1 Topologie proxy : `TRUSTED_PROXY_COUNT`

`getClientIp` (`lib/net/client-ip.ts`) ne lit **jamais** la première entrée de
`x-forwarded-for` : elle est entièrement contrôlée par le client. Il lit la
k-ième en partant de la fin, `k = TRUSTED_PROXY_COUNT`. La valeur correcte
dépend de la topologie de déploiement : voir `docs/private/OPERATIONS.md`.

- Un proxy de confiance de plus ⇒ `TRUSTED_PROXY_COUNT` +1. Derrière Nginx seul,
  garder `1`. Derrière Cloudflare **puis** Nginx, `2`.
- Le décalage est **fail-closed** : en-tête dont une entrée n'est pas une IP
  valide, ou liste plus courte que `k` ⇒ repli sur `x-real-ip`, puis
  `unknown` (un seau commun, jamais une adresse contrôlée par le client).
- Vérifier après tout changement d'hébergement : un compteur trop petit fait
  partager un seau à tous les clients (ou lit l'IP d'un proxy) ; un compteur
  trop grand lit une entrée forgée.

### 11.2 Unicité des identités

`users` porte **`UNIQUE (lower(email))`** et **`UNIQUE (lower(username))`**.
Elles ne sont pas dans `lib/db/schema.ts` (table non versionnée par Drizzle) :
elles vivent dans une migration manuelle. Sans elles, une adresse libérée puis
réattribuée rouvre conversations, projets, fichiers et quotas de l'ancien
titulaire. Toute inscription doit en outre traiter `23505` (violation d'unicité)
comme un refus métier, jamais comme un 500 : le contrôle préalable n'est qu'un
confort, la contrainte est l'arbitre.

### 11.3 `REDIS_URL` est obligatoire en production

La révocation de session distribuée (`auth:revoked:*`) et le rate-limit partagé
passent par Redis. Sans `REDIS_URL` en production :

- le chemin rapide HS256 de `resolveMaiSession` ne consulte aucune liste de
  révocation distribuée — un jeton révoqué reste accepté sur les autres
  instances jusqu'à son expiration ;
- les compteurs de sécurité se replient sur la mémoire de chaque isolate, donc
  la limite réelle est multipliée par le nombre d'instances.

`REDIS_URL` absent est un **défaut de déploiement**, pas un mode dégradé
acceptable. Le vérifier dans le même environnement que l'application Next.

### 11.4 Fichiers `.env` et bypass cron local

Les fichiers `.env` / `.env.local` portent `DATABASE_URL`,
`MCP_ENCRYPTION_KEY`, `CRON_SECRET` et les clés des fournisseurs d'IA. Ils
doivent être en **`600`** :

```bash
chmod 600 .env .env.local
```

`pnpm dev` avertit si un `.env*` du dépôt est lisible par le groupe ou les
autres utilisateurs (`lib/security/env-permissions.ts`, testé). Sur un poste
partagé, considérer les secrets comme exposés et les **faire tourner**.

Les routes `app/api/cron/**` sont **fail-closed** (`lib/security/cron-auth.ts`) :
un `CRON_SECRET` configuré est la seule autorité ; sans lui, tout environnement
déployé (`NODE_ENV=production`, `VERCEL*`, `CI`, `STAGING`) refuse. Le bypass local exige **deux** conditions (valeurs exactes et topologie :
`docs/private/OPERATIONS.md`). Jamais en production.

### 11.5 Dépendances bêta, doublons et overrides

État constaté (`pnpm audit --audit-level=high` : aucune vulnérabilité connue) :

| Dépendance | État | Décision |
|---|---|---|
| `next-auth` `5.0.0-beta.32` | uniquement des imports de **type** (`Session`) | bêta assumée ; aucun flux d'exécution ne dépend de son runtime. Une montée en stable se fera avec les types locaux, pas par un override |
| `react-data-grid` `7.0.0-beta.64` | utilisé par `projects`, `sheet-editor` | bêta assumée : le remplacer est un chantier UI, pas une mise à jour de version |
| `mermaid` `11.17.2` + `12.4.1` | doublon **voulu** : 11 vient de `@streamdown/mermaid`, 12 est la dépendance directe | ne pas unifier par override — le rendu amont est épinglé sur son moteur |
| `dompurify` `3.5.1`, `shiki` `4.6.1` | une seule version chacun | rien à dédupliquer |

Les `pnpm.overrides` restants corrigent des versions **transitives** (sécurité
ou déduplication) : `@auth/core`, `undici`, `ws`, `nodemailer`, `kysely`, les
`prosemirror-*`. Les retirer sans vérifier réinstalle la version transitive
fautive. Avant toute suppression : `pnpm why <paquet>`, puis `pnpm typecheck`
et `pnpm test:unit`. Ne jamais monter une dépendance directe bêta « pour
nettoyer » : le build casse sans que l'audit y voie un rapport.

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
