# mAI Web — application et API

Cette section documente l'application Next.js principale (`app/`, `components/`,
`lib/`, `hooks/`), les modes Chat, Agent et Plan, mAI Tools, le moteur d'Agent,
les routes API et les données PostgreSQL Neon.

## Guides

| Sujet | Document |
| --- | --- |
| Règles impératives du domaine | [AGENTS.md](AGENTS.md) |
| Architecture Next.js Full-Stack, Neon & Providers | [ARCHITECTURE.md](ARCHITECTURE.md) |
| Exécution de l'Agent (boucle, outils, approbations) | [AGENT_ENGINE.md](AGENT_ENGINE.md) |
| mAI Tools — applications, permissions, Applications de la communauté | [MAI_TOOLS.md](MAI_TOOLS.md) |
| API publique pour agents externes | [AI_AGENTS_API.md](AI_AGENTS_API.md) |
| Connecteurs OAuth (Google, GitHub), portées, jetons | [INTEGRATIONS.md](INTEGRATIONS.md) |
| Schéma, migrations, runner | [DATABASE.md](DATABASE.md) |
| En-têtes, CSP, secrets, garde-fous | [SECURITY.md](SECURITY.md) |
| Plugins et sources de recherche | [PLUGINS.md](PLUGINS.md) |
| Assertions tenues, testées | [VALIDATION_MATRIX.md](VALIDATION_MATRIX.md) |
| May (assistante continue, voix, partages, planning) | [MAY.md](MAY.md) |
| Ordinateur cloud de May & contrôle en direct | [MAY_COMPUTER.md](MAY_COMPUTER.md) |

## Architecture et ticks CRON

Les routes sous `app/(chat)/api/**` et `app/api/**` s'appuient directement sur
Neon PostgreSQL, Redis et les fournisseurs IA (OpenRouter, Comet, etc.).

Les ticks `app/api/cron/**` (`/api/cron/agent`, `/api/cron/planning`,
`/api/cron/vibe`, `/api/cron/notifications`, `/api/cron/quizzly`, `/api/cron/may`)
sont gardés par un bail commun (table `cron_ticks`). Le déclenchement de
production s'appuie sur le point d'entrée horaire consolidé
`/api/cron/hourly` (`.github/workflows/cron-hourly.yml`), sur QStash en mode
événementiel (`lib/cron/schedule.ts`, `CRON_EVENT_DRIVEN=on`) ou sur exécution
manuelle via `scripts/cron/run-tick.mjs`.

## Démarrer

Installation, variables d'environnement et commandes sont dans le
[README racine](../../README.md). Le plus fréquent des échecs de déploiement
n'est pas du code : `MCP_ENCRYPTION_KEY` absente de l'environnement Vercel laisse
le coffre de secrets inutilisable.
