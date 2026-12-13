# mAI Code — règles pour les agents

`apps/code` est le cœur de **mAI Code** : l'application de développement assistée
par agent (interface Web, application de bureau Electron, TUI et CLI `mai`), un
fork interne d'OpenCode `v2.5.1` adapté à la plateforme mAI. Le code est en
anglais (identifiants, commentaires de code amont), la **documentation de ce
dépôt est en français**, et l'**interface est en anglais** (voir §8).

Ce fichier donne les règles qui valent pour tout le dossier. Les règles d'un
paquet sont dans son `AGENTS.md` : elles ont priorité pour leur zone et ne se
recopient pas ici.

| Où lire quoi                                        | Fichier                                                      |
| --------------------------------------------------- | ------------------------------------------------------------ |
| Présentation du dépôt, paquets, flux                | [`docs/README.md`](docs/README.md)                           |
| Chaque dossier, paquet par paquet                   | [`docs/ARBORESCENCE.md`](docs/ARBORESCENCE.md)               |
| Une fiche par paquet                                | [`docs/packages/`](docs/packages/README.md)                  |
| Forfaits, quota, routes `/api/code`                 | [`docs/PRODUIT.md`](docs/PRODUIT.md)                         |
| Vue produit, intégration mAI, synchronisation amont | [`../../docs/4-code/README.md`](../../docs/4-code/README.md) |
| Règles d'un paquet                                  | `packages/<paquet>/AGENTS.md`                                |

## 1. Ce dossier n'est pas le workspace pnpm racine

- **Bun 1.4.4** (`packageManager`), workspaces `packages/*`, versions regroupées
  dans le **catalogue** du `package.json` racine, installation exacte
  (`exact = true`) et délai minimal de publication (`minimumReleaseAge`).
- **Ne jamais lancer `pnpm` ici.** À la racine du dépôt mAI, `biome.jsonc`
  exclut `apps` : `pnpm check`, `pnpm fix` et `pnpm typecheck` **ne couvrent pas
  ce dossier**. Les commandes valides sont celles de `apps/code` (§5).
- `bun install` à la racine de `apps/code` (le `postinstall` exécute
  `fix-node-pty` dans `packages/core`).
- Ne pas éditer `bun.lock` à la main. Une dépendance nouvelle passe par le
  catalogue (`workspaces.catalog`) ou par une version exacte. Un correctif
  d'une dépendance transitive va dans `patches/` **et** dans
  `patchedDependencies`.

## 2. Provenance, licence, renommage

- Amont épinglé par [`UPSTREAM.json`](UPSTREAM.json) :
  `anomalyco/opencode` `v2.5.1`, commit
  `d98c6c183c72d0f9aa66108721b2a27c04936df2`, **licence MIT**.
- [`LICENSE`](LICENSE) et [`NOTICE.md`](NOTICE.md) restent : la mention MIT
  d'origine et les attributions (`@mdevs/icons` → Lucide/Tabler) ne se retirent
  jamais, y compris dans la boîte **About / Notices** de l'interface.
- Le renommage est **déterministe** : `tools/mai-rename/mapping.json`,
  `denylist.json` et `codemod.mjs`, pilotés par
  `scripts/update-opencode.mjs` (à la racine du dépôt mAI). Ne pas
  renommer à la main, ni dans un sens ni dans l'autre, et ne pas réintroduire
  `opencode` / `open-code` dans un identifiant, un chemin, une variable, un
  schéma d'URL ou un texte visible.
- Les arbres purgés (`services/**`, `.github/**`, `sdks/**`, les répertoires
  de fournisseurs tiers, les catalogues et grilles de prix tiers) ne
  reviennent pas. Ce dossier n'a pas de workflow propre : la CI de la racine
  mAI installe, vérifie les types, teste et compile `apps/code`.

## 3. Un seul fournisseur : mAI

