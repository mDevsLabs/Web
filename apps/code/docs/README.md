# mAI Code — documentation du dépôt `apps/code`

**mAI Code** est l'outil de développement assisté par agent de la plateforme
mAI : un moteur d'agent, un serveur local, une CLI et une TUI, une interface Web
et une application de bureau. Ce dossier contient tout le code de l'outil.

- **Version** : détectée dynamiquement depuis [`apps/code/package.json`](../package.json) (synchronisée sur les 38 `package.json` du monorepo via [`scripts/admin-versions.ts`](../../../scripts/admin-versions.ts)).
- **Provenance** : fork interne d'**OpenCode** `v2.5.1`
  (`anomalyco/opencode`, commit épinglé dans [`UPSTREAM.json`](../UPSTREAM.json)),
  licence **MIT** conservée ([`LICENSE`](../LICENSE),
  [`NOTICE.md`](../NOTICE.md)).
- **Adaptation mAI** : un seul fournisseur d'IA (`mai`), une seule
  authentification (OTP mAI), un seul catalogue de modèles. Aucune clé
  fournisseur tierce n'est acceptée ni utilisée.
- **Règles pour les agents** : [`../AGENTS.md`](../AGENTS.md). Ce fichier-ci
  décrit ; l'autre impose.
- **Documentation des dossiers** : [`ARBORESCENCE.md`](ARBORESCENCE.md).
- **Une fiche par paquet** : [`packages/`](packages/README.md).
- **Forfaits, quota, routes `/api/code`** : [`PRODUIT.md`](PRODUIT.md).

La vue produit et l'intégration à la plateforme (Desktop, CLI embarquée,
synchronisation amont, purge) sont décrites dans
[`docs/4-code/README.md`](../../../docs/4-code/README.md).

---

## 1. Place dans le dépôt mAI

Le dépôt mAI est une application Next.js (`app/`, `lib/`, `components/`) qui
porte la plateforme. `apps/code` n'est pas un paquet du workspace pnpm, mais ses
paquets `apps/code/packages/*` en sont membres (`pnpm-workspace.yaml`) :

| Aspect        | Racine mAI                | `apps/code`                                                                                         |
| ------------- | ------------------------- | --------------------------------------------------------------------------------------------------- |
| Gestionnaire  | pnpm                      | **pnpm** (`apps/code/packages/*` dans le workspace racine) + **Bun 1.4.4** (tests et builds natifs) |
| Orchestration | Next.js                   | **Turbo** (`turbo.json`)                                                                            |
| Lint / format | Biome (`ultracite`)       | **Biome local** (`apps/code/biome.jsonc`, `pnpm run check`)                                         |
| Tests         | vitest + playwright       | `bun test` + playwright, **par paquet**                                                             |
| Base          | PostgreSQL Neon (Drizzle) | **SQLite local** (Drizzle, `packages/core/src/database`)                                            |

Conséquence pratique : malgré cette appartenance au workspace, `pnpm check`,
`pnpm fix` et `pnpm typecheck` à la racine ne couvrent pas `apps/code`
(exclusions Biome et tsconfig) ; `apps/code` a ses propres commandes
`pnpm run check`, `pnpm run typecheck` et `pnpm run typecheck:tsc` (ou
`pnpm check:code` / `pnpm typecheck:code` depuis la racine). `bun run test` à la racine de `apps/code`
échoue volontairement. Les commandes utiles sont en §3.

Les paquets `@mdevs/icons` et `@mdevs/ui` (design system de la plateforme)
restent à la racine du dépôt et sont référencés en `file:` par `packages/app`
et `packages/ui`.

---

## 2. Architecture

```
             ┌──────────────────────── interface ────────────────────────┐
             │  app (Web + Desktop)   tui (terminal)   cli (binaire `mai`) │
             └───────────────┬───────────────┬───────────────┬───────────┘
                             │               │               │
                        client (contrat + transports Effect / Promise / Solid)
                             │
                          server  ──  protocol (HttpApi)  ──  schema (contrats)
                             │
                           core  ──  ai (protocoles, fournisseur `mai`)
                             │
                 auth (OTP, jeton, base d'API) · plugin (SDK) · util
```

- **`schema` → `protocol` → `server`** : les contrats d'abord, la surface HTTP
  ensuite. Le client typé est **généré** depuis `protocol`.
