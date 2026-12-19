# mAI Desktop

Client Electron qui ouvre **`https://mai-officiel.vercel.app`** dans une fenêtre
de bureau : l'interface et les fonctions IA viennent du site distant. Ce n'est pas
une coquille vide — la fenêtre principale héberge aussi un **terminal natif**
(`node-pty` + xterm.js) lançant le binaire embarqué `mai` (**mAI CLI**), une fenêtre
« À propos », l'interface locale **mAI Code** intégrée pour Agent et Plan
(`WebContentsView` reliée au serveur local `mai serve`, `apps/code`) et un
mécanisme de recharge à la nouvelle version Web. Le lien profond `mai://code`
ouvre le mode Agent local ; `mai://cli` ouvre mAI CLI.

Les payloads **mAI Code** et **mAI CLI** (`mai`) sont embarqués dans
l'installateur : aucun téléchargement externe ni installation globale npm
supplémentaire n'est nécessaire au démarrage.

## Démarrer

`apps/desktop` n'est pas un membre du workspace pnpm racine : pnpm 10, son propre
`pnpm-workspace.yaml` et son propre lockfile. Prérequis : Node.js 24 ou supérieur
et Bun (pour préparer `apps/code`).

```sh
pnpm install
pnpm run generate:icons
pnpm run dev
```

Ou depuis la racine du dépôt : `pnpm desktop:dev`, `pnpm desktop:build`.

## Compilation

```sh
pnpm run build     # garde de version, tsc, puis bundle du terminal
pnpm run dist      # installateur de la plateforme hôte
```

`dist:win`, `dist:mac` et `dist:linux` produisent les paquets sur leur plateforme
respectivement. `dev`, `pack` et `dist` exécutent d'abord `prepare:code` : ils
compilent le binaire `mai` (`apps/code/packages/cli` → `apps/code/packages/cli/dist/bin/mai` et
`build/cli-<architecture>`) ainsi que le **runtime Electron complet de mAI Code**
(`apps/code/packages/desktop` → `build/code-<architecture>`), que `extraResources`
place dans `Resources/code` et `Resources/cli`.
La garde `scripts/check-code.mjs` refuse un paquet sans les binaires attendus.

Compiler les dépendances natives demande Python et les outils C++ de Visual Studio
sur Windows, les outils Xcode sur macOS, Python, make et un compilateur C++ sur
Linux. **Aucune signature** n'est configurée : `identity: null`,
`hardenedRuntime: false`, `publish: null`.

## Commandes

| Commande | Action |
| --- | --- |
| `pnpm run dev` | Prepare mAI Code & mAI CLI, puis Electron en développement |
| `pnpm run build` | Vérifie l'alignement de version, compile, bundle le terminal |
| `pnpm run pack` / `dist` | Paquet local / installateurs |
| `pnpm run generate:icons` | Régénère `build/` du PNG de la racine (`public/logo.png`) |
| `pnpm run prepare:code` | Compilation et copie des payloads mAI Code et mAI CLI seuls |

## Deux règles à tenir

- **La version de `apps/desktop/package.json` doit égaler celle du `package.json`
  racine.** `pnpm run build` vérifie cet alignement avant de compiler, et
  `prepare:code` / `check-code.mjs` vérifient la parité avec `apps/code`.
- **Les liens externes HTTP(S) et mail s'ouvrent dans le navigateur système**, et
  les requêtes IPC de lancement de mAI Code et mAI CLI sont réservées à la fenêtre principale.

Le client distant se règle par `MAI_DESKTOP_APP_URL` (une autre instance de déploiement)
et `MAI_DESKTOP_CHANNEL` (`beta` change le titre de la fenêtre). Le lanceur pose
`MAI_CODE_API_BASE`, `MAI_SESSION_TOKEN` et un fichier jeton temporaire `0600`
(`--mai-session-token-file=...`) tout en purgeant les clés API de fournisseurs tiers.

## Recharge à la nouvelle version

La version Web est sondée **toutes les 60 secondes**. Quand une nouvelle
construction est décelée, la recharge n'intervient qu'après **30 secondes sans
activité** suivies de **20 secondes** pendant lesquelles la page est jugée sûre.
Réponses IA, générations, pièces jointes, brouillons et formulaires non enregistrés
retardent donc la recharge. Les changements du runtime Electron, de mAI CLI ou de
mAI Code exigent un nouvel installateur.

CI : [`.github/workflows/build.yml`](../../.github/workflows/build.yml).
