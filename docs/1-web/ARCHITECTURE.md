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
        GHA["GitHub Actions (build, audits, cron-hourly.yml)"]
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
- **L'intégration directe des modèles IA** : Les requêtes s'adressent directement aux fournisseurs IA (OpenRouter pour les LLM, Comet API pour les images). Les alias souverains mAI-3 (`mai-3-opal`, `mai-3-apex`, `mai-3-omni`) et mAI-2.5 sont résolus côté serveur via `lib/ai/providers.ts` avec injection du prompt d'identité souverain (`lib/ai/mai-identity.ts`).
- **La voix locale et l'audio** : Détection d'activité vocale (Silero VAD) et worker de synthèse vocale (`lib/voice/`, `components/voice/`, `public/voice/`), sans exposer de clé fournisseur au client.
- **Les 7 outils internes enrichis** : `calculator`, `convert-units`, `date-time`, `fetch-rss`, `search-workspace`, `suggest-followups` et `text-stats` sous `lib/agent/tools/internal/`.

---

## 2. Planification GitHub Actions & CRON

- **Ordonnancement consolidé** : Le workflow `.github/workflows/cron-hourly.yml` appelle `/api/cron/hourly`, en complément du mode événementiel Upstash QStash (`CRON_EVENT_DRIVEN=on`) et du déclenchement manuel `scripts/cron/run-tick.mjs` (voir le bail commun `cron_ticks`).
- **Maintenance du catalogue** : Exécution manuelle via `pnpm models:update` (`scripts/updateModels.ts`) ou `bun admin` (`scripts/admin.ts`).

---

## 3. Modes de travail & Runtimes mAI 1.0.0

- **Quatre modes de travail unifiés** : **Chat** (`lib/chat/stream.ts`), **Agent** (`lib/agent/runtime.ts`), **Plan** (`app/(chat)/api/plan/route.ts`, strictement lecture seule côté serveur via `lib/plan/read-only-policy.ts`) et **May** (`lib/may/`, assistante continue réservée aux forfaits payants avec ordinateur cloud et contrôle live). Le mode d'une conversation (`Chat.mode`) est fixe ; le bouton « Exécuter ce plan dans Agent » crée une conversation enfant liée (`Chat.parentChatId`) avec le plan Markdown structuré injecté.
- **Deux runtimes distincts** :
  - **Web — Cloud Runtime** : exécution sans VM ni conteneur distant pour Chat/Agent/Plan, uniquement via APIs externes, outils natifs, MCP distants et apps `mAI Tools` (plus Pyodide navigateur en Chat et Agent Cloud, exclu en Plan). Agent et Plan exigent un forfait payant (`Plus+`) ; seul le mode `Chat` est ouvert au forfait `Free`.
  - **Desktop — Local Runtime** : enveloppe Electron (`apps/desktop`) permettant l'exécution locale sous quota hebdomadaire partagé (`weekly_usage`).
- **Espaces principaux** : `mAI`, `Vibe`, `BlackWorld` (route `/blackline`), `Quizzly`, plus l'accès dédié **Tools** (`/tools`) et le lien discret vers le **Site** officiel (`/site`). `mAI Code` et `mAI CLI` ne sont plus présents dans le panneau des applications Web.

## 4. Communication sécurisée et isolation

- **Validation des URLs amont (`safe-fetch.ts`)** : Toute requête sortante vers un domaine externe valide l'adresse IP de destination pour bloquer les attaques SSRF (Server-Side Request Forgery) sur les adresses privées (`127.0.0.1`, `169.254.169.254`, `10.0.0.0/8`...).
- **Secrets MCP, intégrations et mAI Tools isolés** : Les secrets sont chiffrés en AES-256-GCM sous `MCP_ENCRYPTION_KEY` avec dérivation HKDF par contexte (`mcpSecretContext`, `integrationSecretContext`, `appInstallationSecretContext` pour l'installateur B, `appAuthorSecretContext` pour l'auteur A).
- **Système central mAI Tools** : Voir [`docs/1-web/MAI_TOOLS.md`](./MAI_TOOLS.md).
