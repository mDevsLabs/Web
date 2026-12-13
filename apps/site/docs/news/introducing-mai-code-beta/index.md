# mAI Code passe en bêta avec la version 0.9.8

Nous ouvrons aujourd'hui la bêta publique de **mAI Code**, l'atelier de développement intégré de l'écosystème mAI, accompagné du passage de l'ensemble de la plateforme en version **0.9.8** et du lancement du paquet npm unifié **`@mdevs/mai-cli`**.

Conçu directement dans `apps/code`, **mAI Code** rassemble une application de bureau Electron native, une interface Web SolidJS, une interface terminal interactive (TUI) et un outil en ligne de commande (`mai`) adossés au fournisseur souverain **mAI** et à la synchronisation de votre espace mAI Web.

---

## Une base unique pour le bureau, le navigateur et le terminal

Avec **mAI Code (Bêta)**, l'ancien wrapper séparé laisse place à une architecture unifiée autour d'un seul cœur d'agent :

- **Application de bureau native** : packagée sous `apps/code/packages/desktop` avec prise en charge macOS, Windows et Linux, et intégrée directement dans **mAI Desktop** (`apps/desktop`) pour passer du chat web au poste de code en un clic.
- **TUI et CLI natifs (`mai`)** : compilés depuis `apps/code/packages/cli` pour offrir une expérience fluide dans le terminal tout comme en exécution non interactive (`mai run`).
- **Interface SolidJS partagée** : rendue localement sans télémétrie ni fuite de configuration vers des fournisseurs tiers.

---

## Distribution npm directe avec `@mdevs/mai-cli`

Vous pouvez désormais installer et lancer `mai` directement depuis npm :

```bash
npm install -g @mdevs/mai-cli
mai auth login
mai
```

Le paquet `@mdevs/mai-cli` n'embarque aucune dépendance tierce superflue :

1. À l'installation, son script `postinstall` résout automatiquement l'archive correspondant à votre système (Linux x64/arm64, macOS arm64/x64, Windows x64) depuis les releases GitHub **`mDevsLabs/Web`**.
2. Chaque archive est contrôlée par empreinte **SHA-256** via `installer-manifest.json` avant son installation locale.
3. Au lancement, `bin/mai.cjs` nettoie les variables d'environnement de clés API tierces héritées du shell parent afin d'assurer une utilisation exclusive de votre session mAI (`MAI_SESSION_TOKEN` ou connexion interactive).

Les commandes principales restent concises et prévisibles :

- `mai auth login` / `mai auth logout` : authentification mAI (e-mail + code OTP, mot de passe ou 2FA) et gestion de session.
- `mai` : ouverture de l'interface interactive TUI dans le dépôt courant.
- `mai run "<instruction>"` : exécution scriptable en ligne de commande.
- `mai models` : consultation des modèles mAI accessibles selon votre forfait.
- `mai upgrade` : mise à jour directe du binaire installé vers la dernière release disponible.

---

## Pensé pour votre espace mAI Web

mAI Code ne vit pas isolé du reste de la plateforme :

- **Modes de travail** : basculez selon le contexte entre **Agent** (implémentation autonome), **Plan** (cadrage et vérification) et **Chat** (discussion technique).
- **Synchronisation MCP, plugins et skills** : retrouvez vos serveurs MCP, vos extensions et vos instructions configurés sur mAI Web sans ressaisie manuelle.
- **Identité visuelle unifiée** : dès la **0.9.8**, l'ensemble des fenêtres natives de `apps/desktop` et les icônes dédiées du renderer `mAI Code` adoptent le catalogue SVG **`@mdevs/icons`**.

---

## Essayer la bêta dès maintenant

Pour découvrir **mAI Code (Bêta)** dès aujourd'hui :

- Installez le CLI via `npm install -g @mdevs/mai-cli` (Node.js >= 20 requis).
- Ou téléchargez l'installateur **mAI Desktop** / **mAI Code** correspondant à votre plateforme depuis la page [Téléchargements](/site/downloads).

N'hésitez pas à nous faire part de vos retours sur cette phase bêta : les prochaines itérations de la série **0.9.x** continueront de consolider les performances de l'agent, l'expérience multi-fichiers et l'intégration bureau.
