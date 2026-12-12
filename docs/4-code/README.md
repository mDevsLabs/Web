# mAI Code (`apps/code`) & mAI CLI (`apps/cli`)

Documentation de référence du couple **`mAI Code`** (application Desktop et cœur d'agent de code, ex-OpenCode Desktop) et **`mAI CLI`** (`mai`, CLI terminal, en remplacement de l'ancien paquet gelé `@mdevs/mai-cli`), version **`0.9.7`**.

> Règles pour les agents et description des dossiers :
> [`apps/code/AGENTS.md`](../../apps/code/AGENTS.md),
> [`apps/code/docs/README.md`](../../apps/code/docs/README.md) et
> [`apps/code/docs/ARBORESCENCE.md`](../../apps/code/docs/ARBORESCENCE.md).
>
> Note d'architecture : **`mAI Code`** (`apps/code/`) et **`mAI CLI`** (`apps/cli/`) remplacent intégralement l'ancienne application Electron `mAI Coder` (`apps/coder/` et `docs/4-coder/` retirés) ainsi que l'ancien paquet gelé `@mdevs/mai-cli`.

---

## 1. Provenance upstream et licence

| Champ | Valeur épinglée |
| --- | --- |
| Dépôt upstream | `https://github.com/anomalyco/opencode` |
| Tag épinglé | `v2.5.1` (`OPENCODE_V2`) |
| Commit SHA | `d98c6c183c72d0f9aa66108721b2a27c04936df2` |
| Licence upstream | **MIT License** |
| Métadonnées versionnées | [`apps/code/UPSTREAM.json`](../../apps/code/UPSTREAM.json) |
| Licences & notices | [`apps/code/LICENSE`](../../apps/code/LICENSE), [`apps/code/NOTICE.md`](../../apps/code/NOTICE.md), [`apps/cli/LICENSE`](../../apps/cli/LICENSE), [`apps/cli/NOTICE.md`](../../apps/cli/NOTICE.md) |

Toutes les mentions de copyright et de licence MIT upstream sont conservées sans appropriation, y compris dans la boîte de dialogue **About / Notices** de l'interface.

---

## 2. Architecture dans le monorepo

