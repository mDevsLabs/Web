# Directives & Règles pour Agents IA — mAI Web (`1-web`)

Ce document contient les règles fondamentales et les consignes d'architecture à respecter impérativement lors du développement sur l'application principale **mAI Web** (`app/`, `components/`, `lib/`, `hooks/`).

---

## 1. Architecture Next.js Full-Stack

Le dépôt exécute une application **Next.js 16** unifiée (`app/`, `components/`, `lib/`, `hooks/`):
- Compilée par `next build`.
- Typecheckée strictement par `tsconfig.json`.
- Connectée directement à PostgreSQL (Neon) via Drizzle ORM et `@neondatabase/serverless`.

> [!IMPORTANT]
> Les routes sous `app/(chat)/api/**/route.ts` et `app/api/**/route.ts` sont servies directement par Next.js sur Neon et les fournisseurs IA configurés, et normalisent les erreurs avec `lib/api/error-response.ts`.

---

## 2. Stack technique & Conventions

| Composant | Technologie retenue | Règles impératives |
|---|---|---|
| **Framework** | Next **16.3.8** (App Router, React 19.3) | `params` et `searchParams` sont des **Promises** (`await params`). Tout handler de page doit être `async`. |
| **Interception** | `proxy.ts` | **Pas** de `middleware.ts` (renommé en `proxy.ts` sous Next 16). |
| **Styles** | Tailwind CSS **v4 CSS-first** | **Aucun** `tailwind.config.js`. Variables CSS dans `:root` et `.dark`, exposées via `@theme inline` dans `app/globals.css`. |
| **Design** | Système achromatique | Seuls 4 accents autorisés: `text-success`, `bg-warning/10`, `ring-info/20`, `text-destructive`. **Jamais** de couleurs arbitraires (`emerald-500`, `amber-600`...). |
| **Primitives** | `@utility` dans `globals.css` | Utiliser `surface-card`, `surface-muted`, `chip` (état actif via `data-active`), `field-input`. |
| **Base de données**| Drizzle ORM + PostgreSQL (Neon) | Schéma unique `lib/db/schema.ts`. Migrations strictes et idempotentes dans `lib/db/migrations/`. |
| **Lint / Format** | **Biome** (via `ultracite`) | **Ni ESLint ni Prettier**. Ne pas toucher aux dossiers exclus (`components/ui`, `components/vibe/vibe.css`...). |
| **Tests** | Vitest (unit) + Playwright (e2e) | `pnpm test:unit` doit passer avant toute finalisation. |

---

## 3. Base de données & Migrations

- **Zéro DDL au runtime**: `DB_RUNTIME_DDL_REPAIR="false"` par défaut. Toute colonne ajoutée à `lib/db/schema.ts` exige impérativement une migration SQL.
- **Règle du commit atomique**: Un nouveau fichier `lib/db/migrations/NNNN_nom.sql` doit **toujours** être accompagné de sa mise à jour dans `lib/db/migrations/meta/_journal.json` dans le même commit.
- **Idempotence obligatoire**: Toujours utiliser `IF NOT EXISTS`, `IF EXISTS`, `ON CONFLICT DO NOTHING`.
- **Pas de `DROP COLUMN`**: Les migrations sont additives uniquement.

---

## 4. Session & Authentification

- **Le cookie n'est pas la session**: `getMaiUser` (`lib/auth/session.ts`) est la seule autorité. La signature HS256 locale valide la structure du jeton et l'état de révocation est contrôlé via Redis et PostgreSQL Neon (`users.token_version`, `token_blacklist`). Le proxy contrôle la fraîcheur et la signature HS256 via `lib/auth/token-liveness.ts` et `lib/auth/token-signature.ts`.
- **Secret requis**: `MAI_JWT_SECRET` doit être configuré sur chaque environnement ; sans clé valide, aucune signature n'est acceptée en chemin rapide.

---

## 5. Forfaits et Quotas

Règles complètes et tableau des forfaits: **AGENTS.md §5** (racine). Ce qui est
spécifique au domaine `1-web`:

- Quatre forfaits canoniques: `free` (0) < `plus` (1) < `pro` (2) < `max` (3). Le vocabulaire et les gardes de comparaison vivent dans `lib/auth/plan.ts`.
- Un tier inconnu retombe toujours par sécurité sur `free`. Le mapper est `normalizeTierKey`, qui vit dans **`lib/plans/tier-limits.ts`** et non dans `plan.ts`.
- Les quotas sont décidés par le serveur (`lib/plans/tier-limits.ts`, et `lib/vibe/server/api/backend/config.ts` pour Vibe). L'interface ne fait que refléter les limites renvoyées par l'API.
- **Deux régimes distincts, à ne pas confondre**:
  - **Paywall** (interdiction au Free): mode Agent du chat (`lib/agent/gate.ts`), commandes personnalisées (`app/(chat)/api/commands/**`).
  - **Quota** (ouvert à tous, borné par forfait): **bots** `/agents` — 8 en Free, 15 Plus, 25 Pro, illimité Max.
- « Espace Agent» est une expression ambiguë: elle désignait à la fois le mode Agent du chat et la page des bots. Écrire le nom de la route ou du module, jamais l'expression.
- Pour une fonction ouverte à tous les forfaits mais bornée par quota, la garde est `requireAuthenticatedTier()` (`lib/auth/plan-guard.ts`): `tierAtLeast` est typé `PaidTier` et ne peut pas exprimer un seuil « free».

---

## 6. Commandes usuelles

Aucun build en local : `pnpm build` est réservé à la CI. Les commandes lourdes
passent une par une par `run2g` (2 Go de RAM max) : voir `AGENTS.md` racine, § 8.0.

```bash
pnpm dev # Démarre le serveur Next.js en développement
pnpm check # Vérification de lint et formatage (Biome / ultracite)
pnpm typecheck # Vérification des types TypeScript (tsc --noEmit)
pnpm test:unit # Exécution des tests unitaires Vitest
pnpm db:generate # Génère les fichiers de migration Drizzle
pnpm db:migrate # Applique les migrations en base
```

## 7. Modules CLI

Les scripts CLI de `scripts/` (`admin*.ts`, `updateModels.ts`, etc.) disposent de leurs propres utilitaires et s'exécutent via `tsx`.
