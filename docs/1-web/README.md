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
| mAI Tools — applications, permissions, Community Apps | [MAI_TOOLS.md](MAI_TOOLS.md) |
| API publique pour agents externes | [AI_AGENTS_API.md](AI_AGENTS_API.md) |
| Connecteurs OAuth (Google, GitHub), portées, jetons | [INTEGRATIONS.md](INTEGRATIONS.md) |
| Schéma, migrations, runner | [DATABASE.md](DATABASE.md) |
| En-têtes, CSP, secrets, garde-fous | [SECURITY.md](SECURITY.md) |
| Plugins et sources de recherche | [PLUGINS.md](PLUGINS.md) |
| Assertions tenues, testées | [VALIDATION_MATRIX.md](VALIDATION_MATRIX.md) |
| Vidéo d'introduction 1.0.0 — 6 prompts de 15 s | [VIDEO_LANCEMENT_1.0.0.md](VIDEO_LANCEMENT_1.0.0.md) |

## Architecture et ticks CRON

Les routes sous `app/(chat)/api/**` et `app/api/**` s'appuient directement sur
Neon PostgreSQL, Redis et les fournisseurs IA (OpenRouter, Comet, etc.).

Les cinq ticks `app/api/cron/**` (`/api/cron/agent`, `/api/cron/planning`,
`/api/cron/vibe`, `/api/cron/notifications`, `/api/cron/quizzly`) sont gardés
par un bail commun (table `cron_ticks`). **Aucun ordonnanceur automatique
périodique n'est actif** : le planificateur GitHub Actions `cron-master.yml`
et les workflows `cron-*.yml` ont été supprimés, `vercel.json` ne déclare aucun
`crons`, et le déclenchement de production est événementiel via QStash
(`lib/cron/schedule.ts`, `CRON_EVENT_DRIVEN=on`) ou manuel via
`scripts/cron/run-tick.mjs`. Ne pas introduire
d'ordonnanceur périodique hors de cette architecture.

## Démarrer

Installation, variables d'environnement et commandes sont dans le
[README racine](../../README.md). Le plus fréquent des échecs de déploiement
n'est pas du code : `MCP_ENCRYPTION_KEY` absente de l'environnement Vercel laisse
le coffre de secrets inutilisable.