- **`core`** possède le moteur : sessions, outils, permissions, MCP, LSP,
  instantanés Git, PTY, base SQLite, politique de configuration.
- **`ai`** possède les protocoles de modèle. Le fournisseur `mai` y est un
  adaptateur OpenAI-compatible authentifié par le jeton de session.
- **Les interfaces** (`app`, `cli`) ne parlent au moteur que par le serveur
  local (`client`). `tui` fait exception : il importe `@mdevs/mai-core` dans
  deux fichiers seulement (`component/dialog-worktree-name.tsx`,
  `config/flag.ts`). Ne pas élargir ce couplage.

### Deux modes d'exécution

1. **Service d'arrière-plan** (par défaut) : la CLI démarre ou rejoint un
   serveur `mai serve` local, puis la TUI ou l'interface Web s'y connectent.
   `--standalone` démarre un serveur privé pour la durée de la commande.
2. **Serveur distant** : `--server <url>` (ou `mai serve` exposé) permet à
   l'interface Web et à l'application de bureau de viser un autre serveur, y
   compris par tunnel (`packages/cli/src/services/remote-tunnel.ts`).

---

## 3. Commandes

Toutes se lancent depuis `apps/code` (les dépendances viennent du `pnpm install`
à la racine du dépôt).

```bash
pnpm run check                 # Biome (apps/code/biome.jsonc)
pnpm run typecheck             # turbo typecheck, 3 en parallèle
pnpm run typecheck:tsc         # même périmètre avec tsc
bun run dev                    # CLI/TUI depuis les sources
bun run dev:web                # interface Web (Vite)
bun run dev:desktop            # application Electron
bun run dev:vite               # hôte Vite de l'interface (conditions navigateur)
```

Interface locale, deux processus :

```bash
bun dev serve --port 4096                    # depuis apps/code
(cd packages/app && bun dev -- --port 4444)  # puis http://localhost:4444
```

Tests, **dans le paquet** :

| Paquet                                                 | Commande                                                                  |
| ------------------------------------------------------ | ------------------------------------------------------------------------- |
| `core`                                                 | `bun run test` (`script/test.ts`)                                         |
| `server`                                               | `bun run test` (délègue à `core/script/test.ts`)                          |
| `cli`, `tui`                                           | `bun run test`                                                            |
| `app`                                                  | `bun run test:unit`, `test:browser`, `test:e2e` (voir la note ci-dessous) |
| `desktop`, `plugin`, `ui`, `session-ui`, `gui-plugins` | `bun run test` / `bun test <fichier>`                                     |

Livraison :

```bash
(cd packages/cli && bun run build)                 # binaire natif `mai`
(cd packages/desktop && bun run build && bun run pack)
```

Génération (voir `../AGENTS.md` §10) : `bun run generate` dans `packages/client`,
`packages/protocol` et `packages/plugin`.

---

## 4. Les paquets

Vingt-neuf paquets : 28 `@mdevs/mai-*` et `@mdevs/cli`. Chaque paquet a sa fiche dans
[`packages/`](packages/README.md) (rôle, structure de `src/`, commandes,
pièges) ; la carte structurelle est dans [`ARBORESCENCE.md`](ARBORESCENCE.md).
Les liens ci-dessous ne sont qu'un index par famille.

**Socle** : [`schema`](packages/schema.md), [`protocol`](packages/protocol.md),
[`server`](packages/server.md), [`core`](packages/core.md), [`ai`](packages/ai.md),
[`auth`](packages/auth.md), [`client`](packages/client.md), [`sdk`](packages/sdk.md),
[`codemode`](packages/codemode.md), [`util`](packages/util.md).

**Interfaces** : [`app`](packages/app.md), [`session-ui`](packages/session-ui.md),
[`ui`](packages/ui.md), [`tui`](packages/tui.md), [`cli`](packages/cli.md),
[`desktop`](packages/desktop.md), [`plugin`](packages/plugin.md),
[`gui-plugins`](packages/gui-plugins.md), [`plugin-browser`](packages/plugin-browser.md).

**Rendu** : [`latex`](packages/latex.md), [`merman`](packages/merman.md),
[`patchmark`](packages/patchmark.md).

