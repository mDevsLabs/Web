---
title: Guide de la CLI mAI (`@mdevs/cli`)
description: Commandes essentielles pour piloter mAI Code, le terminal interactif TUI et synchroniser plugins, MCP et skills.
category: Applications
order: 4
---

# Installer et utiliser mAI CLI

L'outil en ligne de commande **`mai`** permet d'ouvrir des sessions de développement en terminal (TUI), d'automatiser des tâches et de synchroniser votre compte mAI Web avec votre poste local.

## Installation et vérification

```bash
curl -fsSL https://mai-officiel.vercel.app/install.sh | bash
# ou via npm :
npm install -g @mdevs/cli

mai --version
```

## Commandes principales

- `mai` : ouvre l'interface TUI interactive dans le répertoire courant.
- `mai reload` : force le rechargement immédiat de la configuration locale et du bundle mAI Web sur le serveur actif.
- `mai plugin list --mai` / `mai plugin add <id> --mai` / `mai plugin enable <id>` / `mai plugin disable <id>` : gère les plugins synchronisés avec votre compte.
- `mai mcp list --mai` / `mai mcp templates` / `mai mcp install <template>` / `mai mcp add <nom> --global --url <url>` : gère vos serveurs MCP.
- `mai skill templates` / `mai skill install <template>` / `mai skill list --mai` : gère vos skills mAI.

Pour l'intégration complète avec mAI Desktop et les modes Agent/Plan, consultez [mAI Code, MCP, Plugins, Skills et synchronisation](/docs?doc=mai-code-et-extensions).
