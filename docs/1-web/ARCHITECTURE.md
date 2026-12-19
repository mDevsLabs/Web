# Architecture globale de mAI Web — Refonte & Migration

mAI Web est conçu autour d'une architecture full-stack Next.js unifiée, directement connectée à PostgreSQL Neon, aux fournisseurs IA externes et orchestrée via GitHub Actions.

```mermaid
flowchart TD
    Client["Client Navigateur (React 19)"]

    subgraph "Application Next.js 16 (Full-Stack sur Vercel)"
        Proxy["proxy.ts (Interception & Auth Liveness)"]
        AppRouter["App Router (app/(chat)/*)"]
        ServerActions["Server Actions & Server-Only Modules"]
        UsageEngine["Moteur d'Usage en % (lib/plans/usage-engine.ts)"]
        Drizzle["Drizzle ORM"]
        DirectAI["Fournisseurs IA (OpenRouter, Comet, Deepgram...)"]
    end

    subgraph "Stockage & Base de données"
        NeonDB[("PostgreSQL Neon (Multi-tenant & Auth OTP)")]
        RedisCache[("Upstash / Redis (Rate-limits & Streams)")]
        Z1Storage[("Z1 Storage / S3 (Médias & Fichiers)")]
    end

    subgraph "Planification & Automatisation"
        GHA["GitHub Actions (build, audits — aucun cron planifié)"]
    end

    Client --> Proxy
    Proxy --> AppRouter
    AppRouter --> ServerActions
    ServerActions --> UsageEngine
    ServerActions --> Drizzle
    Drizzle --> NeonDB
    ServerActions --> RedisCache
    ServerActions --> Z1Storage
    ServerActions --> DirectAI
    GHA -->|CRON_SECRET / APP_URL| AppRouter
```

---

## 1. Rôle de l'Application Next.js 16 (Full-Stack)

L'application Next.js gère :
- **Le rendu de l'interface utilisateur** (React 19, streaming React Server Components).
- **L'authentification et sessions sécurisées sur Neon** : Codes OTP de vérification par email (`verification_codes`), révocation de jetons (`token_blacklist`), session utilisateur vérifiée directement en base de données.
- **La persistance des données utilisateur** : Conversations, messages, artefacts, configurations d'agents, préférences via PostgreSQL Neon et Drizzle ORM.
- **Le moteur d'usage en pourcentage** (`lib/plans/usage-engine.ts`) : Calcul normalisé par forfait (Free: 100, Plus: 200, Pro: 400, Max: 1 000 unités), réinitialisé le lundi à 00:00 UTC, remplaçant l'affichage brut des tokens par message.
- **L'intégration directe des modèles IA** : Les requêtes s'adressent directement aux fournisseurs IA (OpenRouter pour LLM et GPT-6, Comet API pour les images). Les alias souverains mAI (mAI-2.5 Opal, Apex, Omni) sont résolus vers leurs backends respectifs (`openai/gpt-6.1-sol`, `openai/gpt-6.1-terra`, `openai/gpt-6-luna`) avec injection du prompt d'identité souverain.

---

## 2. Planification GitHub Actions & CRON

- **Aucun workflow planifié ne réveille Neon** : `cron-master.yml` et les `cron-*.yml` ont été supprimés (offre gratuite Neon : 100 CU-hours/mois). Les ticks `app/api/cron/**` sont déclenchés via Upstash QStash (`CRON_EVENT_DRIVEN=on`) ou manuellement via `workflow_dispatch`.
- **Maintenance du catalogue** : Exécution manuelle via `pnpm models:update` (`scripts/updateModels.ts`) ou `bun admin` (`scripts/admin.ts`).

---

## 3. Modes de travail & Runtimes mAI 1.0.0

- **Trois modes de travail unifiés** : **Chat** (`lib/chat/stream.ts`), **Agent** (`lib/agent/runtime.ts`), et **Plan** (`app/(chat)/api/plan/route.ts`, strictement lecture seule côté serveur via `lib/plan/read-only-policy.ts`). Le mode d'une conversation (`Chat.mode`) est fixe ; le bouton « Exécuter ce plan dans Agent » crée une conversation enfant liée (`Chat.parentChatId`) avec le plan Markdown structuré injecté.
- **Deux runtimes distincts** :
  - **Web — Cloud Runtime** : exécution sans VM ni conteneur distant, uniquement via APIs externes, outils natifs, MCP distants et apps `mAI Tools` (plus Pyodide navigateur en Chat et Agent Cloud, exclu en Plan). Agent Cloud exige un forfait payant (`Plus+`), Plan Cloud est ouvert dès `Free`.
  - **Desktop — Local Runtime** : l'enveloppe Electron (`apps/desktop`) embarque l'interface SolidJS `apps/code/packages/app` en `WebContentsView` (`local-runtime-view.ts`) reliée au daemon local `mai serve` (SQLite local, PTY, Git/worktree, LSP). Agent et Plan locaux sont ouverts dès `Free` avec les modèles gratuits et le quota hebdomadaire partagé (`weekly_usage`).
- **Espaces principaux** : `mAI`, `Vibe`, `BlackWorld` (route `/blackline`), `Quizzly`, plus l'accès dédié **mAI Tools** (`/tools`) et le lien discret vers le **Site** officiel (`/site`). Les anciennes routes `/coder` et `/code` redirigent vers `/?mode=agent&source=code`, `/settings?tab=applications` vers `/tools`.

## 4. Communication sécurisée et isolation

- **Validation des URLs amont (`safe-fetch.ts`)** : Toute requête sortante vers un domaine externe valide l'adresse IP de destination pour bloquer les attaques SSRF (Server-Side Request Forgery) sur les adresses privées (`127.0.0.1`, `169.254.169.254`, `10.0.0.0/8`...).
- **Secrets MCP, intégrations et mAI Tools isolés** : Les secrets sont chiffrés en AES-256-GCM sous `MCP_ENCRYPTION_KEY` avec dérivation HKDF par contexte (`mcpSecretContext`, `integrationSecretContext`, `appInstallationSecretContext` pour l'installateur B, `appAuthorSecretContext` pour l'auteur A).
- **Système central mAI Tools** : Voir [`docs/1-web/MAI_TOOLS.md`](./MAI_TOOLS.md).
