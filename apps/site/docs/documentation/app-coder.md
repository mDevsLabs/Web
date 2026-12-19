---
title: Configuration avancée de mAI Code
description: Structurer mai.json(c) et cli.json, gérer les variables d'environnement et comprendre la hiérarchie de chargement.
category: Applications
order: 5
---

# Configuration de mAI Code

**mAI Code** combine l'interface Desktop, la TUI et la CLI autour d'un modèle déclaratif en JSON/JSONC.

## Emplacements et priorité de fusion

1. **Global** : `~/.config/mai/mai.json` (ou `.jsonc`) pour les plugins, serveurs MCP, modèles et agents ; `~/.config/mai/cli.json` pour les réglages visuels TUI et raccourcis.
2. **Projet** : `mai.json(c)` puis `.mai/mai.json(c)` dans le dossier du dépôt. Les réglages du dossier `.mai/` prévalent sur les fichiers directs et sur la configuration globale.
3. **Cloud mAI Web** : les plugins, MCP et skills activés sur votre compte Web sont fusionnés automatiquement avec votre environnement local.

## Bonnes pratiques

- Préférez les références `{env:NOM_VARIABLE}` pour vos jetons dans `mai.json` plutôt que des valeurs en clair.
- Les modifications enregistrées dans `mai.json(c)` ou `cli.json` sont prises en compte à chaud ; en cas de changement externe, exécutez `/reload` dans la TUI ou `mai reload` dans votre terminal.
