# Arborescence de `apps/code`

Carte des dossiers, du plus général au plus fin. Les rôles et les règles sont
dans [`README.md`](README.md) et [`../AGENTS.md`](../AGENTS.md). Chaque paquet a
une fiche détaillée dans [`packages/`](packages/README.md).

```
apps/code/
├── AGENTS.md         règles impératives du dossier (à lire avant d'éditer)
├── docs/             cette documentation
├── package.json      workspaces, catalogue de versions, scripts racine
├── bunfig.toml       installation exacte, délai de publication, test root sentinelle
├── turbo.json        tâches typecheck / build / test et dépendances de hash
├── tsconfig.json     base TypeScript (extends @tsconfig/bun)
├── bun.lock          verrouillage Bun (ne pas éditer)
├── patches/          correctifs de dépendances transitives, épinglés par version
├── script/           helpers du dépôt : native-arch.ts (cible native par OS)
└── packages/         29 paquets @mdevs/mai-*
```

## 1. Fichiers de la racine

| Fichier                 | Rôle                                                                                                                                                                                                             |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `package.json`          | Nom `mai`, version source de vérité du monorepo (`scripts/admin-versions.ts`), `packageManager: bun@1.4.4`, workspaces `packages/*`, catalogue de versions, `patchedDependencies`, `trustedDependencies`.        |
| `bunfig.toml`           | `exact = true`, `minimumReleaseAge = 259200` (3 jours, avec exceptions listées), `[test] root = "./do-not-run-tests-from-root"` : un dossier inexistant, pour que les tests ne puissent pas partir de la racine. |
| `turbo.json`            | `transit` replie toutes les dépendances d'espace de travail dans le hash ; `typecheck`, `typecheck:tsc`, `build`, `test` ; `test:components` et le test desktop non cachés.                                      |
| `tsconfig.json`         | Étend `@tsconfig/bun`, `types: ["bun"]`. Chaque paquet a ses propres `tsconfig` et `tsconfig.tests.json`.                                                                                                        |
| `patches/`              | Correctifs Bun (`patchedDependencies`) : `solid-js`, `vite`, `@pierre/trees`, `electron-updater`, `bun-pty`, `@modelcontextprotocol/client`…                                                                     |
| `script/native-arch.ts` | Résolution de la cible native (`darwin-arm64`, `linux-x64`, `windows-x64`…) pour les builds.                                                                                                                     |
| `UPSTREAM.json`         | Amont épinglé : dépôt, tag, commit, date d'import, mapping et denylist.                                                                                                                                          |
| `LICENSE`, `NOTICE.md`  | Licence MIT amont et attributions (open source et design system).                                                                                                                                                |

## 2. Forme commune d'un paquet

Un paquet suit le même squelette, avec des variantes :

```
packages/<paquet>/
├── package.json      nom @mdevs/mai-<paquet>, exports, scripts
├── tsconfig*.json    build et tests
├── AGENTS.md         règles locales (une dizaine de paquets en ont un)
├── src/              code source (seul dossier exporté dans la plupart des cas)
├── test/             tests bun (certains paquets)
├── script/           build, pack, génération, migration ; les variantes
│                     génériques délèguent à `packages/script/src/{build-cli,pack-cli}.ts`
├── perf/             benchmarks strobe (app, core, desktop, tui)
├── e2e/              suites Playwright (app)
└── dev/              serveur de développement (cli)
```

Les exports sont **des sources** (`"./*": "./src/*.ts"`) pour la plupart des
paquets : le build ne sert qu'à publier. Les sous-chemins `#sqlite`, `#pty`,
`#fff`, `#photon-wasm`, `#client-tls`, `#v1-migration`… sont des conditions
(`bun`, `node`, `workerd`) résolues par `imports` dans `packages/core`.

## 3. Socle : contrats, moteur, modèles

### `schema` — `@mdevs/mai-schema`

Contrats wire et stockage, sûrs côté navigateur. Un fichier par entité
(`session.ts`, `permission.ts`, `tool.ts`, `event.ts`, `model.ts`, `mcp.ts`…),
plus `src/config/` (schéma de configuration, généré vers `script/config-schema.ts`)
et `src/v1/` (contrats hérités, en cours de retrait).
`AGENTS.md` : oui — direction des dépendances, nommage, champs optionnels,
identifiants, tests de contrats.

### `protocol` — `@mdevs/mai-protocol`

Surface HTTP en `Effect HttpApi` : `src/groups/` (session, message, permission,
form, mcp, model, provider, fs, pty, shell, vcs, worktree, plugin, event…),
`src/middleware/` (autorisation, erreurs de schéma), `src/simulation/`.
`script/generate-openapi.ts` produit la spécification ; le client typé en
découle. `generate` régénère aussi la skill API de `core`.

