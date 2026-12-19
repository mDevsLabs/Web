---
title: mAI Code, MCP, Plugins, Skills et synchronisation
description: Synchroniser vos plugins, serveurs MCP, skills et modes Agent/Plan entre mAI Web/Cloud, la CLI et l'application mAI Desktop.
category: Applications
order: 2
---

# mAI Code, MCP, Plugins, Skills et synchronisation

**mAI Code** réunit une interface graphique de bureau, une interface terminal interactive (**TUI**) et l'outil en ligne de commande **`mai`**, directement connectés à votre compte mAI Web / Cloud.

## 1. Architecture de configuration

mAI Code fusionne plusieurs sources de configuration :

- **Configuration globale utilisateur** : `~/.config/mai/mai.json` (ou `mai.jsonc`) et préférences TUI dans `~/.config/mai/cli.json`.
- **Configuration par projet** : `mai.json(c)` ou `.mai/mai.json(c)` à la racine du dépôt (surcharge la configuration globale).
- **Synchronisation Cloud / mAI Web** : vos plugins activés, serveurs MCP distants/locaux et skills enregistrés sur mAI Web sont rapatriés via `/api/code/sync` et injectés automatiquement au démarrage ou lors d'un rechargement.

Exemple minimal de fichier `mai.jsonc` :

```jsonc
{
  "$schema": "https://mai-officiel.vercel.app/schemas/mai-code.json",
  "plugins": [],
  "mcp": {
    "servers": {}
  }
}
```

## 2. Modes Agent et Plan

- Le **mode Agent** dispose des autorisations d'exécution adaptées pour modifier les fichiers, appeler vos outils MCP et exécuter des commandes validées.
- Le **mode Plan** oriente les instructions de synchronisation (`?mode=plan`) vers l'analyse, la conception d'architecture et la proposition d'étapes avant toute écriture disque.

## 3. Gérer vos Plugins, MCP et Skills depuis la CLI

### Plugins

```bash
# Lister les plugins locaux et mAI Web
mai plugin list --mai

# Installer puis activer/désactiver un plugin du catalogue Web
mai plugin add <id> --mai
mai plugin enable <id>
mai plugin disable <id>
```

### Serveurs MCP

```bash
# Lister les serveurs MCP locaux et synchronisés depuis mAI Web
mai mcp list --mai

# Ajouter un serveur distant (OAuth ou clé via variable d'environnement)
mai mcp add <nom> --global --url https://exemple.tld/mcp

# Installer ou activer un modèle MCP mAI Web
mai mcp templates
mai mcp install <template-id>
mai mcp enable <serveur>
```

> Pour les secrets en local, utilisez toujours la syntaxe `{env:MA_CLE_API}` plutôt qu'un secret en clair dans `mai.json`.

### Skills

```bash
mai skill templates
mai skill install <template-id>
mai skill list --mai
mai skill enable <skill>
```

## 4. Synchronisation Web / Cloud ↔ Desktop & CLI

1. **Depuis la CLI vers Desktop / serveur local** : toute commande `mai plugin`, `mai mcp` ou `mai skill` modifiant votre compte mAI Web invalide le cache local et demande au serveur Desktop / `mai serve` actif de recharger son état (`location.reload`).
2. **Depuis mAI Web vers Desktop** : lors de la reprise du focus de la fenêtre ou à l'ouverture de l'écran **Extensions**, l'application rafraîchit le bundle Cloud sans redémarrage requis.
3. **Rechargement manuel instantané** : utilisez `mai reload` en CLI ou `/reload` dans la TUI pour forcer la réévaluation immédiate des plugins, MCP, skills et instructions du mode actif.
