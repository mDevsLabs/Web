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

Ces règles priment sur le reste du document. Une demande explicite de
l'utilisateur est la seule exception possible.

### Interdits

- **Aucun build en local** : ni `pnpm build`, ni `build:*`, ni `desktop:build`,
  ni `next build`, `vite build` ou `electron-builder`. La CI construit. Seule
  exception : les étapes lancées par `bun verify` (§ 8.0).
- **Une seule vérification, à la fin** : `bun verify`, sans autre commande de
  contrôle avant ou à côté (§ 8.0).
- **Aucune opération Git perturbante** : rester sur la branche ouverte ; pas de
  nouvelle branche, `stash`, `reset`, `checkout -- <fichier>` ni push forcé.
  L'arbre contient souvent du travail en cours : ne jamais annuler, reformater
  ou « nettoyer » une modification dont on n'est pas l'auteur.
- **Aucun sous-agent** : ne jamais employer ni déléguer à des sous-agents. Exécuter toutes les analyses, modifications et vérifications directement.
- **Confidentialité de l'infrastructure** : ne jamais rédiger (dans le code, les commentaires, la documentation, les messages de commit ou les réponses) de détails sur les serveurs, bases de données, images Docker ou toute autre information sensible d'infrastructure.
- **Aucune affirmation non vérifiée** : ne jamais dire qu'un test, une migration
  ou un déploiement a réussi sans l'avoir exécuté et en avoir lu le résultat.

### Méthode

1. **Comprendre** : lire les fichiers concernés, chercher leurs appelants, puis
   lire l'`AGENTS.md` du domaine touché (§ 1).
2. **Trouver la cause** : corriger l'origine du problème, pas son symptôme.
3. **Réutiliser** : chercher un composant, une fonction ou une dépendance déjà
   présente avant d'en créer ou d'en ajouter.
4. **Modifier peu** : un changement ciblé, sans refonte opportuniste. Dans un
   fichier généré, corriger la source puis relancer son générateur.
5. **Vérifier** : lancer `bun verify` une fois les modifications terminées (§ 8.0).
6. **Rendre compte** : ce qui a changé, ce qui a été vérifié, ce qui ne l'a pas
   été et pourquoi.

### Définition de « terminé »

- [ ] Le besoin est couvert, y compris les états vide, chargement et erreur.
- [ ] Les appelants et les autres applications concernées ont été contrôlés.
- [ ] Un correctif de bug ou une règle métier est couvert par un test.
- [ ] Les contrôles d'accès, de forfait et de quota sont faits côté serveur.
- [ ] L'interface est en français, responsive, et correcte en clair et en sombre.
- [ ] `bun verify` passe, ou son absence est signalée.
- [ ] `git diff` ne contient que des changements voulus, sans secret ni débogage.

---

## 1. Architecture : Next.js Full-Stack & GitHub Actions

L'application Next.js 16 prend directement en charge la persistance, l'authentification et l'intégration des modèles d'IA.

| Composant | Rôle & Technologie | Emplacement |
|---|---|---|
| Application Full-Stack | Next.js 16 (App Router, React 19), Server Actions, Server-only | `app/`, `components/`, `lib/`, `hooks/` |
| Persistance | Drizzle ORM (`lib/db/schema.ts`) | `lib/db/schema.ts`, `lib/db/queries/` |
| Authentification | Codes OTP (`verification_codes`), sessions signées, révocation | `lib/auth/verification.ts`, `lib/auth/server-auth.ts` |
| Ordonnanceur CRON | **Un seul réveil par heure** (`cron-hourly.yml` → `/api/cron/hourly`), complété par des réveils événementiels | `.github/workflows/cron-hourly.yml`, `lib/cron/`, `scripts/cron/` |
| Modèles d'IA & LLMs | Passerelle serveur unifiée | `lib/ai/models.ts`, `lib/ai/models.server.ts` |
| Usage & Quotas | Quotas hebdomadaires en jetons (`weekly_usage.tokens_used`, `TIER_LIMITS.*.chatWeeklyTokens`, `resolveBillableTotal`) ; utilitaire d'affichage en % (`usage-engine.ts`) | `lib/plans/tier-limits.ts`, `lib/plans/usage-engine.ts` |

