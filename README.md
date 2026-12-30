# mAI Web

Plateforme d'IA multifonction en français : chat, modes Agent, Plan et May,
mAI Tools (applications natives, communautaires et connectées), bots, Skills,
serveurs MCP, mémoire, projets, recherche, génération d'images et de voix,
tâches planifiées — plus le réseau social (`/vibe`), le site officiel (`/site`)
et l'application de révision (`/quizzly`).

Modèles **mAI-3** : gamme Cloud 1M (Opal, Apex, Omni) et gamme Open Source 256K
(OSS, Coder-OSS, Omni-OSS). Les nouveautés de la version **1.0.0** sont dans
[`CHANGELOG.md`](CHANGELOG.md). La version est synchronisée dynamiquement depuis
[`package.json`](package.json) et [`apps/code/package.json`](apps/code/package.json)
via [`scripts/admin-versions.ts`](scripts/admin-versions.ts).

## Architecture et modules

| Partie | Rôle | Emplacement |
| --- | --- | --- |
| Application Web | Interface complète Chat, Agent, Plan, May et mAI Tools | `app/`, `components/`, `lib/`, `hooks/` |
| Modèles et IA | Famille mAI-3 (Cloud 1M et Open Source 256K) et catalogue d'outils | `lib/ai/`, `lib/agent/` |
| mAI Tools | Catalogue unifié d'applications, permissions granulaires et audit | `/tools`, `lib/tools-platform/` — voir [docs/1-web/MAI_TOOLS.md](docs/1-web/MAI_TOOLS.md) |
| Vibe | Application sociale portée dans l'hôte | `app/(chat)/vibe/`, `components/vibe/`, `apps/vibe/` |
| Quizzly | Application de révision collège et lycée | `app/(quizzly)/`, `lib/quizzly/` |
| mAI Code et CLI | Moteur local intégré à mAI Desktop (Agent/Plan), CLI (`mai`) et TUI | `apps/code/` (paquets `@mdevs/*`, dont `@mdevs/cli`) |
| Desktop et Mobile | Applications clientes ouvrant la plateforme et le runtime local | `apps/desktop/`, `apps/mobile/` |
| Bibliothèques | `@mdevs/ui`, `@mdevs/icons` | `packages/` |

`tsconfig.json` exclut `apps/` : modifier une source autonome ne déclenche ni
vérification de types ni compilation racine. Les vérifications de `apps/code`
passent par ses propres commandes (`pnpm check:code`, `pnpm typecheck:code`).

## Démarrer

Prérequis : Node.js **24.22.3** (épinglé dans `.nvmrc`), pnpm **10**
(`packageManager: pnpm@10.34.10`) et **Bun 1.4.4+** (exigé par `pnpm admin` et
`pnpm build:code`). pnpm exécute les scripts avec cette version
(`useNodeVersion` dans `pnpm-workspace.yaml`) et la télécharge si besoin ;
`nvm use`, `fnm use` ou `mise` lisent aussi `.nvmrc`.

```sh
pnpm install
cp .env.example .env.local   # Windows : Copy-Item .env.example .env.local
pnpm db:migrate
pnpm dev
```

L'application est servie sur `http://localhost:3000`. Le fichier `.env.example`
recense les variables d'environnement attendues.

## Commandes racine

| Commande | Action |
| --- | --- |
| `pnpm dev` | Lance l'environnement de développement (`scripts/dev.mjs`, accepte `--host`) |
| `pnpm build` | Valide les actualités du Site, régénère les feuilles CSS (Vibe, Site) et le manifeste Quizzly, puis compile l'application |
| `pnpm check` / `pnpm fix` | Lint et formatage Biome via ultracite pour la racine |
| `pnpm typecheck` | Vérification TypeScript de l'application Web |
| `pnpm check:code` / `pnpm typecheck:code` | Biome et TypeScript de `apps/code` |
| `pnpm test:unit` / `pnpm test` | Tests unitaires (Vitest) et bout en bout (Playwright) |
| `pnpm db:generate` / `db:migrate` / `db:studio` | Outils de schéma et de migrations |
| `pnpm dev:code` / `build:code` / `build:cli` / `desktop:dev` | Délégations vers `apps/code/` et `apps/desktop/` |
| `pnpm plugins:gen` / `plugins:check` | Génération et validation du catalogue de plugins |

## Documentation

- [CHANGELOG.md](CHANGELOG.md) — notes de version, dont la 1.0.0
- [AGENTS.md](AGENTS.md) — règles transversales et conventions de travail
- [docs/README.md](docs/README.md) — index de la documentation
- [docs/1-web/](docs/1-web/README.md) — architecture, modes, mAI Tools, Agent et sécurité
- [docs/2-vibe/](docs/2-vibe/README.md) · [docs/5-site/](docs/5-site/README.md)
- [docs/4-code/](docs/4-code/README.md) — mAI Code et mAI CLI
- Intégration continue : [`.github/workflows/build.yml`](.github/workflows/build.yml)

N'exécutez jamais `pnpm fix` à l'aveugle sur un arbre partagé : il réécrit tout
le dépôt, y compris les fichiers `*.sql` et `*.md`.
