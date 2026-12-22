---
title: "Modes Chat, Agent et Plan"
description: "Comprendre les différences entre Chat, Agent autonome et Plan en lecture seule, ainsi que le passage d'un plan vers l'exécution."
category: "Applications"
order: 2
---

# Modes Chat, Agent et Plan

mAI 1.0.0 unifie vos flux de travail autour de quatre modes complémentaires : **Chat**, **Agent**, **Plan** et **May**. Chaque conversation conserve son mode d'origine afin de garantir des permissions et des outils prévisibles.

## Mode Chat

Le mode **Chat** est conçu pour les échanges rapides, la rédaction, l'analyse de documents, la recherche web et les appels d'outils simples. Il est accessible sur tous les forfaits dès **Free** avec **mAI-3-Omni** par défaut.

## Mode Plan (lecture seule)

Le mode **Plan** permet d'explorer un problème, de structurer une démarche et de produire un plan Markdown vérifiable **sans aucune action destructive ni écriture**.

- Réservé aux forfaits **Plus**, **Pro** et **Max** (Cloud et Desktop).
- Toutes les modifications sont bloquées par la politique de lecture seule.
- Une fois le plan prêt, le bouton **Exécuter ce plan dans Agent** ouvre une nouvelle conversation enfant liée contenant votre plan structuré.

## Mode Agent

Le mode **Agent** exécute des tâches multi-étapes en combinant raisonnement, outils internes, connecteurs OAuth, serveurs MCP, Skills et applications installées depuis **Tools** (`/tools`).

- **Agent Cloud** : réservé aux forfaits **Plus**, **Pro** et **Max** (aucune VM distante requise pour vos outils API/MCP).
- **Approbations** : les actions sensibles ou destructives demandent votre validation explicite avant exécution.
- **Outils intégrés récents** : calculatrice, conversions d'unités, date/heure, lecture RSS, recherche dans l'espace de travail, suggestions de suivi et statistiques de texte.

## Choisir le bon mode

| Besoin | Mode recommandé | Accès |
| :--- | :--- | :--- |
| Réponse rapide, synthèse, rédaction | **Chat** | Tous forfaits (Free+) |
| Audit, spécification, plan d'action sans risque | **Plan** | Plus, Pro, Max |
| Exécution multi-étapes avec outils et connecteurs | **Agent** | Plus, Pro, Max (Cloud) |
| Compagnon continu avec briefing et ordinateur cloud | **May** | Plus, Pro, Max |