```
apps/
├── cli/                @mdevs/mai-cli v0.9.7 — lanceur portable `mai` (`bin/mai.cjs`) + binaire natif compilé (`dist/bin/mai`)
├── code/               Fork interne renommé d'OpenCode v2.5.1 (Bun workspaces)
│   └── packages/
│       ├── auth/       Client OTP mAI unique, lecture session Desktop/CLI, quota (/usage), résolution base API
│       ├── ai/         Adaptateur fournisseur `mai` unique OpenAI-compatible + nettoyage clés tierces
│       ├── core/       Moteur sessions, outils, MCP, LSP, politiques `provider.use: deny * / allow mai`
│       ├── server/     Serveur HTTP/OpenAPI local (`mai serve`) + routes `/mai/*`
│       ├── cli/        Exécutable CLI/TUI compilé (`mai v0.9.7`), accès UI hors connexion (envoi et modèles verrouillés sans session), `mai run` protégé, commande `upgrade`/`update`
│       ├── tui/        Interface terminal OpenTUI/SolidJS (en français, logo ASCII `mAI Code`, sans tips Getting Started)
│       ├── ui/         Composants SolidJS branchés sur `@mdevs/icons/svg/*` et `@mdevs/ui/styles.css`
│       ├── app/        Application Web/Desktop SolidJS (en français `["fr"]`, login OTP mAI unique, commande `/update`)
│       └── desktop/    Enveloppe Electron `mAI Code` (`app.mai.officiel.code`, URI `mai-code://`)
└── desktop/            mAI Desktop v0.9.7 — embarque `build/code-<arch>` + `build/cli-<arch>`, handoff JWT, menus Applications/Tray
tools/mai-rename/       Mapping versionné (`mapping.json`), `denylist.json`, codemod idempotent (`codemod.mjs`)
scripts/
└── update-mai-from-opencode.mjs   Script déterministe de mise à jour upstream (purge + codemod + fusion 3-voies)
```

### Choix UI constaté (`@mdevs/icons` & `@mdevs/ui` sous SolidJS)

L'interface d'OpenCode v2.5.1 repose sur **SolidJS** (et non React). Conformément aux règles du projet :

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
- **Aucune clé fournisseur tierce** : ni écran `/connect`, ni `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `OPENROUTER_API_KEY`, ni offres OpenCode Go/Zen (l'invite de connexion passe exclusivement par **`/login`**). Ces variables d'environnement héritées du shell parent sont explicitement supprimées au démarrage dans `apps/cli/bin/mai.cjs`, `apps/code/packages/ai`, et `apps/desktop/src/{code-launcher,cli-window}.ts`.

### 3.2 Base API mAI, synchronisation Web et quotas

| Paramètre | Comportement |
| --- | --- |
| Base API par défaut | `https://mai-officiel.vercel.app/api/code` (`MAI_CODE_API_BASE` / `MAI_API_BASE` / `MAI_API_URL`) |
| Routes Next.js BFF (`/api/code/*`) | `POST /login`, `POST /verify-login`, `POST /register`, `POST /verify-register`, `POST /resend-code`, `GET /usage`, `GET /v1/models`, `POST /v1/chat/completions`, `POST /v1/responses`, `GET /sync`, `POST /mcp/[target]` |
| Synchronisation Plugins / MCP / Skills | `MaiSyncPlugin` (`packages/core/src/plugin/mai-sync.ts`) interroge `GET /api/code/sync` avec le jeton mAI actif (`/login`, `/logout`, `/reload`), injecte les `skills` en mémoire et monte les serveurs MCP distants `mai_plugins` + `server-<id>` vers `/api/code/mcp/[target]` ; les secrets MCP et jetons OAuth restent déchiffrés **côté serveur Next.js uniquement** (`lib/code/sync.ts`, `lib/code/mcp-gateway.ts`). |
| Stockage du JWT | Desktop : Electron `safeStorage` + handoff via fichier temporaire `0600` (`--mai-session-token-file=…`, supprimé après 120 s) ou `MAI_SESSION_TOKEN` en env enfant ; CLI : stockage `0600` sous `~/.local/share/mai/`. Jamais écrit en clair dans la config versionnée ni dans les logs. |
| Quota hebdomadaire | Vérifié et décompté **côté serveur** sur PostgreSQL Neon (`weekly_usage.tokens_used`, `resolveBillableTotal`) à chaque appel `/v1/chat/completions` et `/v1/responses`. **Zéro appel `/log-usage` côté client** (évite tout double comptage). |
| Base legacy | `https://mai.val.run` reste documentée comme héritée en cours de décommissionnement ; la valeur par défaut cible désormais `/api/code` sur `mai-officiel.vercel.app`. |

---

## 4. Commande `/update`

La commande de mise à jour est unifiée sur les releases GitHub `mDevsLabs/Web` (`https://api.github.com/repos/mDevsLabs/Web/releases/latest`, surchargeable via `MAI_CODE_RELEASES_URL`) — aucun appel aux serveurs upstream OpenCode :

- **CLI** : `mai upgrade` ou `mai update`
- **TUI** : dialogue de mise à jour branché sur `Updater.Service`
- **mAI Code Desktop / Web UI** : commande slash `/update` dans le composeur et lien de téléchargement direct dans **Settings → About**

---

## 5. Renommage et Inventaire de purge

### 5.1 Outils de renommage (`tools/mai-rename/`)

- [`mapping.json`](../../tools/mai-rename/mapping.json) : règles littérales, regex (`mAI Code` pour l'affichage, `MaiCode` pour les préfixes d'identifiants TypeScript) et renommage de chemins ordonnés (`@opencode/` → `@mdevs/mai-`, `opencode-ai` → `@mdevs/mai-cli`, `~/.config/opencode/` → `~/.config/mai/`, `opencode.json(c)` → `mai.json(c)`, `.opencode/` → `.mai/`, `OPENCODE_*` → `MAI_CODE_*`, `ai.opencode.desktop` → `app.mai.officiel.code`), plus `preserveLiterals` pour les dépendances tierces externes (`@opencode/pty`, URLs de licence MIT).
- [`denylist.json`](../../tools/mai-rename/denylist.json) : motifs de fichiers et dossiers purgés, réappliqués avant le codemod lors de chaque mise à jour upstream.
- [`codemod.mjs`](../../tools/mai-rename/codemod.mjs) : script idempotent vérifié en CI par `node tools/mai-rename/codemod.mjs --dir apps/code --check` (`0` diff attendu).

### 5.2 Inventaire de purge (Gardé / Adapté / Supprimé)

| Catégorie | Exemples concrets |
| --- | --- |
| **Gardé** | Moteur agentique (`packages/core`), serveur local/API (`packages/server`), TUI OpenTUI (`packages/tui`), shell éditeur/diff/terminal/fichiers (`packages/app`), enveloppe Electron (`packages/desktop`), support MCP & LSP, `LICENSE`, `NOTICE.md`. |
| **Adapté** | Scope `@mdevs/mai-*`, chemins config `~/.config/mai/` & `.mai/`, `mai.json(c)`, `packages/auth` (OTP mAI + `/usage` + `/sync`), `packages/core` (synchro MCP/plugins/skills, modes `Agent`/`Plan`/`Chat`), `packages/ai` (fournisseur unique `mai` + `sanitizeThirdPartyProviderEnv`), policy `provider.use: deny * / allow mai`, icônes `@mdevs/icons/svg/*` & CSS `@mdevs/ui`, affichage `mAI Code`, UI française (`["fr"]`), `/login`, `/update` vers `mDevsLabs/Web`, accès UI hors connexion sans modèle/envoi + `mai run` protégé, version `0.9.7`. |
| **Supprimé** | `services/**`, `salesforce/**`, `nix/**`, `sdks/**`, `.github/**` upstream, `packages/ai/src/providers/{openai,anthropic,google,openrouter,...}`, `packages/core/src/models-dev/**`, `packages/core/src/plugin/provider/*` tiers, catalogues et prix tiers (`catalog.ts`, `models-snapshot.ts`), écrans `/connect` OAuth tiers, OpenCode Go/Zen, menus Desktop **Pairing** & **Expérimental**, télémétrie/share upstream, 79 SVG fournisseurs tiers & polices `OpenMono`, langues UI autres que le français, tips « Getting Started ». |

---

## 6. Mise à jour depuis upstream (`scripts/update-mai-from-opencode.mjs`)

Le script réalise de façon déterministe :
1. Contrôle de `UPSTREAM.json` et refus strict de `--target latest` et de toute exécution en écriture sur `main` ou `canary`.
2. Récupération shallow du tag/commit de départ et du tag/commit cible dans un répertoire temporaire isolé (`source`, `base` et `target`).
3. Réapplication de `denylist.json` puis `codemod.mjs` (avec vérification d'idempotence) sur les arbres `base` et `target`.
4. Fusion à trois voies (`git merge-file -p --diff3`) avec détection de conflits texte/binaires.
5. Sans conflit (et hors `--dry-run`) : création/bascule vers la branche dédiée `chore/mai-upstream-<version>`, mise à jour de `UPSTREAM.json`, régénération des lockfiles si `package.json` touché, et exécution de `bun run typecheck`. En cas de conflit : arrêt propre (code de sortie `2`), aucun fichier du dépôt modifié, et génération du rapport JSON + lisible en français.

```bash
# Simulation en lecture seule (aucune écriture) + rapport JSON :
node scripts/update-mai-from-opencode.mjs --target v2.5.2 --dry-run --json --report-file /tmp/sync-report.json

# Application sur une branche dédiée chore/mai-upstream-<tag> :
node scripts/update-mai-from-opencode.mjs --target v2.5.2
```

En CI, le job manuel `upstream-sync-check` (`.github/workflows/build.yml` via `workflow_dispatch` avec l'entrée `upstream_target`) exécute le script en `--dry-run --json` et publie `upstream-sync-report.json` en artefact, sans jamais merger ni pousser automatiquement.

---

## 7. Build, Intégration mAI Desktop et CI

### Commandes locales principales

```bash
# Construire la CLI native et vérifier --version / --help / gate auth :
pnpm run build:cli && pnpm --dir apps/cli run test

# Préparer mAI Code + mAI CLI embarqués dans mAI Desktop :
pnpm --dir apps/desktop run prepare:code

# Typecheck complet apps/code (28 paquets) et apps/desktop :
(cd apps/code && bun run typecheck)
pnpm --dir apps/desktop run typecheck && pnpm --dir apps/desktop run build
```

Dans **mAI Desktop (`apps/desktop`)** :
- Le menu **Applications**, le menu système (**Tray**) et le sélecteur d'applications Web proposent **mAI Code** et **mAI CLI**.
- `code-launcher.ts` injecte le jeton de session mAI via `MAI_SESSION_TOKEN` et un fichier temporaire `0600` (`--mai-session-token-file`, supprimé sous 120 s) et supprime toute clé fournisseur tierce.
- Le terminal intégré (`cli-window.ts`) lance le binaire embarqué `build/cli-<arch>/bin/mai` (`Resources/cli/bin/mai` packagé) avec le jeton de session actif (plus jamais `npm install -g @mdevs/mai-cli`).

---

## 8. Migration depuis mAI Coder et dépannage

- **Repris automatiquement** : votre compte mAI (email, mot de passe, OTP), votre forfait (`free` / `plus` / `pro` / `max`), votre quota hebdomadaire de jetons et le catalogue de modèles mAI (`GET /api/code/v1/models`).
- **Abandonné volontairement** : les anciennes clés API locales de fournisseurs tiers (OpenAI, Anthropic, Gemini, OpenRouter…) et les anciens fils de discussion locaux propres à `apps/coder/`.
- **Erreur `401 Session expirée`** : exécutez `mai login` (ou reconnectez-vous depuis mAI Desktop) ; le renouvellement OTP recharge un JWT frais sans effacer vos fichiers locaux.
- **Erreur `429 Quota hebdomadaire atteint`** : consultez votre solde avec `mai usage` ou dans les paramètres mAI ; aucune bascule vers un fournisseur tiers n'est effectuée.
- **Erreur « Binaire mAI CLI introuvable » dans mAI Desktop en dev** : exécutez `pnpm run build:cli` ou `pnpm --dir apps/desktop run prepare:code`.
