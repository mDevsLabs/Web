---
title: Architecture de l'écosystème mAI
description: Vue d'ensemble technique des composants Web, Desktop, CLI, Vibe, stockage Z1 et sécurité des identités.
category: Architecture
order: 1
---

# Architecture de l'écosystème mAI

La suite **mAI** repose sur une architecture unifiée articulant interfaces client, services Cloud et exécution locale sécurisée.

## Composants principaux

- **mAI Web & Site** : application Next.js full-stack connectée à PostgreSQL Neon, gérant les sessions, projets, agents, recherche mAI Search, facturation de quotas et passerelle API OpenAI-compatible (`/api/v1`).
- **mAI Desktop & mAI Code (`apps/code`)** : application native multiplateforme intégrant un serveur local effectif, une interface SolidJS, un terminal PTY embarqué et un pont de synchronisation avec `/api/code/sync`.
- **mAI Vibe** : plateforme sociale intégrée (`/vibe`) dotée de publications enrichies, stories, cercles, messagerie chiffrée en transit et assistant mAI embarqué.
- **Stockage Cloud & pièces jointes** : stockage objet dédié soumis aux quotas par forfait (`10 Go` à `60 Go`) avec validation serveur systématique des types et volumes transférés.

## Modèle de sécurité

- **Identité canonique** : chaque ressource (discussions, projets, plugins, notifications) est attachée à l'identifiant unique `users.id`.
- **Coffre de secrets chiffré** : les jetons OAuth des connecteurs externes et secrets MCP sont chiffrés via `MCP_ENCRYPTION_KEY` avant persistance.
- **Priorité BYOK** : toute clé personnelle fournie par l'utilisateur prévaut sur la clé d'instance tout en restant soumise à la politique d'accès du forfait.
