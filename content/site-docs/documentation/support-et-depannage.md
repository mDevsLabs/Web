---
title: Support, statut et dépannage
description: Ouvrir et suivre un ticket d'assistance, joindre des fichiers, vérifier le statut des services et diagnostiquer les pannes courantes.
category: Guides
order: 2
---

# Support, statut et dépannage

Le centre d'assistance (/support) centralise la base de connaissances, le statut en temps réel des services et la gestion complète de vos tickets.

## 1. Ouvrir et suivre un ticket

1. Rendez-vous sur **Assistance → Nouveau ticket** (`/support/new`).
2. Sélectionnez la catégorie adaptée (**Compte & accès**, **Modèles & IA**, **Applications**, **Stockage**, **Incident & dépannage**) et la priorité correspondant à l'impact réel.
3. Décrivez précisément :
   - Les étapes exactes de reproduction ;
   - Le comportement attendu vs le comportement observé ;
   - L'application concernée (Web, Desktop, CLI, Vibe, Quizzly, BlackWorld) et sa version.
4. Suivez l'avancement des réponses depuis **Mes tickets** (`/support/tickets`).

### Pièces jointes acceptées

- **Formats autorisés** : captures d'écran (`JPG`, `PNG`, `WEBP`, `GIF`) et journaux / notes texte (`.txt`, `.md`).
- **Limites** : **8 Mo maximum** par fichier et jusqu'à **5 fichiers** lors de la création du ticket. Pensez à expurger toute clé secrète (`mai-...`, `sk-or-...`) avant envoi.

## 2. Vérifier la disponibilité des services

- Consultez l'indicateur de statut en bas de l'interface ou dans l'onglet **Assistance**.
- En cas d'incident global, la page publique **Instatus** (`https://mai.instatus.com/`) affiche l'état détaillé par composant et les opérations de maintenance.

## 3. Dépannage rapide des erreurs fréquentes

| Symptôme | Cause probable | Action recommandée |
|---|---|---|
| **Session expirée** | Expiration de sécurité ou invalidation après inactivité | Reconnectez-vous ; l'historique de conversations et de tickets reste conservé sur votre compte. |
| **Quota temporairement atteint (`HTTP 429`)** | Quota hebdomadaire ou quotidien atteint | Attendez la réinitialisation ou consultez votre consommation dans **Paramètres → Consommation & Forfait** (`/settings?tab=usage`). |
| **« Connexion sécurisée momentanément indisponible »** | Indisponibilité temporaire du service | Réessayez plus tard ; si le problème persiste, signalez l'anomalie avec le nom du connecteur concerné (OAuth / MCP). |
| **Service inaccessible (Desktop hors-ligne)** | Absence de connexion réseau ou adresse du service incorrecte | Vérifiez votre connexion, cliquez sur **Réessayer** dans la vue hors-ligne ou mettez à jour l'adresse du service dans mAI Desktop. |
| **Extension/MCP Web non visible dans CLI ou Desktop** | Cache de synchronisation local périmé | Exécutez `mai reload` en CLI (ou `/reload` dans la TUI) ou cliquez sur **Synchroniser** dans les paramètres d'extensions. |