| Point                                             | Autorité                                    |
| ------------------------------------------------- | ------------------------------------------- |
| Politique (`provider.use : deny *`, `allow mai`)  | `packages/core/src/config/plugin/policy.ts` |
| Fournisseur `mai` (modèles, capacités, variantes) | `packages/core/src/plugin/provider/mai.ts`  |
| Adaptateur OpenAI-compatible                      | `packages/ai/src/providers/mai.ts`          |
| Client OTP, jeton, base d'API, nettoyage d'env    | `packages/auth`                             |

- L'interface ne connaît qu'un fournisseur, `mai`, en OpenAI-compatible, sur
  `<base>/v1`, authentifié par le JWT de session (`MAI_SESSION_TOKEN`).
- **Aucune clé tierce.** `sanitizeThirdPartyProviderEnv`
  (`packages/auth/src/env-sanitize.ts`) supprime les variables OpenAI,
  Anthropic, Google, OpenRouter, Groq, etc. héritées du shell parent, au
  démarrage et dans les sous-processus. Un ajout de fournisseur, un écran
  `/connect` ou une variable de clé tierce **casse le produit**.
- Le catalogue vient de `GET /v1/models`, avec un repli local
  (`mai-2`, `mai-2-mini`, `mai-2.5-omni`). Ne pas inventer d'identifiant de
  modèle : un modèle inconnu est refusé par le serveur.
- Le **quota hebdomadaire est compté côté serveur** (`weekly_usage`,
  `resolveBillableTotal`). Le client lit `GET /usage` et n'écrit **aucun**
  compteur : pas de route `/log-usage` côté client, pas de double comptage.

## 4. Authentification et secrets

- Connexion **OTP mAI** (email ou identifiant, puis code OTP ou TOTP) :
  `mai auth login|register|logout|whoami|usage`, alias `mai login`,
  `mai register`, `mai logout`, `mai whoami`, `mai usage`.
- Le jeton arrive par `MAI_SESSION_TOKEN` ou par le fichier de passation
  Electron (`readSessionTokenFromHandoff`, fichier `0600` ; c'est mAI Desktop
  qui le supprime au bout de 120 s, la lecture ne le fait pas). Le stockage CLI
  est en `0600` sous le dossier de données.
- **Un jeton ne s'écrit jamais** dans un log, un message d'erreur, un test, une
  capture ou un fichier de configuration versionné.
- Pas de session ⇒ refus explicite (`mai login` requis). Jamais de repli
  silencieux sur un compte de service, une clé d'instance ou un fournisseur
  tiers.

## 5. Commandes

```bash
cd apps/code
bun install                     # postinstall : fix-node-pty
bun run dev                     # CLI + TUI depuis les sources
bun run dev:web                 # interface Web (Vite)
bun run dev:desktop             # Electron
bun run typecheck               # turbo typecheck (tous les paquets, concurrence 3)
bun run typecheck:tsc           # même périmètre avec tsc (contrôle officiel des types)
```

- **Tests : uniquement dans le paquet concerné.** `bun run test` à la racine de
  `apps/code` échoue volontairement, et `bunfig.toml` pointe `[test] root` vers
  `./do-not-run-tests-from-root`, un dossier qui n'existe pas.
  Exemples : `(cd packages/core && bun run test)`,
  `(cd packages/cli && bun run test)`,
  `(cd packages/app && bun run test:unit)`.
- Interface locale : serveur d'arrière-plan `bun dev serve --port 4096` (depuis
  `apps/code`), application `bun dev -- --port 4444` (depuis `packages/app`),
  puis `http://localhost:4444`. `bun run dev:web` passe par le proxy de
  `app.mai-officiel.vercel.app` : les changements d'interface ne s'y voient pas.
- Livraison : `(cd packages/cli && bun run build)` puis
  `(cd packages/desktop && bun run build && bun run pack)`.

## 6. Les tests

La règle complète est dans `packages/app/AGENTS.md` (« Tests »). À retenir :