**Outillage** : [`http-recorder`](packages/http-recorder.md),
[`httpapi-codegen`](packages/httpapi-codegen.md), [`script`](packages/script.md),
[`simulation`](packages/simulation.md), [`locale`](packages/locale.md),
[`theme`](packages/theme.md), [`nav-menus`](packages/nav-menus.md).

---

## 5. Authentification, modèles et quota

| Élément     | Valeur                                                                                                                                                                     |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Base d'API  | `https://mai-officiel.vercel.app/api/code` (surcharge : `MAI_CODE_API_BASE`, `MAI_API_BASE`, `MAI_API_URL`)                                                                |
| Surface v1  | `<base>/v1` : `chat/completions`, `models`                                                                                                                                 |
| Jetons      | OTP email/TOTP, puis JWT de session dans `MAI_SESSION_TOKEN` ou le fichier de passation                                                                                    |
| Stockage    | Fichier `0600` (données utilisateur) ; jamais dans la configuration suivie                                                                                                 |
| Modèles     | `GET /v1/models` une fois connecté (repli local mAI-3 `mai-3-omni`, `mai-3-omni-oss` et alias historiques si réseau indisponible en session) ; aucun modèle hors connexion |
| Quota       | Hebdomadaire, compté **serveur** ; le client lit `GET /usage`                                                                                                              |
| Mise à jour | `/update` (interface), `mai upgrade` / `mai update` (CLI), releases `mDevsLabs/Web`                                                                                        |

La politique de configuration refuse tout fournisseur autre que `mai`
(`provider.use : deny *`, `allow mai`) : un greffon qui ajoute un fournisseur
est filtré, pas exécuté.

### Variables d'environnement

| Variable                                                  | Effet                                                                 |
| --------------------------------------------------------- | --------------------------------------------------------------------- |
| `MAI_CODE_API_BASE`, `MAI_API_BASE`, `MAI_API_URL`        | Base d'API mAI (défaut : `https://mai-officiel.vercel.app/api/code`). |
| `MAI_SESSION_TOKEN`                                       | Jeton de session fourni par mAI Desktop ou par la CI.                 |
| `MAI_SESSION_FILE`                                        | Chemin explicite du fichier de session (stockage CLI).                |
| `MAI_CODE_CHANNEL`, `MAI_CODE_VERSION`, `MAI_CODE_TARGET` | Identité, version et cible native d'un build de bureau.               |
| `MAI_CODE_CLIENT`                                         | Client annoncé au serveur (ex. `desktop`, sidecar WSL).               |
| `MAI_CODE_SERVER_PASSWORD`                                | Mot de passe du serveur exposé par le sidecar WSL.                    |

`test:components` est déclaré dans `packages/app` et `packages/session-ui`, mais
son fichier `playwright.components.config.ts` est absent : la commande échoue.
Voir `ARBORESCENCE.md` §7.

---

## 6. Ce qui distingue ce fork

- **Un fournisseur, une authentification** : pas d'écran `/connect`, pas de clé
  d'API fournisseur, pas de catalogue de prix tiers.
- **Interface en français uniquement** (`LOCALES = ["fr"]`), documentation et diagnostics en français.
- **Mode Dev & animations** : route `/dev`, dialogue `/dev` en TUI, `mai dev status|sync|commands`, diff 3-voies `@pierre/diffs`, commandes sauvegardées, shimmer wave CLI/TUI et primitives CSS/motion Web.
- **Installeur `curl` & mises à jour** : `curl -fsSL https://mai-officiel.vercel.app/install.sh | bash` (vérification SHA-256 contre `installer-manifest.json`), `mai upgrade` et `electron-updater` configurés sur `mDevsLabs/Web`.
- **Identité mAI** : icônes `@mdevs/icons`, socle CSS `@mdevs/ui`, nom de
  configuration `mai.json(c)`, dossiers `~/.config/mai/` et `.mai/`, variables
  `MAI_CODE_*`, schéma d'URL `mai-code://`.
- **Mise à jour interne** : releases `mDevsLabs/Web`, jamais les serveurs
  amont.
- **Pas de CI propre** : les workflows de vérification vivent à la racine mAI.

Une modification de ces éléments passe par les outils de renommage
(`tools/mai-rename`) et par une mise à jour documentée de
`docs/4-code/README.md`, jamais par une édition ponctuelle.