### `server` — `@mdevs/mai-server`

Serveur HTTP local (`mai serve`). `src/handlers/` : un fichier par domaine
(session, permission, mcp, pty, fs, config, agent, skill, usage, voice…).
`src/middleware/`, `src/api.ts` (assemblage), `src/mai-auth-routes.ts` (routes
d'authentification mAI), `src/event-feed.ts` (SSE), `src/pairing.ts`,
`src/remote-access.ts`, `src/workerd.ts` (exécution isolée).
`script/workerd-probe.ts` et `workerd-machine-link.ts` vérifient ce mode.

### `core` — `@mdevs/mai-core`

Le moteur. `src/session/` (boucle d'agent, exécution d'outils, compaction),
`src/tool/` (service d'outils + `plugin/` des outils intégrés, avec un
`AGENTS.md`), `src/plugin/` (greffons serveur, `provider/mai.ts`,
`skill/mai/` qui embarque la documentation API de mAI en skill),
`src/config/` (découverte, normalisation, `plugin/policy.ts`),
`src/database/` (SQLite + Drizzle, `drizzle/` pour les migrations),
`src/mcp/`, `src/permission/`, `src/pty/` et `src/persistent-pty/`,
`src/snapshot.ts` et `src/git.ts` (instantanés Git), `src/vcs.ts`,
`src/worktree.ts`, `src/machine/` (liens chiffrés x25519), `src/space/`,
`src/util/`, `src/v1/` (compatibilité).

Autres dossiers de `src/`, un par domaine : `account`, `artifact`, `automation`,
`blob-store`, `codemode`, `credential`, `effect`, `env-secret`, `environment`,
`event`, `experimental`, `filesystem`, `flag`, `formatter`, `identity`, `image`,
`instance`, `instructions`, `integration`, `job`, `kv`, `modal`, `oauth`,
`project`, `push`, `reference`, `ripgrep`, `shell`, `skill`, `vcs`, `wellknown`,
`workspace`, `worktree`. Chacun a son fichier voisin (`<domaine>.ts`) : le lire,
ou l'`index.ts` du dossier, avant d'y toucher — le rôle n'est pas devinable
depuis le nom.

`AGENTS.md` : oui — **SQLite ≤ 3.39.4**, voir §9 de `../AGENTS.md`.

### `ai` — `@mdevs/mai-ai`

Protocoles de modèle et fournisseur. `src/providers/` (`mai.ts`, OpenAI
compatible et réponses), `src/protocols/` (chat, embeddings, images,
transcription), `src/route/`, `src/schema/`, `src/utils/`,
`src/experimental/`. `test/recorded-*` et `script/setup-recording-env.ts`
rejouent des échanges enregistrés.

### `auth` — `@mdevs/mai-auth`

Le pont d'authentification mAI. `api-base.ts` (base d'API et surcharges),
`session-token.ts` (lecture du jeton, fichier de passation, validation),
`store.ts` (stockage `0600`), `models.ts` (catalogue de repli),
`env-sanitize.ts` (suppression des variables tierces), `errors.ts`.

### `client` — `@mdevs/mai-client`

Client du serveur, trois transports : `src/effect/`, `src/promise/`,
`src/solid/`. `src/contract.ts` (contrat partagé), `src/service.ts` (découverte
et version du service), `src/mcp.ts`, `src/pty-handoff.ts`.
`script/generate.ts` régénère le client depuis le protocole.

### `sdk` — `@mdevs/mai-sdk`

SDK public : `src/contracts.ts`, `src/tool.ts`, `src/mai.ts`, `src/workerd.ts`,
`src/logging.ts`, `src/effect/`, `src/environment/`. Empaqueté et vérifié
(`verify:package` dans turbo).

### `codemode` — `@mdevs/mai-codemode`

Exécution de code confinée au-dessus d'outils décrits par schéma, appuyée sur le
paquet `psychoscript` (compilateur et VM externes). `src/codemode/` : outils,
catalogue, `search`/`scanTools`, OpenAPI, hooks, limite d'appels.
`AGENTS.md` : oui — le langage se modifie **dans `psychoscript`**, pas ici.

### Paquets d'outillage du socle

| Paquet            | Dossiers et rôle                                                                                                                                                                       |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `util`            | `src/` : `uuid.ts`, `path.ts`, `abort.ts`, `flock.ts`, `retry.ts`, `session-turn.ts`, `text-boundary.ts`, `glob.ts`, `process.ts`, `observability.ts` ; `src/effect/`, `src/runtime/`. |
| `http-recorder`   | `src/http/`, `src/websocket/`, `src/cassette/`, `src/replay/`, `src/redaction/` : enregistrement et rejeu déterministes.                                                               |
| `httpapi-codegen` | `src/index.ts` : génération depuis `Effect HttpApi`.                                                                                                                                   |
| `script`          | `src/highlights.ts`, `src/pack.ts` : helpers de build partagés.                                                                                                                        |

