# mAI Desktop

Client Electron qui ouvre **`https://mai-officiel.vercel.app`** dans une fenêtre
de bureau : l'interface et les fonctions IA viennent du site distant. Ce n'est pas
une coquille vide — la fenêtre principale héberge aussi un **terminal natif**
(`node-pty` + xterm.js) lançant le binaire embarqué `mai` (**mAI CLI**), une fenêtre
une fenêtre « À propos », un contrôleur `WebContentsView` (`local-runtime-view.ts`)
relié au serveur local `mai serve` et un mécanisme de recharge à la nouvelle
version Web. Le lien profond `mai://cli` (et `mai://code`) ouvre mAI CLI.

Le payload **mAI CLI** (`mai`) est embarqué dans l'installateur : aucun
téléchargement externe ni installation globale npm supplémentaire n'est
nécessaire au démarrage.

## Démarrer

`apps/desktop` est membre du workspace pnpm racine (`pnpm-workspace.yaml` :
`packages/*`, `apps/*`, `apps/code/packages/*`) et partage le lockfile unique
`pnpm-lock.yaml` à la racine du dépôt. Prérequis : Node.js 24 (`^24.22.3`,
`.nvmrc`), pnpm 10 (`pnpm@10.34.10`) et Bun (pour préparer `apps/code`).

```sh
# Depuis la racine du dépôt
pnpm install
pnpm --dir apps/desktop run generate:icons
pnpm desktop:dev
```

Ou pour compiler depuis la racine du dépôt : `pnpm desktop:build` (les
dépendances compilées `electron`, `esbuild` et `node-pty` sont déclarées dans
`pnpm.onlyBuiltDependencies` du `package.json` racine).

## Compilation

```sh
pnpm run build     # garde de version, tsc, puis bundle du terminal
pnpm run dist      # installateur de la plateforme hôte
```

`dist:win`, `dist:mac` et `dist:linux` produisent les paquets sur leur plateforme
respectivement. `dev`, `pack` et `dist` exécutent d'abord `prepare:code` : ils
compilent le binaire `mai` (`apps/code/packages/cli` → `apps/code/packages/cli/dist/bin/mai` et
`build/cli-<architecture>`), que `extraResources` place dans `Resources/cli`.
La garde `scripts/check-code.mjs` refuse un paquet sans le binaire attendu.

Compiler les dépendances natives demande Python et les outils C++ de Visual Studio
sur Windows, les outils Xcode sur macOS, Python, make et un compilateur C++ sur
Linux. La configuration macOS active `hardenedRuntime: true`, `gatekeeperAssess: true`
et `dmg.sign: true` ; Windows active `verifyUpdateCodeSignature: true`. Les secrets
de signature sont fournis uniquement en CI (`CSC_LINK`, `CSC_KEY_PASSWORD`, `APPLE_ID`,
`APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`, `WIN_CSC_LINK`, `WIN_CSC_KEY_PASSWORD`).
Tant que ces secrets ou la clé publique Ed25519 du manifeste (`PINNED_MANIFEST_PUBLIC_KEY_PEM`
dans `src/updater.ts`) ne sont pas fournis, les artefacts sont annoncés **non signés**
et la vérification automatique des mises à jour échoue fermée.

## Commandes

| Commande | Action |
| --- | --- |
| `pnpm run dev` | Prépare mAI CLI, puis Electron en développement |
| `pnpm run build` | Vérifie l'alignement de version, compile, bundle le terminal |
| `pnpm run pack` / `dist` | Paquet local / installateurs |
| `pnpm run generate:icons` | Régénère `build/` du PNG de la racine (`public/logo.png`) |
| `pnpm run prepare:code` | Compilation et copie du payload mAI CLI seul |

## Deux règles à tenir

- **La version de `apps/desktop/package.json` doit égaler celle du `package.json`
  racine.** `pnpm run build` vérifie cet alignement avant de compiler, et
  `prepare:code` / `check-code.mjs` vérifient la parité avec `apps/code`.
- **Les liens externes HTTP(S) et mail s'ouvrent dans le navigateur système**, et
  les requêtes IPC de lancement de mAI Code et mAI CLI sont réservées à la fenêtre principale.

Le client distant se règle par `MAI_DESKTOP_APP_URL` (une autre instance de déploiement)
et `MAI_DESKTOP_CHANNEL` (`beta` change le titre de la fenêtre). Le lanceur pose
`MAI_CODE_API_BASE` (validée HTTPS + allowlist) et remet le jeton de session via un
fichier aléatoire privé `0600` (`O_EXCL | O_NOFOLLOW`) dans `userData/cli-handoff`
(jamais dans `MAI_SESSION_TOKEN` ni dans `/tmp`), tout en purgeant les clés API
de fournisseurs tiers et cloud. Les liens profonds `mai://cli` demandent une
confirmation native avant tout lancement. Les DevTools sont désactivés en production.

## Recharge à la nouvelle version

La version Web est sondée **toutes les 60 secondes**. Quand une nouvelle
construction est décelée, la recharge n'intervient qu'après **30 secondes sans
activité** suivies de **20 secondes** pendant lesquelles la page est jugée sûre.
Réponses IA, générations, pièces jointes, brouillons et formulaires non enregistrés
retardent donc la recharge. Les changements du runtime Electron, de mAI CLI ou de
mAI Code exigent un nouvel installateur.

CI : [`.github/workflows/build.yml`](../../.github/workflows/build.yml).
