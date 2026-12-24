# Architecture globale de mAI Web

mAI Web repose sur une architecture applicative unifiée assurant le rendu de
l'interface, l'authentification, la persistance des espaces utilisateurs,
l'orchestration des modèles d'IA et les tâches planifiées.

```mermaid
flowchart TD
    Client["Client Navigateur (React 19)"]

    subgraph "Application Web unifiée"
        Proxy["proxy.ts (Interception et contrôle de session)"]
        AppRouter["App Router (app/(chat)/*)"]
        ServerActions["Actions et modules serveur"]
        UsageEngine["Moteur d'usage et quotas (lib/plans/)"]
        DataLayer["Couche d'accès aux données (lib/db/)"]
        ModelGateway["Passerelle modèles IA (lib/ai/)"]
    end

    subgraph "Services de persistance et médias"
        DataStore[("Stockage applicatif persistant")]
        RateLimit[("Limitation de débit et flux")]
        MediaStorage[("Stockage sécurisé des pièces jointes")]
    end

    Client --> Proxy
    Proxy --> AppRouter
    AppRouter --> ServerActions
    ServerActions --> UsageEngine
    ServerActions --> DataLayer
    DataLayer --> DataStore
    ServerActions --> RateLimit
    ServerActions --> MediaStorage
    ServerActions --> ModelGateway
```

---

## 1. Rôle de l'application Web

L'application Web gère :
- **Le rendu de l'interface utilisateur** (React 19, streaming et composants serveur).
- **L'authentification et les sessions sécurisées** : codes de vérification par e-mail, double authentification et révocation des jetons.
- **La persistance des données utilisateur** : conversations, messages, artefacts, configurations d'agents et préférences.
- **Les quotas et le suivi d'usage** (`lib/plans/tier-limits.ts`, `lib/plans/usage-engine.ts`) : quotas hebdomadaires par forfait (Free, Plus, Pro, Max), réinitialisés le lundi à 00:00 UTC.
- **L'intégration des modèles IA** : les alias de la famille mAI-3 (`mai-3-opal`, `mai-3-apex`, `mai-3-omni`, déclinaisons open source) et mAI-2.5 sont résolus côté serveur via `lib/ai/providers.ts` avec injection du prompt d'identité (`lib/ai/mai-identity.ts`).
- **La voix locale et l'audio** : détection d'activité vocale et synthèse vocale (`lib/voice/`, `components/voice/`, `public/voice/`), sans exposer de secret au client.
- **Les 7 outils internes enrichis** : `calculator`, `convert-units`, `date-time`, `fetch-rss`, `search-workspace`, `suggest-followups` et `text-stats` sous `lib/agent/tools/internal/`.

---

## 2. Planification et maintenance

- **Ordonnancement consolidé** : les ticks déclarés dans `lib/cron/ticks.ts` sont exécutés de façon coordonnée avec verrouillage idempotent (`cron_ticks`) et déclenchement manuel possible via `scripts/cron/run-tick.mjs`.
- **Maintenance du catalogue** : synchronisation manuelle via `pnpm models:update` (`scripts/updateModels.ts`) ou `pnpm admin` (`scripts/admin.ts`).

---

## 3. Modes de travail et environnements mAI 1.0.0

- **Quatre modes de travail unifiés** : **Chat** (`lib/chat/stream.ts`), **Agent** (`lib/agent/runtime.ts`), **Plan** (`app/(chat)/api/plan/route.ts`, strictement en lecture seule côté serveur via `lib/plan/read-only-policy.ts`) et **May** (`lib/may/`, assistante continue réservée aux forfaits payants avec contrôle en direct). Le mode d'une conversation (`Chat.mode`) est fixe ; le bouton « Exécuter ce plan dans Agent » crée une conversation enfant liée (`Chat.parentChatId`) avec le plan Markdown structuré injecté.
- **Deux environnements d'exécution** :
  - **Web — Cloud** : exécution des outils natifs, connecteurs, serveurs MCP distants, applications `mAI Tools` et contrôle à distance d'un appareil mAICLI connecté. Agent et Plan exigent un forfait payant (`Plus+`) ; seul le mode `Chat` est ouvert au forfait `Free`.
  - **Desktop — Local** : application de bureau (`apps/desktop`) embarquant le runtime local sous quota hebdomadaire partagé.
- **Espaces principaux** : `mAI`, `Vibe`, `Quizzly`, plus l'accès dédié **Tools** (`/tools`) et le lien discret vers le **Site** officiel (`/site`). `mAI Code` et `mAI CLI` ne sont plus présents dans le panneau des applications Web.

## 4. Communication sécurisée et isolation

- **Validation des URL sortantes (`safe-fetch.ts`)** : toute requête vers un domaine externe valide l'adresse de destination afin de bloquer les accès aux réseaux privés (protection anti-SSRF).
- **Secrets isolés** : les secrets des serveurs MCP, intégrations et applications mAI Tools sont chiffrés au repos avec dérivation par contexte (`mcpSecretContext`, `integrationSecretContext`, `appInstallationSecretContext`, `appAuthorSecretContext`).
- **Système central mAI Tools** : voir [`docs/1-web/MAI_TOOLS.md`](./MAI_TOOLS.md).