## 4. Interfaces

### `app` — `@mdevs/mai-app`

Interface Web et de bureau (SolidJS + Vite). `src/runtime/` (serveur, i18n,
persistance, `persistence/README.md`), `src/session/` (timeline, composeur,
revue), `src/composer/`, `src/home/`, `src/new-session/`, `src/settings/`
(général, apparence, raccourcis, agents, greffons), `src/shell/`,
`src/servers/`, `src/workspaces/`, `src/automations/`, `src/usage/`,
`src/voice/`, `src/secrets/`, `src/providers/`, `src/assets/` (vide : les
polices viennent du design system `@mdevs/ui`).
`e2e/` : `regression/` (suites gardiennes), `utils/` (harnais, serveur simulé),
`stability/`, et `QUARANTINE.md` pour les cas instables. `perf/` : 13
benchmarks strobe (`README.md`).
`AGENTS.md` : oui, le plus complet du dépôt — priorités, machines à états,
Suspense, typographie, polices, indicateurs, défilement, stabilité de la
timeline, i18n, tests.

### `ui` — `@mdevs/mai-ui`

Design system : `src/components/`, `src/forms/`, `src/overlays/`,
`src/navigation/`, `src/data-display/`, `src/layout/`, `src/motion/`,
`src/typography/`, `src/theme/`, `src/styles/`, `src/icons/` (catalogue),
`src/i18n/` (dictionnaire anglais), `src/hooks/`, `src/lab/`.
`AGENTS.md` : oui.

### `session-ui` — `@mdevs/mai-session-ui`

Composants de session partagés par l'application et les greffons :
`src/timeline/` et `src/timeline-next/` (projection, rangées, défilement),
`src/message/`, `src/components/` (markdown, diff, outils, copie),
`src/tools/`, `src/sources/`, `src/media/`, `src/pierre/` (surlignage et
diff), `src/context/`, `src/styles/`, `src/v2/`.
`AGENTS.md` : oui — localisation, machines à états, typographie, stabilité.

### `tui` — `@mdevs/mai-tui`

Interface terminal (OpenTUI + Solid). `src/component/` (dialogs, listes,
spinners), `src/routes/`, `src/prompt/`, `src/context/`, `src/config/`,
`src/plugin/` (découverte des greffons), `src/theme/`, `src/mini/` (interface
minimale), `src/devtools/`, `src/simulation/`, `src/util/`.
`AGENTS.md` : oui — les expériences temporaires passent par le registre
`dialog-experiments.tsx` et restent optionnelles.

### `cli` — `@mdevs/mai-cli`

Binaire `mai` (`bin/mai.cjs`). `src/commands/` (spécification Effect CLI et
`handlers/`), `src/run/` (`ui.ts` TUI, `run.ts` non interactif),
`src/services/` (serveur d'arrière-plan, tunnel distant, mise à jour, URL de
service), `src/acp/` (Agent Client Protocol), `src/framework/`,
`src/config/`, `src/node/`, `src/util/`. `dev/` : hôte Vite.
`script/` : `build.ts` (binaire natif), `pack.ts`, `service-smoke.ts`.

Sous-commandes déclarées (`src/commands/commands.ts`) : `run`, `serve`, `api`,
`acp`, `mini`, `stats`, `reload`, `upgrade` / `update`, `uninstall`, `models`,
`auth` (`list`, `login`, `register`, `logout`, `whoami`, `usage`, avec les
alias racine `login`, `register`, `logout`, `whoami`, `usage`), `session`
(`list`, `delete`, `export`, `import`), `service` (`start`, `restart`,
`status`, `stop`, `get`, `set`, `unset`), `mcp` (`list`, `add`, `auth`,
`logout`), `plugin` (`list`, `add`, `check`, `update`, `remove`), `machine`
(`add`, `list`, `remove`, `update`), `pair`, `debug` (`agents`, `config`,
`heap-dump`, `paths`).
`AGENTS.md` : oui, court.

### `desktop` — `@mdevs/mai-desktop`

