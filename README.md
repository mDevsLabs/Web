# mAI Web

Plateforme d'IA multi-fonction en français : chat, modes Agent et Plan, mAI Tools
(applications natives, communautaires et connectées), bots, Skills, serveurs MCP,
mémoire, projets, recherche, génération d'images et de voix, tâches planifiées —
plus trois applications portées sous son propre domaine (`/vibe`, `/site`,
`/blackline`) et une application de révision (`/quizzly`).

Modèles **mAI-3** : gamme Cloud 1M (Opal, Apex, Omni) et gamme Open Source 256K
(OSS, Coder-OSS, Omni-OSS). Les nouveautés de la version **1.0.0** sont dans
[`CHANGELOG.md`](CHANGELOG.md). La version est synchronisée dynamiquement depuis
[`package.json`](package.json) et [`apps/code/package.json`](apps/code/package.json)
via [`scripts/admin-versions.ts`](scripts/admin-versions.ts).

## Architecture & Runtimes

| Partie | Ce que c'est | Comment elle tourne |
| --- | --- | --- |
| Application Web | Next 16 (App Router), React 19, Full-stack — Chat, Agent, Plan, mAI Tools | `app/`, `components/`, `lib/`, `hooks/` — `pnpm build` |
| Base de données | PostgreSQL Neon & Drizzle ORM | Persistance directe, Auth OTP (`verification_codes`), sessions |
| Ordonnanceur | **Aucun ordonnanceur périodique** ; ticks `app/api/cron/**` gardés par un bail commun (`cron_ticks`) | Déclenchement événementiel via QStash (`CRON_EVENT_DRIVEN=on`) ou manuel (`scripts/cron/run-tick.mjs`) |
| Fournisseurs IA | OpenRouter, Comet API, Instabox | Appels directs, famille mAI-3 souveraine (identité injectée, modèles sous-jacents masqués) |
| mAI Tools | Catalogue unifié d'applications, permissions granulaires et audit | `/tools`, `lib/tools-platform/` — voir [docs/1-web/MAI_TOOLS.md](docs/1-web/MAI_TOOLS.md) |
| Vibe · Site · BlackWorld | Sources autonomes portées dans l'hôte | `apps/vibe/`, `apps/site/`, `apps/blackline/` |
| Quizzly | Application de révision | `app/(quizzly)/`, `lib/quizzly/` — dans le build Next |
| mAI Code & CLI | Moteur local intégré à mAI Desktop (Agent/Plan), CLI (`mai`), TUI et app Desktop | `apps/code/` (29 paquets `@mdevs/*`, dont `@mdevs/cli`) |
| Desktop · Mobile | Conteneurs ouvrant le site et embarquant mAI Code/CLI | `apps/desktop/` (Electron), `apps/mobile/` (Capacitor) |
| Bibliothèques | `@mdevs/ui`, `@mdevs/icons` | `packages/`, consommés en dépendance `file:` |

`tsconfig.json` exclut `apps/` : modifier une source autonome ne déclenche ni
typecheck ni build racine. Les vérifications de `apps/code` passent par ses
propres commandes (`pnpm check:code`, `pnpm typecheck:code`) ou depuis son dossier.

## Démarrer

Prérequis : Node.js **24.22.3** (épinglé dans `.nvmrc`) et pnpm **10**
(`packageManager: pnpm@10.32.1`). pnpm exécute les scripts avec cette version
(`useNodeVersion` dans `pnpm-workspace.yaml`) et la télécharge si besoin ;
`nvm use`, `fnm use` ou `mise` lisent aussi `.nvmrc`.

```sh
pnpm install
cp .env.example .env.local   # Windows : Copy-Item .env.example .env.local
pnpm db:migrate
pnpm dev
```

L'application est servie sur `http://localhost:3000`. Les variables
indispensables en production sont `DATABASE_URL`, `MAI_JWT_SECRET`, `REDIS_URL`
et `MCP_ENCRYPTION_KEY` — sans cette dernière, le coffre de secrets des
intégrations, des serveurs MCP et de mAI Tools est inutilisable.
`.env.example` fait foi pour la liste complète.

## Commandes racine

| Commande | Action |
| --- | --- |
| `pnpm dev` | `next dev` (via `scripts/dev.mjs`, qui accepte `--host`) |
| `pnpm build` | Valide les actualités du Site, régénère les feuilles CSS (Vibe, Site, Blackline) et le jeu, puis `next build` |
| `pnpm check` / `pnpm fix` | Biome via ultracite pour la racine — il n'y a ni ESLint ni Prettier |
| `pnpm typecheck` | `tsc --noEmit` (l'application Next uniquement) |
| `pnpm check:code` / `pnpm typecheck:code` | Biome et TypeScript de `apps/code` (délégation vers `apps/code`) |
| `pnpm test:unit` / `pnpm test` | Vitest / Playwright |
| `pnpm db:generate` / `db:migrate` / `db:studio` | Drizzle |
| `pnpm build:blackline` | Compile le jeu et re-ancre sa feuille vers `public/blackline/` |
| `pnpm dev:code` / `build:code` / `build:cli` / `desktop:dev` | Délégations vers `apps/code/` et `apps/desktop/` |
| Installateur CLI `curl` | `curl -fsSL https://mai-officiel.vercel.app/install.sh \| bash` (via `/install.sh`) |
| `pnpm plugins:gen` / `plugins:check` | Catalogue des plugins |

## Où lire quoi

- [CHANGELOG.md](CHANGELOG.md) — notes de version, dont la 1.0.0
- [AGENTS.md](AGENTS.md) — règles transversales, pièges payés, conventions
- [docs/README.md](docs/README.md) — index de toute la documentation
- [docs/1-web/](docs/1-web/README.md) — architecture, modes, mAI Tools, Agent, base, sécurité
- [docs/2-vibe/](docs/2-vibe/README.md) ·
  [docs/5-site/](docs/5-site/README.md) · [docs/6-blackline/](docs/6-blackline/README.md)
- [docs/4-code/](docs/4-code/README.md) — mAI Code & mAI CLI (`curl` installer, Mode Dev, synchronisation upstream)
- [docs/1-web/VIDEO_LANCEMENT_1.0.0.md](docs/1-web/VIDEO_LANCEMENT_1.0.0.md) — prompts de la vidéo d'introduction 1.0.0 (6 × 15 s)
- Intégration continue : [`.github/workflows/build.yml`](.github/workflows/build.yml)

N'exécutez jamais `pnpm fix` à l'aveugle sur un arbre partagé : il réécrit tout
le dépôt, y compris les `*.sql` et les `*.md`.
