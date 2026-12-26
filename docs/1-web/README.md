# mAI Web — application et API

Cette section documente l'application Next.js principale (`app/`, `components/`,
`lib/`, `hooks/`), les modes Chat, Agent, Plan et May, mAI Tools, le moteur
d'Agent, les routes API et la gestion du schéma de données.

## Guides

| Sujet | Document |
| --- | --- |
| Règles impératives du domaine | [AGENTS.md](AGENTS.md) |
| Architecture applicative | [ARCHITECTURE.md](ARCHITECTURE.md) |
| Exécution de l'Agent (boucle, outils, approbations) | [AGENT_ENGINE.md](AGENT_ENGINE.md) |
| mAI Tools — applications, permissions, Applications de la communauté | [MAI_TOOLS.md](MAI_TOOLS.md) |
| API publique pour agents externes | [AI_AGENTS_API.md](AI_AGENTS_API.md) |
| Connecteurs (OAuth et jetons personnels), portées, coffre | [INTEGRATIONS.md](INTEGRATIONS.md) |
| Schéma, migrations, runner | [DATABASE.md](DATABASE.md) |
| En-têtes, CSP, secrets, garde-fous | [SECURITY.md](SECURITY.md) |
| Plugins et sources de recherche | [PLUGINS.md](PLUGINS.md) |
| Assertions tenues, testées | [VALIDATION_MATRIX.md](VALIDATION_MATRIX.md) |
| May (assistante continue, voix, partages, planning) | [MAY.md](MAY.md) |
| Ordinateur cloud de May & contrôle en direct | [MAY_COMPUTER.md](MAY_COMPUTER.md) |

## Tâches planifiées

Les ticks `app/api/cron/**` (`/api/cron/agent`, `/api/cron/planning`,
`/api/cron/vibe`, `/api/cron/notifications`, `/api/cron/quizzly`, `/api/cron/may`)
sont gardés par un bail commun (`cron_ticks`). Le déclenchement passe par le
point d'entrée horaire consolidé `/api/cron/hourly`, complété par des réveils
événementiels (`lib/cron/schedule.ts`) ou un déclenchement manuel via
`scripts/cron/run-tick.mjs`.

## Démarrer

Installation, variables d'environnement et commandes sont dans le
[README racine](../../README.md). Vérifier notamment la présence de
`MCP_ENCRYPTION_KEY` dans l'environnement d'exécution pour activer le coffre de
secrets.