Enveloppe Electron. `src/main/` (cycle de vie, fenêtres, IPC, greffons,
stockage SQLite, mise à jour), `src/preload/` (pont `window.electron`),
`src/renderer/` (montage de l'application, API MessagePort), `src/shared/`.
`script/` : `build.ts`, `pack.ts`, `dev.ts`, `migration.ts`, `picker.ts`.
`perf/startup.bench.ts`. `AGENTS.md` : oui — tests, IPC, i18n des menus natifs.

### `plugin` — `@mdevs/mai-plugin`

SDK de greffons. `src/effect/` et `src/promise/` (serveur), `src/tui/`,
`src/gui/` (SDK de fenêtre, contrats `file`, `review`, `browser`, `updater`,
et les modules internes `host`, `builtin`). `src/runtime-modules.ts` évite de
charger `gui/` dans le serveur et la TUI.
`AGENTS.md` : oui.

### `gui-plugins` — `@mdevs/mai-gui-plugins`

Greffons d'interface **intégrés**, un dossier par greffon : `browser`,
`terminal`, `file`, `review`, `sources`, `ssh`, `wsl`, `pairing`, `updater`,
`mcp-app`, `microsoft-office`, `goal`, `btw`, `debug`, `details`, `context`.
`src/renderer.ts` et `src/main.ts` listent les greffons ; `src/schemes.ts`
déclare les schémas d'URL avant Electron.
`AGENTS.md` : oui, et `README.md` est le guide d'auteur.

### `plugin-browser` — `@mdevs/mai-plugin-browser`

Navigateur intégré : `proxy.ts`, `tunnel.ts`, `machine.ts` (états),
`egress-policy.ts` (destinations autorisées), `files.ts`, `preview-path.ts`,
`stream.ts` (multiplexage des flux), `tools.ts` (outils exposés à l'agent).

### `theme`, `nav-menus`

`theme/src/tui/` : thèmes du terminal. `nav-menus/src/` : `brand.ts`,
`index.ts`, `nav-menus.css` (styles et marque des menus).

## 5. Rendu de contenu

| Paquet       | Dossiers                                                                                             | Rôle                                                                              |
| ------------ | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `patchmark`  | `src/` : `blocks.ts`, `inline.ts`, `stream.ts`, `heal.ts`, `html.ts`, `entities.ts`                  | Rendu et réparation du markdown en flux (parties incomplètes tolérées).           |
| `merman`     | `src/core/`, `flowchart/`, `sequence/`, `gantt/`, `state/`, `timeline/`, `gitgraph/`, `test/`        | Rendu de diagrammes Mermaid, disposition et palette.                              |
| `latex`      | `src/parser.ts`, `layout.ts`, `render.ts`, `inline.ts`, `markdown.ts`, `limits.ts`                   | Rendu LaTeX pour la TUI et l'interface.                                           |
| `simulation` | `src/backend/`, `src/frontend/`, `src/protocol/`, `manifest.ts`, `recording.ts`, `control-server.ts` | Scénarios reproductibles (même entrée, même sortie) pour la TUI et l'application. |
| `locale`     | `src/index.ts`                                                                                       | Liste des locales, négociation `Accept-Language`, cookie, sens RTL.               |

## 6. Ce que git ignore

`.gitignore` de `apps/code` : `node_modules`, `.turbo`, `dist`, `dist-node`,
`ts-dist`, `.worktrees`, `playground`, `tmp`, `logs/`, `*.bun-build`,
`tsconfig.tsbuildinfo`, `artifacts/`, `.env` et `.env.local`, `/mai.json`
(configuration locale), `legal-drafts-private/`, caches d'outils
(`.serena`, `.omo`, `.codex`).

Ces chemins sont locaux : ne jamais les committer, et ne jamais y chercher une
source de vérité.

## 7. Points d'attention constatés

Trois restes de l'amont ne fonctionnent plus dans ce fork, et un garde-fou est
volontaire. Signalés ici pour éviter d'y perdre du temps :

- `packages/app` et `packages/session-ui` déclarent `test:components`
  (`playwright.components.config.ts`). Ce fichier de configuration **n'existe
  pas** : le script échoue. Les tests d'interface passent par `e2e/regression/`.
- Plusieurs `AGENTS.md` hérités (`gui-plugins`, `plugin`) citent
  `packages/app/component-tests/` et `bun run lint`. Ce dossier et ce script
  **n'existent pas** : le lint Biome est désactivé pour `apps`, et la
  vérification passe par `bun run typecheck`.
- La section « Fonts » de `packages/app/AGENTS.md` décrit des fichiers
  OpenMono dans `src/assets/fonts` qui **n'existent plus** : `packages/app/src`
  ne contient aucun `@font-face` et son dossier `assets/` est vide. Inter est
  livrée par `@mdevs/ui` (racine mAI : `packages/ui/src/styles.css`,
  `packages/ui/src/fonts/`). `packages/ui/src/assets/fonts` contient bien un
  `JetBrainsMonoNerdFontMono-Regular.woff2`, mais aucun `@font-face` ne le
  référence. Les trois rôles restent, en variables CSS.
- `bunfig.toml` pointe `[test] root` vers `./do-not-run-tests-from-root`, un
  dossier absent **exprès** : c'est le garde-fou qui empêche `bun test` de
  partir de la racine. Ne pas le créer.
