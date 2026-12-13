# `@mdevs/mai-cli`

Interface en ligne de commande officielle de **mAI Code** (`mai`), l'assistant de développement terminal et IDE de **mDevsLabs**. Sa version est lue depuis [`package.json`](package.json) et synchronisée avec `apps/code/package.json` via `scripts/admin-versions.ts`.

## Installation rapide (cURL)

```bash
# CLI Terminal (`mai` dans ~/.mai/bin)
curl -fsSL https://mai-officiel.vercel.app/install.sh | bash

# Application Desktop mAI Code + CLI
curl -fsSL https://mai-officiel.vercel.app/install.sh | bash -s -- --desktop
```

## Installation via npm / npx

```bash
npm install -g @mdevs/mai-cli
```

Lors de l'installation, le script `postinstall` télécharge le binaire natif correspondant à votre plateforme (Linux x64/arm64, macOS arm64/x64, Windows x64) depuis les releases GitHub `mDevsLabs/Web` et vérifie son empreinte SHA-256 via `installer-manifest.json`.

Vous pouvez également exécuter `mai` ponctuellement via `npx` :

```bash
npx @mdevs/mai-cli --version
```

## Démarrage rapide

```bash
# Se connecter avec un compte mAI (email + OTP, mot de passe ou 2FA)
mai auth login

# Lancer l'interface interactive TUI dans le projet courant
mai

# Exécuter un prompt en mode non interactif
mai run "Explique l'architecture du dépôt"

# Lister les modèles mAI disponibles
mai models

# Mode Dev : pull upstream, diff des conflits et commandes sauvegardées
mai dev status
mai dev sync
mai dev commands

# Mettre à jour vers la dernière version (auto-mise à jour SHA-256 pour curl/npm/pnpm)
mai upgrade
```

## Configuration & variables d'environnement

- `MAI_CODE_API_BASE` : URL de base de l'API mAI Code (par défaut `https://mai-officiel.vercel.app/api/code`).
- `MAI_SESSION_TOKEN` : jeton de session mAI pour l'authentification non interactive (ex. en CI).
- `MAI_CODE_BIN_PATH` : chemin explicite vers un binaire `mai` personnalisé.
- `MAI_CLI_SKIP_POSTINSTALL=1` : ignore le téléchargement du binaire lors de l'installation npm.
- `MAI_NO_ANIMATIONS=1` / `NO_COLOR=1` : désactive les effets shimmer / animations CLI et TUI.

Le lanceur `bin/mai.cjs` nettoie les variables de clés API tierces avant de démarrer le binaire afin de garantir l'isolation stricte sur le fournisseur souverain `mai`.

## Licence

Distribué sous licence MIT. Voir [LICENSE](./LICENSE) et [NOTICE.md](./NOTICE.md).