- Un test doit **payer son entretien** : quel contrat observable il protège,
  quelle régression crédible le fait échouer, pourquoi aucun test existant ne la
  couvre déjà. Sans les trois réponses, ne pas l'écrire.
- **Un contrat, un propriétaire** : la suite gardienne d'une aire
  (`packages/app/e2e/regression/`) ou le test unitaire du module qui possède le
  contrat. Pas de doublon entre les deux.
- Pas de **couture de test** dans le code de production (`now`, `delay`,
  `budget`, export de test, attribut `data-*` dédié). Le temps se contrôle avec
  `setSystemTime` de `bun:test`.
- Un test doit pouvoir échouer : pas d'assertion sur une valeur que le code
  testé a produite, pas de mock du comportement asserté.
- `bun run typecheck` ne couvre pas les fichiers de test de `packages/desktop` :
  lancer `bun test <fichier>` sur chaque fichier touché.
- Les repères de performance vivent dans `packages/*/perf/` et se mesurent avec
  strobe (`packages/app/perf/README.md`). Un benchmark ne prouve pas une
  correction, et la CI ne les exécute pas.

## 7. Règles d'interface transversales

Elles sont écrites **une fois**, dans `packages/app/AGENTS.md`, et s'appliquent
à `app`, `ui`, `session-ui`, `gui-plugins` et `desktop`. Ne pas les recopier ni
les contredire dans un paquet :

- **SolidJS** : `createStore` plutôt que plusieurs `createSignal` ; on dérive,
  on ne synchronise pas par effet ; pas de déstructuration de props.
- **Machines à états** : tout cycle de vie (chargement, envoi, connexion,
  reprise, glisser, révélation, fermeture) est une union discriminée avec un
  `transition` pur, des sélecteurs pour l'interface, et un pilote en bordure.
- **Suspense** : toute lecture asynchrone en rendu est gardée par
  `state === "ready" || state === "refreshing"`. Sans garde, l'écran clignote.
- **Chargement** : le `Spinner` en points = l'IA travaille. Tout le reste
  (page, panneau, recherche, connexion, envoi) utilise `Loader`.
- **Typographie** : `--line-height-compact` (16 px) pour le texte compact de
  13 px, `--line-height-base` (20 px) sinon. Jamais `leading-none`.
- **Polices** : trois rôles (interface, code, terminal) lus depuis les
  variables CSS (`--font-family-sans`, `--font-family-mono`, `appearance.font`
  du terminal). Jamais de famille littérale. Les faces sont déclarées par le
  design system `@mdevs/ui` (racine mAI, `packages/ui/src/styles.css`, Inter
  dans `packages/ui/src/fonts/`). `packages/app/src/index.css` ne déclare
  **aucun** `@font-face` : ne pas en ajouter ici.
- **Défilement** : `overflow-y-auto` + `min-h-0` pour les pages ; `MenuScroll`
  pour les menus ; `data-scrollable` sur chaque conteneur ; jamais
  `scrollbar-width: thin`.
