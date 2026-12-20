---
title: Architecture de l'écosystème mAI
description: Vue d'ensemble technique des composants Web, Desktop, Vibe, BlackWorld, Quizzly, stockage Cloud et sécurité des identités.
category: Architecture
order: 1
---

# Architecture de l'écosystème mAI

La suite **mAI** repose sur une architecture unifiée articulant interfaces client, services Cloud et exécution locale sécurisée.

## Composants principaux

- **mAI Web & Site** : application Next.js full-stack connectée à PostgreSQL Neon, gérant les sessions, les quatre modes (Chat, Agent, Plan, May), la voix locale, les projets, les agents, mAI Search, Tools (`/tools`), les quotas hebdomadaires et l'API publique.
- **mAI Desktop** : application native multiplateforme synchronisée avec votre compte mAI.
- **mAI Vibe** : plateforme sociale intégrée (`/vibe`) dotée de publications enrichies, stories, cercles, messagerie et assistant mAI embarqué.
- **BlackWorld & Quizzly** : monde ouvert 3D (`/blackline`) et espace d'apprentissage interactif (`/quizzly`).
- **Stockage Cloud & pièces jointes** : stockage dédié soumis aux quotas par forfait (`10 Go` à `60 Go`) avec validation systématique des types et volumes transférés.

## Modèle de sécurité

- **Identité canonique** : chaque ressource (discussions, projets, plugins, notifications) est attachée à l'identifiant unique `users.id`.
- **Secrets protégés** : les jetons OAuth des connecteurs externes, les secrets MCP et les applications communautaires sont protégés avant enregistrement.
- **Clés API** : les clés API personnelles mAI sont stockées sous forme d'empreinte SHA-256 ; l'inférence Cloud applique toujours le contrôle d'accès par forfait.