Conséquences pratiques:

- **Persistance directe** : Toutes les écritures et lectures critiques (utilisateurs, OTP, messages, fils de discussion, projets) s'exécutent via Drizzle avec transactions sécurisées.
- **Modèles mAI-3 et mAI-2.5** : Le modèle par défaut (`DEFAULT_CHAT_MODEL` dans `lib/ai/models.ts`) est `mai-3-omni` (génération mAI-3 : `mai-3-opal`, `mai-3-apex`, `mai-3-omni`). Les identifiants sous-jacents des alias souverains ne sont jamais exposés côté client, catalogue public ou erreurs, et le prompt d'identité souverain est injecté via `lib/ai/mai-identity.ts`.
- **Ordonnancement des ticks cron** : `.github/workflows/cron-hourly.yml` appelle `/api/cron/hourly` une fois par heure, qui exécute en parallèle tous les ticks déclarés dans `CRON_TICKS` (`lib/cron/ticks.ts`). Un nouveau tick s'ajoute à cette liste, **jamais** dans un second planificateur. Entre deux passages, les échéances exactes sont réveillées par le mécanisme événementiel (`lib/cron/schedule.ts`, activé par `CRON_EVENT_DRIVEN=on`) lors de la création ou du réordonnancement de tâches `/api/planning` et `/api/agent/schedules` ; `scripts/cron/run-tick.mjs` sert au déclenchement manuel. Les anciens ticks fréquents ou paresseux ont été supprimés : ne pas les recréer.
- **Comptabilisation et enforcement des quotas hebdomadaires** : L'enforcement serveur des quotas (Chat, Agent, Planning, Traduction, Titres) repose exclusivement sur les jetons hebdomadaires (`weekly_usage.tokens_used` comparé à `TIER_LIMITS[tier].chatWeeklyTokens`, incluant les jetons de reasoning via `resolveBillableTotal`). Le module `lib/plans/usage-engine.ts` fournit uniquement un utilitaire d'affichage en pourcentage pour l'interface et n'est pas utilisé comme barrière de quota. Le blocage de quota de requêtes publiques mAI est levé.
- Le détail de l'Agent est dans **`docs/1-web/AGENT_ENGINE.md`**.
- Les connexions OAuth aux applications externes (Google, GitHub), leurs
  portées, leurs jetons et l'ajout d'un connecteur sont dans
  **`docs/1-web/INTEGRATIONS.md`**.
- L'API publique pour agents externes est dans **`docs/1-web/AI_AGENTS_API.md`**.

**Avant de modifier un domaine, lire ses règles :**

| Domaine | Règles à lire |
|---|---|
| Chat, Agent, API, base (`app/`, `lib/`, `components/`) | `docs/1-web/AGENTS.md` |
| Vibe | `docs/2-vibe/AGENTS.md` |
| mAI Coder (`apps/code`) | l'`AGENTS.md` du paquet touché : `apps/code/packages/*/AGENTS.md` |
| Site officiel | `docs/5-site/AGENTS.md` |
| Quizzly | § 8.6 de ce document |


## 2. Stack