- **Timeline** : les règles de stabilité (lecture par mémo, `preventScroll`,
  écritures de défilement regroupées, sélecteurs `:has()` terminés sur
  l'élément, pas de `:has(style)`) sont contractuelles ; chaque règle vient
  d'une régression livrée.
- **Origines non sûres** : le Web est servi en HTTP sur un LAN ou Tailscale.
  Jamais `crypto.randomUUID()` directement : `uuid()` de
  `@mdevs/mai-util/uuid`.

## 8. i18n : interface et documentation en français

- `packages/app/src/runtime/i18n/language.tsx` déclare
  `const LOCALES: readonly Locale[] = ["fr"]` : l'interface est intégralement en
  français (`fr`), et le sélecteur de langue n'apparaît que si plus d'une locale est
  déclarée (`language.locales.length > 1`).
- **Toute copie visible passe quand même par une clé i18n** (texte, libellé,
  infobulle, état vide, erreur affichée, menu natif, plugins GUI). Une chaîne en
  dur rend la maintenance impossible ; c'est la règle héritée des `AGENTS.md`.
- Le pluriel passe par `language.plural(baseKey, count)` ou
  `language.t(...)` avec une clé au pluriel, jamais par une catégorie choisie à
  la main (`.one`, `.other`).
- **La documentation et la copie produit sont en français** : ce fichier, `docs/`,
  `NOTICE.md`, `docs/4-code/` à la racine mAI, la CLI, la TUI et l'interface web/desktop.
  Les commentaires de code nouveaux sont en français.
- `@mdevs/mai-locale` fournit les utilitaires de locale (liste, négociation
  `Accept-Language`, cookie, sens RTL) ; ce n'est pas le catalogue de
  traduction de l'application.

## 9. Base locale : SQLite ≤ 3.39.4

- Sur macOS, `bun:sqlite` charge la bibliothèque du système : **3.39.4** est le
  plancher (macOS 13.0, la plus ancienne version que Bun accepte).
- Ne pas utiliser de SQL plus récent : `concat()` et `string_agg()` datent de
  3.44, les fonctions `jsonb` de 3.45, `->` / `->>` / `unixepoch()` de 3.38.
- Les tests unitaires (Linux, Windows) ne voient pas cette contrainte : le
  SQLite embarqué y est récent. Une régression macOS est déjà passée par là
  (v2.4.0, sessions cassées sur macOS 12).
- Détail et exceptions : `packages/core/AGENTS.md`.

## 10. Fichiers générés

Corriger **la source**, jamais la sortie :

| Sortie                                | Commande                      | Source                                            |
| ------------------------------------- | ----------------------------- | ------------------------------------------------- |
| Client typé (`packages/client`)       | `bun run generate`            | `packages/protocol`                               |
| OpenAPI + skill API mAI               | `bun run generate` (protocol) | groupes `HttpApi`                                 |
| Catalogue d'icônes du SDK             | `bun run generate` (plugin)   | `packages/ui/src/icons/catalog.ts`                |
| Noms de types d'icônes (vérification) | `bun run typecheck`           | `packages/gui-plugins/src/icon-name.typecheck.ts` |

Une modification du protocole se fait dans les groupes `packages/protocol`, puis
le client est régénéré : le SDK et le protocole ne se corrigent pas à la main.

## 11. Ce qui est interdit

- Ajouter un fournisseur d'IA, une clé d'API tierce, un écran de connexion
  fournisseur, une télémétrie ou un partage de session vers un serveur tiers.
- Lancer `pnpm`, `pnpm check`, `pnpm fix`, `pnpm typecheck`, ou `bun run test`
  depuis la racine de `apps/code`.
- Modifier `node_modules`, `patches/` ou `bun.lock` pour contourner un type ou
  un test.
- Écrire un jeton, un mot de passe ou un secret dans un fichier suivi par git
  (`mai.json` local est ignoré, `.env*` aussi : ne pas les committer).
- Dupliquer une règle de `packages/app/AGENTS.md` dans un autre paquet : y
  renvoyer.
- Renommer un paquet, un identifiant ou un chemin sans passer par
  `tools/mai-rename` : la prochaine synchronisation amont le réécrirait.

## 12. Avant de dire « fini »

1. `bun run typecheck` passe dans `apps/code` (ou au minimum les paquets
   touchés, via `bun turbo typecheck --filter=<paquet>`).
2. Les tests du ou des paquets touchés passent, lancés **depuis leur dossier**.
3. Si l'arborescence ou un rôle de paquet change, mettre à jour
   [`docs/ARBORESCENCE.md`](docs/ARBORESCENCE.md) et le `AGENTS.md` du paquet.
4. Si un contrat mAI change (auth, quota, base d'API, mise à jour), mettre à jour
   `docs/4-code/README.md` **et** le `NOTICE.md` si les attributions changent.
5. Dire ce qui a été vérifié et ce qui ne l'a pas été. Un typecheck ne prouve
   pas qu'une interface fonctionne : le préciser.
