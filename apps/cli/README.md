# mAI CLI (`@mdevs/mai-cli`)

Interface en ligne de commande officielle de **mAI Code**, basée sur le fork interne mAI d'OpenCode (`v2.5.1`).

## Authentification unique mAI

`mai` utilise exclusivement votre compte mAI (e-mail / nom d'utilisateur + mot de passe + code OTP par e-mail, et 2FA TOTP si activée) ou le jeton de session transmis par **mAI Desktop**. Aucun fournisseur tiers ni aucune clé API externe n'est accepté.

## Commandes principales

- `mai` : ouvre l'interface terminal mAI Code sur le répertoire courant
- `mai login` / `mai register` / `mai logout` : gestion de la session mAI (stockée localement en mode `0600`)
- `mai whoami` / `mai usage` : identité connectée, forfait et consommation hebdomadaire de jetons
- `mai models` : liste les modèles disponibles sur le fournisseur unique `mai`
- `mai serve` : démarre le serveur local headless mAI Code

## Variables d'environnement principales

- `MAI_CODE_API_BASE` (ou `MAI_API_BASE` / `MAI_API_URL`) : surcharge de l'API mAI (défaut : `https://mai-officiel.vercel.app/api/code`)
- `MAI_SESSION_TOKEN` : jeton JWT transmis par handoff mémoire/processus
