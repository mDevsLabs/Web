---
title: Architecture de l'écosystème mAI
description: Vue d'ensemble technique des composants Web, Desktop, Vibe, BlackWorld, Quizzly, stockage Cloud et sécurité des identités.
category: Architecture
order: 1
---

# Architecture de l'écosystème mAI

La suite **mAI** repose sur une architecture unifiée articulant interfaces client, services Cloud et exécution locale sécurisée.

## Composants principaux

- **mAI Web & Site** : application unifiée gérant les sessions, les quatre modes (Chat, Agent, Plan, May), la voix locale, les projets, les agents, mAI Search, Tools (`/tools`) et les quotas hebdomadaires.
- **mAI Desktop & CLI** : application de bureau multiplateforme et CLI `mai` synchronisés avec votre compte mAI pour l'exécution locale et le contrôle à distance.
- **mAI Vibe** : plateforme sociale intégrée (`/vibe`) dotée de publications enrichies, stories, cercles, messagerie et assistant mAI embarqué.
- **BlackWorld & Quizzly** : monde ouvert 3D (`/blackline`) et espace d'apprentissage interactif (`/quizzly`).
- **Stockage Cloud & pièces jointes** : stockage dédié soumis aux quotas par forfait (`10 Go` à `60 Go`) avec validation systématique des types et volumes transférés.

## Modèle de sécurité

- **Identité canonique** : chaque ressource (discussions, projets, plugins, notifications) est attachée à un identifiant de compte unique.
- **Secrets protégés** : les jetons OAuth des connecteurs externes, les secrets MCP et les applications communautaires sont chiffrés avant enregistrement.
- **Contrôle des accès et quotas** : chaque requête applicative applique le contrôle d'accès par forfait et les quotas hebdomadaires côté serveur.