| Domaine | Choix |
|---|---|
| Framework | Next **16.5.3** (App Router, `cacheComponents`, `reactCompiler`), React 19.3 |
| Interception | `proxy.ts` — **pas** `middleware.ts` (renommé en Next 16) |
| Styles | Tailwind CSS **v4 CSS-first** (aucun `tailwind.config.js`) |
| UI | `@mdevs/ui` (variante `chatgpt`, `MdevsIsland`), `@mdevs/icons`, `cva`, `cmdk`, `sonner`, `framer-motion` |
| Persistance | `drizzle-orm` · `zod` v4 |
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
lib/
├── agent/ ai/ auth/ chat/ commands/ db/ editor/ integrations/ mcp/ plans/ plugins/
├── content/
│   ├── documentation/ documentation technique du Site (lue à l'exécution)
│   └── site/ news, changelogs et fiches modèles du Site (lus à l'exécution)
├── projects/ prompts/ security/ skill-templates/ notifications/
├── vibe/ services, hooks et contextes de Vibe (api, theme)
└── constants.ts errors.ts ratelimit.ts types.ts utils.ts
hooks/ dont use-tier, use-notifications
tests/ unit/ e2e/ pages/ prompts/
docs/ README.md, 1-web/, 2-vibe/, 5-site/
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

Le premier est un **problème de déploiement**, pas de code : la variable doit
être posée dans le **même environnement d'exécution** que l'application Next — les
seules `*_CLIENT_ID` ne suffisent pas. `GET /api/integration` expose
`vaultConfigured` par connecteur, et la fiche du plugin affiche un encart
explicite au lieu d'un échec opaque au clic.

Conséquence d'une rotation: les jetons déjà chiffrés deviennent **illisibles**.
Les lignes `IntegrationConnection` survivent (l'interface affiche encore
« Connecté»), mais le porteur est muet — l'utilisateur doit reconnecter.

### 5.4 Clés IA : clé d'instance serveur (BYOK persistant désactivé)

Depuis la migration `0106`, `mprojects_api_keys.api_key` ne stocke plus qu'une
empreinte SHA-256 des clés API **mAI** (`mai-…`) et `getUserApiKey`
(`lib/db/api-keys.ts`) retourne toujours `null`. Aucun stockage persistant de
clé fournisseur personnelle n'est actif : toutes les requêtes de la plateforme
utilisent la clé configurée côté serveur.

Fournir une clé ne donne **aucun** droit de modèle supplémentaire : le `modelId`
reste validé contre le catalogue et le forfait du compte en amont.

## 6. Schéma de données et migrations

- Schéma : `lib/db/schema.ts` (lu par `drizzle-kit`)
- Requêtes : `lib/db/queries.ts` et les `lib/agent/*-queries.ts`
- Migrations : `lib/db/migrations/`, Drizzle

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
- **TypeScript strict** : pas de nouveau `any`, `as any`, `@ts-ignore` ni `!`
  pour faire taire une erreur. Partir de `unknown`, puis réduire le type.
- **Entrées externes validées par Zod** à la frontière (corps de requête,
  paramètres, réponses d'API tierces). L'identité, le forfait et la consommation
  viennent toujours du serveur, jamais du corps de la requête.
- **Erreurs explicites** : aucun `catch` vide. Soit l'erreur est traitée, soit
  elle est journalisée sans secret ni donnée personnelle, soit elle remonte.
- **Petits fichiers** : une responsabilité par module. Découper un module long
  par responsabilité métier ou technique, sans fragmenter artificiellement.
- **React** : Server Component par défaut, `"use client"` au plus près de
  l'interaction. Pas d'effet pour calculer une valeur dérivable au rendu ;
  toujours nettoyer minuteries, écouteurs et abonnements.
- **Performance** : paralléliser les appels indépendants (`Promise.all`), éviter
  les requêtes en boucle (N+1), ne sélectionner que les colonnes utiles.
- **Tests** : tester le comportement, pas l'implémentation. Ne jamais supprimer,
  ignorer ou affaiblir un test pour le faire passer.
- **Pas de code mort** : ni code commenté, ni `console.log` de débogage, ni
  abstraction « au cas où ».
- Avant de dire « fini » : lancer la vérification finale du § 8.0.

### 7.1 Notifications: une table, deux applications

La table `Notification` est l'**unique source de vérité** de
l'état lu/non lu. Les notifications de mAI et de Vibe y vivent ensemble, distinguées
par `origin` (`mai` | `vibe`).

| Règle | Conséquence |
|---|---|
| `origin` déduit du `type` | `lib/notifications/types.ts` fait autorité; la base, le schéma Drizzle et la liste TypeScript doivent être **alignés** |
| La réplication est **idempotente** | Index unique partiel `(origin, sourceId)`; un rejeu de tick ne duplique rien |
| Le tick est le seul réplicateur | `app/api/cron/notifications`, planifié via le bail `cron_ticks` (réveil horaire unifié, § 1) — **ne pas créer un second réplicateur ni un ordonnanceur hors de ce bail** |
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

### 8.0 Vérification finale unique

Une fois toutes les modifications terminées, lancer une seule commande à la
racine :

```bash
bun verify
```

Elle exécute le script `verify` de `package.json` (`scripts/verify.mjs`) : lint,
types, tests, build de Vibe et génération de son CSS, étape par étape.

- **Ne pas limiter la RAM soi-même** (ni `run2g`, ni `systemd-run`, ni
  `NODE_OPTIONS`) : le script gère déjà le plafond mémoire.
- **Aucune autre vérification** à lancer séparément (Biome, `tsc`, Vitest).
- Arrêter `pnpm dev` avant de la lancer.
- En cas d'échec, corriger la cause puis relancer `bun verify`. Ne pas la
  relancer sans avoir changé quelque chose.
- **Code 137** : plafond mémoire dépassé. Ce n'est ni un succès ni une erreur du
  code : signaler la vérification comme non faite.
- Node doit correspondre à `.nvmrc` ; vérifier `node --version` en cas d'erreur
  inattendue.

### Gestionnaires autorisés

`pnpm`, `npm` et `bun` (ainsi que `npx` et `bunx`) sont autorisés dans tout le
dépôt et s'appellent par leur nom, via le `PATH`, sans chemin absolu.

- **Scripts** : `pnpm run`, `npm run` et `bun run` sont acceptés. Les interdits
  (builds locaux, `db:push`, `fix`) valent pour les trois.
- **Dépendances** : installer, ajouter ou retirer un paquet avec `pnpm`
  uniquement. `pnpm-lock.yaml` fait foi ; ne pas créer de `package-lock.json`
  ni de `bun.lock`.
- **Commande introuvable** : son dossier doit être dans le `PATH` des shells non
  interactifs. `.bashrc` s'arrête souvent avant la fin dans ce cas.

### Référence des scripts

```bash
# Développement (lourd : à arrêter avant une vérification)
pnpm dev

# Base de données
pnpm db:generate # drizzle-kit generate
pnpm db:check    # cohérence des migrations (exige POSTGRES_URL, même factice)
pnpm db:migrate  # ÉCRIT dans la base ciblée : demande explicite requise
pnpm db:push     # INTERDIT : contourne les migrations versionnées

# Générateurs autorisés en local (ce ne sont pas des builds)
node scripts/build-vibe-css.mjs      # components/vibe/vibe.css
node scripts/build-vibe-routes.mjs   # pages app/(chat)/vibe/**
node scripts/build-site-css.mjs      # components/site/site.css

# Réservés à la CI
pnpm build         # build complet
```

> **Ne pas lancer `pnpm fix`** : il réécrit **tout** le dépôt, y compris
> `*.sql` et `*.md`. Utiliser Biome avec `--write` sur les seuls fichiers
> modifiés.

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
- **Contenu & assets uniques**: le Markdown/JSON éditorial du Site vit dans
  `lib/content/site/` (news, changelogs, fiches modèles) et la documentation
  dans `lib/content/documentation/` (tracés via `outputFileTracingIncludes`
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
> l'unique application de bureau. mAI
> Desktop n'embarque que le binaire CLI `mai` (`Resources/cli`) et conserve
> `local-runtime-view.ts`. La page `/site/downloads` ne référence que mAI
> Desktop. Dans `.github/workflows/build.yml`, le job `publish` publie les
> releases stables sur `main` (et tags `v*` sans `-`) et les pré-releases
> **bêta** sur `canary` (et tags `v*-*`).

## 8.5 Économie des ressources (RAM et charge)

L'hôte mAI fait tourner plusieurs applications dans la même page. Leurs
ressources restent, elles : animations, lecteurs audio, sockets temps réel et
rafraîchissements périodiques. Deux mécanismes les maîtrisent, et ils ne se
doublent pas.

| Mécanisme | Fichier | Rôle |
|---|---|---|
| **Noyau de chat chargé à la demande** | `components/chat/chat-host.tsx` | Le noyau (`streamdown`, `shiki`, `mermaid`, `codemirror`, le compositeur) n'est téléchargé que sur `/` et `/chat/*`. Les autres routes du groupe ne le chargent pas. |
| **Mode économie** | `lib/resources/economy.tsx` | Un signal unique — animations coupées (`MotionConfig` + `data-economy` sur `<html>`), son et temps réel suspendus. Actif si l'onglet est caché, si une activité lourde tourne, ou si l'utilisateur l'a demandé. |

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
- **Seule la progression du compte est persistée** : `QuizzlyProfile`,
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
  `profiles.display_name` (Vibe).

## 8.7 Déploiements Preview (Vercel & Cloudflare Workers)

Le dépôt est configuré pour se déployer **simultanément** sur **Vercel**
(Fluid Compute) et sur **Cloudflare Workers** (`@opennextjs/cloudflare`, nom de
Worker `mai`), notamment en **Preview** sur la branche `canary`. Les migrations
de base de données restent exécutées une seule fois hors du build Cloudflare.

| Cible | Configuration | Build (CI) | Déploiement Preview (`canary`) | Déploiement Production (`main`) |
|---|---|---|---|---|
| **Vercel** | `vercel.json`, `next.config.ts` (`cacheComponents: true`) | `pnpm run build` | Automatique sur push/PR (`VERCEL_ENV=preview`) | Automatique sur `main` |
| **Cloudflare Workers** | `wrangler.jsonc`, `open-next.config.ts`, `scripts/build-cloudflare.mjs` | `pnpm run build:cf` | `pnpm exec wrangler preview` | `pnpm exec wrangler deploy` |

Règles et invariants des déploiements Preview :

- **Isolation stricte des cibles dans `next.config.ts`** : les adaptations
  Cloudflare sont conditionnées par `isCloudflareTarget` (`BUILD_TARGET=cloudflare`,
  `WORKERS_CI=1` ou `CF_PAGES=1`) afin de ne jamais altérer le flux Vercel :
  `cacheComponents: !isCloudflareTarget` (associé à `experimental.useCache: true`
  sur Cloudflare pour contourner les blocages `workerd` de l'ordonnanceur
  `createAtomicTimerGroup` / `fast-set-immediate`), `images.unoptimized: true`,
  exclusion des binaires/modules Node non supportés via `cf-disabled-stub.ts`,
  et `experimental.serverActions.allowedOrigins` couvrant les origines preview.
- **Découpage du bundle Worker (`scripts/build-cloudflare.mjs`)** : le script
  masque temporairement `export const instant = false;` dans `app/` pendant le
  build Cloudflare (puis restaure à l'octet près), puis découpe la sortie
  OpenNext en deux modules ESM dans `.open-next/cf-dist/` : `worker.js`
  (point d'entrée léger + `proxy.ts`, évalué seul au démarrage) et
  `server-handler.mjs` (gestionnaire Next.js chargé paresseusement dans
  `fetch()`), avec `no_bundle: true`, `find_additional_modules: true`,
  `keep_names: false` et `upload_source_maps: false` dans `wrangler.jsonc`.
- **Plafond de variables Cloudflare Workers Free** : la limite est de **64
  variables + secrets cumulés** par Worker (`previews.vars` dans
  `wrangler.jsonc` en déclare 2 : `CLOUDFLARE` et `MAI_DEPLOY_ENV`, laissant
  **62** emplacements côté tableau de bord). Modifier la *Base des
  prévisualisations* ne met pas à jour une prévisualisation existante : pour
  réinitialiser une prévisualisation figée, exécuter ponctuellement
  `(pnpm exec wrangler preview delete --skip-confirmation || true) && pnpm exec wrangler preview`,
  puis revenir à `pnpm exec wrangler preview`.
- **Connexion et OAuth2 sur Preview Cloudflare** :
  - `lib/auth/server/login.ts` et `lib/auth/verification.ts` utilisent le
    pilote HTTP serverless sur Cloudflare, et `lib/db/queries/connection.ts`
    désactive `channel_binding` pour les connexions `postgres` sur
    `cloudflare:sockets`.
  - L'authentification OAuth2 (`lib/auth/oauth/config.ts`) active chaque
    fournisseur uniquement si `AUTH_<PROVIDER>_CLIENT_ID` et
    `AUTH_<PROVIDER>_CLIENT_SECRET` sont présents (plus `MCP_ENCRYPTION_KEY`)
    et si l'URL de retour preview `/api/auth/oauth/<provider>/callback` est
    autorisée chez le fournisseur. En l'absence de Redis TCP sur Cloudflare,
    `lib/auth/oauth/state.ts` bascule sur un cookie HttpOnly scellé AES-256-GCM
    + HMAC (`v: 2`) avec garde anti-rejeu bornée, et `lib/plugins/core/oauth-state.ts`
    autorise les origines `https://*.workers.dev` / `https://*.pages.dev`
    uniquement en mode preview Cloudflare (`isCloudflarePreview()`), ou la liste
    stricte `MAI_OAUTH_PREVIEW_ALLOWED_ORIGINS` si elle est définie.
- **Vérification locale** : aucun build local (`pnpm build`, `pnpm run build:cf`)
  ne doit être lancé sur le poste ; valider uniquement par `bun verify` (§ 8.0)
  et laisser la CI / Cloudflare Workers Builds compiler.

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

## 10. Sobriété des appels, mise en cache et économie du Fluid CPU Vercel

L'application s'exécute sur **Vercel Fluid Compute** (`"fluid": true` dans
`vercel.json`), où le temps d'attente I/O (requêtes réseau, base de données,
flux LLM) est mutualisé mais où chaque milliseconde de **CPU actif** (calcul
JS synchrone, sérialisation, parsing disque/JSON, rendu SSR dynamique inutile,
boucles de polling) est directement consommée et facturée.

Règles impératives pour économiser le Fluid CPU :

1. **Interception minimale dans `proxy.ts`** : exempter les assets statiques
   dans `config.matcher` ainsi que `/ping`, BotID (`x-is-human: false`),
   `/api/cron/*`, `/api/app-version` et `/api/health`. Ne jamais déclencher de
   fetch réseau externe sur chemin chaud ; utiliser une CSP statique minimale
   sur `/api/*` sans génération de nonce CSPRNG par requête API.
2. **Isoler les pages cachables hors layouts dynamiques** : toute page publique
   ou éditoriale (`/site/**`) vit hors des layouts appelant `connection()` ou
   `cookies()`. Utiliser `"use cache"` (`cacheLife`, `cacheTag`) avec
   invalidation explicite (`POST /api/admin/cache/revalidate`) plutôt qu'un SSR
   dynamique par visite.
3. **Déporter les calculs lourds hors du runtime JS** :
   - Préférer le filtrage, tri, agrégation et pagination directement côté base
     de données plutôt que de charger des collections entières en mémoire Node.
   - Servir les médias volumineux et manifestes précompilés (audio, pochettes,
     icônes) depuis `public/` et le CDN statique avec un `Cache-Control` long,
     sans les tracer dans `outputFileTracingIncludes` ni les relire depuis une
     route API.
4. **Propager l'annulation (`supportsCancellation: true`)** : déclarer
   `supportsCancellation: true` dans `vercel.json` pour les routes longues ou
   en streaming et transmettre `request.signal` aux appels amont afin de libérer
   immédiatement le CPU actif dès qu'un client interrompt ou ferme sa requête.
5. **Éviter tout travail synchrone répété par requête** :
   - Mettre en cache en mémoire de processus les lectures de fichiers immuables
     (`lib/content/**`, catalogues, manifestes) — jamais de `fs.readdirSync` ni
     de re-parsing Markdown/JSON à chaque appel.
   - Borner la taille de tout corps entrant (`readBoundedJsonBody` /
     `readBoundedBody`) avant parsing JSON ou validation Zod.
   - `DB_RUNTIME_DDL_REPAIR` reste absent en production (zéro DDL au runtime).
6. **Temps réel & polling strictement bornés** : le flux SSE Vibe applique un
   repli progressif (1 s → 5 s → 15 s) et se ferme au bout de 5 min
   (`stream_end`) ; les indicateurs éphémères (`dm_typing`) ne sont jamais
   persistés. Côté client, tout polling utilise `usePageVisible()` +
   `useIdle(600_000)` (aucun appel quand l'onglet est masqué ou l'utilisateur
   inactif ≥ 10 min ; pause complète si `RealtimeService.isConnected`). Ne
   jamais créer de `setInterval` ni de boucle active d'attente côté serveur.
7. **Un seul CRON périodique** : `cron-hourly.yml` regroupe tous les ticks en un
   réveil par heure. Ne pas augmenter sa cadence ni ajouter d'autre planificateur.
   Les échéances exactes passent par le mécanisme événementiel
   (`lib/cron/schedule.ts`, `CRON_EVENT_DRIVEN=on`).
8. **Sessions et caches publics** : `getMaiUser()` / `resolveSessionIdentity()`
   valident les JWT HS256 localement et vérifient la révocation ainsi que l'état
   du compte avec un cache local de 60 s (`ACCOUNT_STATE_TTL_MS = 60_000`). Les
   mutations de compte (`bumpAccountTokenVersion`, connexion, inscription,
   blocage) invalident immédiatement le cache partagé. `getMaiUserStrict()` /
   `requireSensitiveUser()` restent stricts. Les catalogues publics (`models`,
   `changelog`, `plugins`) utilisent `"use cache"` (`cacheLife("hours")`,
   `cacheTag`) avec invalidation via `POST /api/admin/cache/revalidate`.
9. **Outils IA légers et bornés** : tout outil IA natif déterministe doit
   borner la taille de ses entrées, éviter les regex catastrophiques
   (`checkRegexPatternSafety`) et s'exécuter en quelques millisecondes sans
   bloquer la boucle d'événements.

## 11. Invariants de sécurité au déploiement

Trois hypothèses sont portées par le code mais décidées au déploiement. Les
casser ne produit aucune erreur visible : les limites de sécurité se relâchent
ou les sessions cessent d'être révocables.

### 11.1 Résolution d'adresse client : `TRUSTED_PROXY_COUNT`

`getClientIp` (`lib/net/client-ip.ts`) ne lit **jamais** la première entrée de
`x-forwarded-for` : elle est entièrement contrôlée par le client. Il lit la
k-ième en partant de la fin, `k = TRUSTED_PROXY_COUNT` (voir
`docs/private/OPERATIONS.md`).

- Le décalage est **fail-closed** : en-tête dont une entrée n'est pas une IP
  valide, ou liste plus courte que `k` ⇒ repli sur `x-real-ip`, puis
  `unknown` (un seau commun, jamais une adresse contrôlée par le client).
- Vérifier la valeur après tout changement de routage réseau : un compteur trop
  petit fait partager un seau à tous les clients ; un compteur trop grand lit
  une entrée forgée.

### 11.2 Unicité des identités

`users` porte **`UNIQUE (lower(email))`** et **`UNIQUE (lower(username))`**.
Elles ne sont pas dans `lib/db/schema.ts` (table non versionnée par Drizzle) :
elles vivent dans une migration manuelle. Sans elles, une adresse libérée puis
réattribuée rouvre conversations, projets, fichiers et quotas de l'ancien
titulaire. Toute inscription doit en outre traiter `23505` (violation d'unicité)
comme un refus métier, jamais comme un 500 : le contrôle préalable n'est qu'un
confort, la contrainte est l'arbitre.

### 11.3 Cache distribué obligatoire en production

La révocation de session distribuée (`auth:revoked:*`) et la limitation de débit
partagée s'appuient sur `REDIS_URL`. Sans cette variable en production :

- le chemin rapide HS256 de `resolveMaiSession` ne consulte aucune liste de
  révocation distribuée — un jeton révoqué reste accepté sur les autres
  instances jusqu'à son expiration ;
- les compteurs de sécurité se replient sur la mémoire locale de chaque instance.

Son absence est un **défaut de déploiement**, pas un mode dégradé acceptable.

### 11.4 Fichiers `.env` et bypass cron local

Les fichiers `.env` / `.env.local` portent `DATABASE_URL`,
`MCP_ENCRYPTION_KEY`, `CRON_SECRET` et les clés des services configurés. Ils
doivent être en **`600`** :

```bash
chmod 600 .env .env.local
```

`pnpm dev` avertit si un `.env*` du dépôt est lisible par le groupe ou les
autres utilisateurs (`lib/security/env-permissions.ts`, testé). Sur un poste
partagé, considérer les secrets comme exposés et les **faire tourner**.

Les routes `app/api/cron/**` sont **fail-closed** (`lib/security/cron-auth.ts`) :
un `CRON_SECRET` configuré est la seule autorité ; sans lui, tout environnement
déployé refuse. Le bypass local exige **deux** conditions (voir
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
fautive. Avant toute suppression : `pnpm why <paquet>`, puis `bun verify`
(§ 8.0). Ne jamais monter une dépendance directe bêta « pour
nettoyer » : le build casse sans que l'audit y voie un rapport.

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
