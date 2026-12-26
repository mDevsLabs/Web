---
title: "May Computer, partages et mode vocal"
description: "Utiliser le contrôle en direct de l'ordinateur cloud de May, partager un message, planifier des tâches et passer un appel vocal dans mAI."
category: "Applications"
order: 4
---

# May Computer, partages et mode vocal

En complément du fil continu décrit dans [May — Assistante personnelle continue](/docs?doc=may), mAI 1.0.0 ajoute le contrôle interactif en direct de l'ordinateur de May, le partage public de réponses et le mode vocal intégré.

## Ordinateur cloud de May en direct

May dispose d'un environnement isolé pour parcourir le web, exécuter des commandes bornées et préparer des fichiers avant de les enregistrer dans votre Bibliothèque.

- **Prise de contrôle en direct** : visualisez l'écran et le terminal en temps réel, puis prenez ou rendez la main à tout moment.
- **Gestion des données navigateur** : exportez ou effacez les données de navigation de votre session depuis **Paramètres → Ordinateur**.
- **Isolation et sécurité** : chaque compte dispose d'un espace isolé et d'un journal d'activité lisible en lecture seule (aucun secret ni socket hôte exposé).

## Partages, retours et tâches planifiées May

- **Partage public de message** : générez un lien en lecture seule (`/may/s/<jeton>`) pour partager une réponse précise de May, révocable à tout moment.
- **Retours qualité (feedback)** : signalez directement une réponse utile ou à améliorer depuis le menu du message.
- **Nom d'affichage personnalisé** : choisissez le nom que May utilise pour s'adresser à vous dans les paramètres May.
- **Tâches planifiées May** : programmez des vérifications ou synthèses récurrentes exécutées automatiquement par le moteur May selon votre forfait.

## mAI Voice et appels vocaux

Le mode vocal est disponible directement dans le **Chat** et dans **May**, configurable depuis **Paramètres → mAI Voice**.

- **Détection d'activité vocale (VAD)** : segmentation automatique de la parole pour des échanges naturels sans cliquer en continu.
- **Synthèse vocale locale** : la lecture des réponses s'exécute via un worker audio dédié pour une latence réduite et une meilleure confidentialité.
- **Appel vocal interactif** : lancez une session vocale fluide avec indicateur visuel animé et bascule instantanée vers le texte.
