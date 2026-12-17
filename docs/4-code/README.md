# mAI Code (`apps/code`) & mAI CLI (`@mdevs/cli`)

Documentation de référence du couple **`mAI Code`** (application Desktop et cœur d'agent de code) et **`mAI CLI`** (`mai`, CLI terminal distribué sous `@mdevs/cli`). La version est lue dynamiquement depuis [`apps/code/package.json`](../../apps/code/package.json) et synchronisée sur les 38 `package.json` du monorepo via [`scripts/admin-versions.ts`](../../scripts/admin-versions.ts).

> Règles pour les agents et description des dossiers :
> [`apps/code/AGENTS.md`](../../apps/code/AGENTS.md),
> [`apps/code/docs/README.md`](../../apps/code/docs/README.md) et
> [`apps/code/docs/ARBORESCENCE.md`](../../apps/code/docs/ARBORESCENCE.md).
>
> Note d'architecture : **`mAI Code`** (`apps/code/`) et **`@mdevs/cli`** (`apps/code/packages/cli/`) remplacent intégralement l'ancienne application Electron `mAI Coder` (`apps/coder/` et `docs/4-coder/` retirés) ainsi que l'ancien wrapper `apps/cli/`.

---

## 1. Provenance upstream et licence

| Champ | Valeur épinglée |
| --- | --- |
| Dépôt upstream | `https://github.com/anomalyco/opencode` |
| Tag épinglé | `v2.5.1` (`OPENCODE_V2`) |
| Commit SHA | `d98c6c183c72d0f9aa66108721b2a27c04936df2` |
| Licence upstream | **MIT License** |
| Métadonnées versionnées | [`apps/code/UPSTREAM.json`](../../apps/code/UPSTREAM.json) |
| Licences & notices | [`apps/code/LICENSE`](../../apps/code/LICENSE), [`apps/code/NOTICE.md`](../../apps/code/NOTICE.md), [`apps/code/packages/cli/LICENSE`](../../apps/code/packages/cli/LICENSE), [`apps/code/packages/cli/NOTICE.md`](../../apps/code/packages/cli/NOTICE.md) |

Toutes les mentions de copyright et de licence MIT upstream sont conservées sans appropriation, y compris dans la boîte de dialogue **About / Notices** de l'interface.

---

## 2. Architecture dans le monorepo

```
apps/
├── code/               Environnement mAI Code complet (29 paquets `@mdevs/*`, dont `@mdevs/cli`)
│   └── packages/
│       ├── auth/       Client OTP mAI unique, lecture session Desktop/CLI, quota (/usage), résolution base API
│       ├── ai/         Adaptateur fournisseur `mai` unique OpenAI-compatible + nettoyage clés tierces
│       ├── core/       Moteur sessions, outils, MCP, LSP, Mode Dev upstream (`dev/dev-mode.ts`), politiques `provider.use: deny * / allow mai`
│       ├── server/     Serveur HTTP/OpenAPI local (`mai serve`) + routes `/mai/*` et `/api/dev/*`
│       ├── cli/        `@mdevs/cli` (`bin/mai.cjs`, `postinstall.mjs`), binaire compilé `mai`, `mai dev status|sync|commands`, `mai upgrade` (SHA-256), `mai run` protégé
│       ├── tui/        Interface terminal OpenTUI/SolidJS en français, logo shimmer prismatique `mAI Code`, `/dev` (`DialogDev`)
│       ├── ui/         Composants SolidJS (`@mdevs/mai-ui`), animations, primitives Dev (`BrandBadge`, `ConflictDiffCard`, `SavedCommandBar`, `ProgressBar`, `ShimmerSurface`), icônes `@mdevs/icons/svg/*`
│       ├── app/        Application Web/Desktop SolidJS en français (`fr/`), route `/dev` (diff 3-voies Pierre + prompt IA + commandes) et `/update`
│       └── desktop/    Enveloppe Electron `mAI Code` (`app.mai.officiel.code`, URI `mai-code://`, auto-updater GitHub `mDevsLabs/Web`)
└── desktop/            mAI Desktop — embarque `build/code-<arch>` + `build/cli-<arch>`, icônes `@mdevs/icons`, handoff JWT, menus Applications/Tray
tools/mai-rename/       Mapping versionné (`mapping.json`), `denylist.json`, codemod idempotent (`codemod.mjs`)
scripts/
└── update-opencode.mjs            Script déterministe de mise à jour upstream (purge + codemod + fusion 3-voies + conflits)
```

### Choix UI constaté (`@mdevs/icons` & `@mdevs/ui` sous SolidJS)

L'interface de **mAI Code** repose sur **SolidJS** (et non React). Conformément aux règles du projet :

- aucune réécriture aveugle vers React n'a été imposée ;
- **`@mdevs/icons`** est consommé via ses exports SVG bruts sans React (`@mdevs/icons/svg/<catégorie>/<slug>?raw`, 125 imports statiques mappés sur les identifiants d'icônes internes) ;
- **`@mdevs/ui`** fournit le socle CSS et les tokens Liquid Glass (`@mdevs/ui/styles.css` chargé globalement au démarrage, classe `.md-root` et attribut `data-md-variant="liquid-glass"`).

### Interface `apps/code`, langue et modes principaux

- L'interface Web/Desktop de `apps/code` (`runtime/i18n/language.tsx`) est verrouillée **en français (`LOCALES = ["fr"]`)**, tout comme le portail Web mAI (`/coder`), les écrans mAI (`Compte mAI`, `/login`, quota, synchronisation), mAI Desktop et la documentation du dépôt ; le sélecteur de langue et les pages desktop **Pairing** et **Expérimental** ont été retirés des menus de l'application (`packages/app/src/settings/`, `packages/gui-plugins`).
- Tous les tips « Getting Started » et bannières d'onboarding multi-fournisseurs ont été supprimés (`SidebarOnboarding`, `HomeProviderTip`, `createTipToasts`, `tips/model.ts`), ainsi que l'ancien libellé `MaiCode` (remplacé par **`mAI Code`** côté affichage et prompts, tout en conservant les identifiants TypeScript internes).
- **Modes primaires (`core/src/plugin/agent.ts`, `core/src/session/context.ts`)** :
  - **Agent** (ex-`Build`, identifiant technique `"build"` conservé) : mode agentique complet avec exécution des outils selon les permissions ;
  - **Plan** : planification et lecture sans modification directe ;
  - **Chat** (identifiant `"chat"`) : mode discussion pur exposant **uniquement** les outils **MCP** (y compris les plugins Web mAI synchronisés), **`skill`** et **`websearch`**, sans outils locaux/Code Mode et en **ignorant** toutes les instructions `AGENTS.md`, `CWD`, `builtins`, `machines`, `secrets` et `references`.

---

## 3. Contrainte centrale : Login mAI unique, Quota & Sécurité

### 3.1 Connexion mAI unique (OTP/2FA) et CLI protégée

- **Accès à l'interface sans connexion, exécution protégée** : les lancements d'interface (`mai`, `mai .`, `mai serve`, `mai attach`, `mai acp`, `mai mini`) ouvrent l'interface même hors session mAI, **sans aucun modèle disponible et sans envoi de message autorisé** (invite `/login` ou dialogue de compte mAI). L'exécution non interactive `mai run` sans session mAI valide continue d'exiger la connexion OTP interactif (`Email / Identifiant → Mot de passe → Code OTP`) en terminal TTY ou quitte avec le code `1`.
- **Sous-commandes disponibles** : `mai login`, `mai register`, `mai logout`, `mai whoami`, `mai usage`, `mai models`, `mai upgrade` / `mai update`.
- **Aucune clé fournisseur tierce** : ni écran `/connect`, ni `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `OPENROUTER_API_KEY`, ni offres OpenCode Go/Zen (l'invite de connexion passe exclusivement par **`/login`**). Ces variables d'environnement héritées du shell parent sont explicitement supprimées au démarrage dans `apps/code/packages/cli/bin/mai.cjs`, `apps/code/packages/ai`, et `apps/desktop/src/{code-launcher,cli-window}.ts`.

### 3.2 Base API mAI, synchronisation Web et quotas

| Paramètre | Comportement |
| --- | --- |
| Base API par défaut | `https://mai-officiel.vercel.app/api/code` (`MAI_CODE_API_BASE` / `MAI_API_BASE` / `MAI_API_URL`) |
| Routes Next.js BFF (`/api/code/*`) | `POST /login`, `POST /verify-login`, `POST /register`, `POST /verify-register`, `POST /resend-code`, `GET /usage`, `GET /v1/models`, `POST /v1/chat/completions`, `GET /sync?mode=agent\|plan`, `POST /mcp/[target]?mode=agent\|plan` *(note : `/v1/responses` n'est pas implémentée)* |
| Synchronisation Plugins / MCP / Skills | `MaiSyncPlugin` (`packages/core/src/plugin/mai-sync.ts`) interroge `GET /api/code/sync?mode=agent\|plan` avec le jeton mAI actif (`/login`, `/logout`, `/reload`), injecte les `skills` en mémoire et monte les serveurs MCP distants `mai_plugins` + `server-<id>` vers `/api/code/mcp/[target]?mode=agent\|plan`. En `mode=plan`, le serveur Next masque et refuse tout outil non `read`. Les secrets MCP et jetons restent déchiffrés **côté serveur Next.js uniquement** (`lib/code/sync.ts`, `lib/code/mcp-gateway.ts`). |
| Stockage du JWT | Desktop : Electron `safeStorage` + handoff via fichier temporaire `0600` (`--mai-session-token-file=…`, supprimé après 120 s) ou `MAI_SESSION_TOKEN` en env enfant ; CLI : stockage `0600` sous `~/.local/share/mai/`. Jamais écrit en clair dans la config versionnée ni dans les logs. |
| Quota hebdomadaire | Vérifié et décompté **côté serveur** sur PostgreSQL Neon (`weekly_usage.tokens_used`, `resolveBillableTotal`) à chaque appel `/v1/chat/completions`. **Zéro appel `/log-usage` côté client** (évite tout double comptage). Sur mAI Desktop, Agent et Plan locaux sont ouverts dès le forfait Free (avec les modèles gratuits du catalogue). |
| Intégration mAI Desktop 1.0.0 | mAI Code n'est plus affiché comme application indépendante dans la navigation principale ni le tray : `mai://code` redirige vers `/?mode=agent` et `apps/desktop/src/local-runtime-view.ts` embarque l'UI SolidJS en `WebContentsView` reliée à `mai serve`, tout en conservant `mAI CLI` (`mai://cli`) comme outil terminal secondaire. |

---

## 4. Installation cURL et Commande `/update`

L'installation en une ligne est servie dynamiquement par [`app/install.sh/route.ts`](../../app/install.sh/route.ts) depuis [`lib/code/install-script.ts`](../../lib/code/install-script.ts) et vérifie systématiquement le SHA-256 contre `installer-manifest.json` :

```bash
curl -fsSL https://mai-officiel.vercel.app/install.sh | bash
curl -fsSL https://mai-officiel.vercel.app/install.sh | bash -s -- --desktop
```

La commande de mise à jour est unifiée sur les releases GitHub `mDevsLabs/Web` (`https://api.github.com/repos/mDevsLabs/Web/releases/latest`, surchargeable via `MAI_CODE_RELEASES_URL`) — aucun appel aux serveurs upstream :

- **CLI** : `mai upgrade` ou `mai update` (auto-mise à jour atomique SHA-256 pour `curl`, support `npm`/`pnpm`, repli vers mAI Desktop / `install.sh`)
- **TUI** : dialogue de mise à jour branché sur `Updater.Service`
- **mAI Code Desktop / Web UI** : commande slash `/update`, `electron-updater` configuré sur `mDevsLabs/Web` et suivi dans **Paramètres → Mises à jour**

---

## 5. Renommage et Inventaire de purge

### 5.1 Outils de renommage (`tools/mai-rename/`)

- [`mapping.json`](../../tools/mai-rename/mapping.json) : règles littérales, regex (`mAI Code` pour l'affichage, `MaiCode` pour les préfixes d'identifiants TypeScript) et renommage de chemins ordonnés (`@opencode/` → `@mdevs/mai-`, `opencode-ai` → `@mdevs/cli`, `~/.config/opencode/` → `~/.config/mai/`, `opencode.json(c)` → `mai.json(c)`, `.opencode/` → `.mai/`, `OPENCODE_*` → `MAI_CODE_*`, `ai.opencode.desktop` → `app.mai.officiel.code`), plus `preserveLiterals` pour les dépendances tierces externes (`@opencode/pty`, URLs de licence MIT).
- [`denylist.json`](../../tools/mai-rename/denylist.json) : motifs de fichiers et dossiers purgés, réappliqués avant le codemod lors de chaque mise à jour upstream.
- [`codemod.mjs`](../../tools/mai-rename/codemod.mjs) : script idempotent vérifié en CI par `node tools/mai-rename/codemod.mjs --dir apps/code --check` (`0` diff attendu).

### 5.2 Inventaire de purge (Gardé / Adapté / Supprimé)

| Catégorie | Exemples concrets |
| --- | --- |
| **Gardé** | Moteur agentique (`packages/core`), serveur local/API (`packages/server`), TUI OpenTUI (`packages/tui`), shell éditeur/diff/terminal/fichiers (`packages/app`), enveloppe Electron (`packages/desktop`), support MCP & LSP, `LICENSE`, `NOTICE.md`. |
| **Adapté** | Scope `@mdevs/mai-*`, chemins config `~/.config/mai/` & `.mai/`, `mai.json(c)`, `packages/auth` (OTP mAI + `/usage` + `/sync`), `packages/core` (synchro MCP/plugins/skills, modes `Agent`/`Plan`/`Chat`), `packages/ai` (fournisseur unique `mai` + `sanitizeThirdPartyProviderEnv`), policy `provider.use: deny * / allow mai`, icônes `@mdevs/icons/svg/*` & CSS `@mdevs/ui`, affichage `mAI Code`, UI française (`["fr"]`), `/login`, `/update` vers `mDevsLabs/Web`, accès UI hors connexion sans modèle/envoi + `mai run` protégé, version `1.0.0`. |
| **Supprimé** | `services/**`, `salesforce/**`, `nix/**`, `sdks/**`, `.github/**` upstream, `packages/ai/src/providers/{openai,anthropic,google,openrouter,...}`, `packages/core/src/models-dev/**`, `packages/core/src/plugin/provider/*` tiers, catalogues et prix tiers (`catalog.ts`, `models-snapshot.ts`), écrans `/connect` OAuth tiers, OpenCode Go/Zen, menus Desktop **Pairing** & **Expérimental**, télémétrie/share upstream, 79 SVG fournisseurs tiers & polices `OpenMono`, langues UI autres que le français, tips « Getting Started ». |

---

## 6. Mise à jour depuis upstream (`scripts/update-opencode.mjs`)

Le script lit l'URL du remote `upstream` (`git remote get-url`, surchargeable avec `--remote`), puis extrait chaque arbre dans un dépôt nu temporaire via `git fetch` + `git worktree`. Il n'exécute **jamais** `git pull` sur le monorepo : l'amont est à la racine alors que le code vit dans `apps/code`. La denylist et le codemod sont appliqués aux arbres `base` et `target` avant la fusion ; le codemod doit rester idempotent.

### Choix de la version

- Sans `--target` et dans un terminal : un menu liste les dernières versions stables (`vX.Y.Z`), `m` sélectionne `main`, `s` permet de saisir un tag ou un commit, `q` quitte.
- `--target latest` ou `--target stable` prend la dernière version stable sans menu. Sans terminal, c'est aussi le défaut ; `--no-interactive` le force.
- Si `UPSTREAM.json` pointe déjà sur le même tag **et** le même commit, le script affiche « déjà à jour » et n'écrit rien.
- Après le choix de la version, un second menu propose : simulation, écriture sur une branche dédiée, quitter. L'écriture n'est proposée que si l'arbre est propre (ou `--allow-dirty` sur une branche non protégée).

La fusion est une fusion à trois voies (`git merge-file --diff3`). Les conflits sont : ajout des deux côtés, modification des deux côtés, binaire modifié, `modifié chez moi / supprimé chez eux` et `supprimé chez moi / modifié chez eux`. Le choix `both` n'est proposé que si les deux versions ont du contenu texte.

### Conflits

- Sans option et dans un terminal interactif : le script affiche le chemin, le type de conflit et un diff (`git diff --no-index`), puis propose `[o] moi`, `[e] eux`, `[b] les deux`, `[d] revoir`, `[s] sauter`, `[q] quitter`.
- `--choose ours|theirs|both` applique un choix global. `both` échoue sur un conflit sans deux contenus texte.
- `--choices <fichier.json>` applique un choix par fichier : `{ "chemin": "ours|theirs|both" }`. Un chemin inconnu ou une valeur invalide est une erreur.
- Sans terminal interactif et sans choix, le script s'arrête avec le code `2` et n'écrit rien. `--json` écrit le rapport sur stdout et les prompts sur stderr.

### Écriture et sûreté

- `--dry-run` ne touche pas au dépôt et montre les choix qui seraient appliqués.
- `--allow-dirty` utilise l'arbre de travail comme version « moi » ; le script ne fait jamais `git stash`, `reset` ou `checkout` pour effacer vos modifications. Avant écriture, il produit un patch de sauvegarde dans `/tmp`.
- Sur `main`/`canary`, l'écriture est refusée si l'arbre est sale ou avec `--no-branch` ; sinon le script crée `chore/mai-upstream-<version>` et n'écrit pas directement sur la branche protégée. `--branch` impose un autre nom, `--no-branch` désactive la création.
- `--no-commit` est accepté et toujours vrai : aucun commit n'est créé. `--stage` ajoute les fichiers écrits à l'index, sans commit.
- `--checks` et `--install` sont opt-in. Si `package.json` change, le script affiche `bun install` au lieu de l'exécuter.

```bash
# Menu de version, puis menu de mode (terminal interactif) :
bun scripts/update-opencode.mjs

# Dernière version stable, sans menu, en simulation + rapport JSON :
node scripts/update-opencode.mjs --target latest --dry-run --json --report-file /tmp/sync-report.json

# Simulation en lecture seule d'un tag précis :
node scripts/update-opencode.mjs --target v2.5.2 --dry-run --json --report-file /tmp/sync-report.json

# Application, avec un choix global pour les conflits :
node scripts/update-opencode.mjs --target v2.5.2 --choose theirs

# Choix fichier par fichier :
node scripts/update-opencode.mjs --target v2.5.2 --choices /tmp/conflits.json
```

En CI, le job manuel `upstream-sync-check` (`.github/workflows/build.yml` via `workflow_dispatch` avec l'entrée `upstream_target`) exécute le script en `--dry-run --json` et publie `upstream-sync-report.json` en artefact, sans jamais merger ni pousser automatiquement.

---

## 7. Build, Intégration mAI Desktop et CI

### Commandes locales principales

```bash
# Construire la CLI native et vérifier --version / --help / gate auth :
pnpm run build:cli && (cd apps/code/packages/cli && bun run test)

# Préparer mAI Code + mAI CLI embarqués dans mAI Desktop :
pnpm --dir apps/desktop run prepare:code

# Contrôles complets d'apps/code (29 paquets) et apps/desktop :
(cd apps/code && pnpm run check && pnpm run typecheck && pnpm run typecheck:tsc)
pnpm --dir apps/desktop run typecheck && pnpm --dir apps/desktop run build
```

Dans **mAI Desktop (`apps/desktop`)** :
- **mAI Code intégré** : l'interface locale SolidJS de mAI Code est embarquée dans la fenêtre principale via `local-runtime-view.ts` (`WebContentsView` reliée au serveur local `mai serve`) pour les modes Agent et Plan locaux ; `mai://code` ouvre `/?mode=agent`. Le menu **Applications** propose « Ouvrir mAICLI » (interface locale intégrée) et « Ouvrir mAI CLI (Terminal) » ; le **Tray** propose « Ouvrir mAI » et « Ouvrir mAI CLI ».
- **Jeton de session** : `code-launcher.ts` et le runtime local injectent le jeton mAI via `MAI_SESSION_TOKEN` et un fichier temporaire `0600` (`--mai-session-token-file`, supprimé sous 120 s) et suppriment toute clé fournisseur tierce.
- **Terminal intégré** : `cli-window.ts` lance le binaire embarqué `build/cli-<arch>/bin/mai` (`Resources/cli/bin/mai` packagé) avec le jeton de session actif (plus jamais `npm install -g @mdevs/cli`).

---

## 8. Migration depuis mAI Coder et dépannage

- **Repris automatiquement** : votre compte mAI (email, mot de passe, OTP), votre forfait (`free` / `plus` / `pro` / `max`), votre quota hebdomadaire de jetons et le catalogue de modèles mAI (`GET /api/code/v1/models`).
- **Abandonné volontairement** : les anciennes clés API locales de fournisseurs tiers (OpenAI, Anthropic, Gemini, OpenRouter…) et les anciens fils de discussion locaux propres à `apps/coder/`.
- **Erreur `401 Session expirée`** : exécutez `mai login` (ou reconnectez-vous depuis mAI Desktop) ; le renouvellement OTP recharge un JWT frais sans effacer vos fichiers locaux.
- **Erreur `429 Quota hebdomadaire atteint`** : consultez votre solde avec `mai usage` ou dans les paramètres mAI ; aucune bascule vers un fournisseur tiers n'est effectuée.
- **Erreur « Binaire mAI CLI introuvable » dans mAI Desktop en dev** : exécutez `pnpm run build:cli` ou `pnpm --dir apps/desktop run prepare:code`.
