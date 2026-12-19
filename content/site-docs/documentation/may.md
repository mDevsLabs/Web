---
title: "May — Assistante personnelle continue"
description: "Découvrez May, le quatrième mode de mAI : fil infini unique, briefing quotidien, revue des plugins, mémoire partagée, permissions et gestion du quota."
category: "Applications"
order: 3
---

# May — Votre assistante personnelle dans mAI

May est le quatrième mode de mAI (`Chat | Agent | Plan | May`). Elle est réservée aux forfaits **Plus**, **Pro** et **Max** : les trois forfaits bénéficient exactement des mêmes fonctionnalités May, seul votre quota hebdomadaire global varie.

## 1. Un seul fil infini, synchronisé partout

Contrairement à Chat, Agent ou Plan, May vit dans **un unique fil continu** (`/may`) sur Web, Desktop et mobile :

- Aucun bouton « Nouvelle conversation », aucun archivage et aucun partage public.
- Le fil May n'apparaît jamais dans la barre latérale ni dans la recherche globale des conversations ordinaires.
- Vous disposez d'une **recherche plein texte dédiée**, d'un **saut à une date**, d'**épingles et favoris**, de **liens profonds** vers chaque message (`/may?message=...`), de l'édition, de la suppression, de la régénération (avec conservation des anciennes versions pendant 90 jours) et des **réactions emoji** (par vous et par May).
- Le fonctionnement de May est **100 % cloud** sur toutes les plateformes : elle n'accède jamais à vos fichiers locaux ni aux MCP locaux de mAI Desktop.

## 2. Briefing quotidien et rattrapage

- Votre premier briefing arrive immédiatement après l'onboarding.
- Ensuite, un briefing personnalisé est généré en streaming dès votre **première ouverture de la journée** après **minuit heure locale** (règle stricte : une ouverture à 0 h 05 consomme le briefing du jour).
- Après une absence de plusieurs jours, May génère **un seul résumé de rattrapage** couvrant toute la période plutôt qu'un empilement de briefings.
- Chaque briefing cite ses sources cliquables et respecte automatiquement le budget de votre forfait (Plus, Pro ou Max).

## 3. Revue intelligente des plugins

May inspecte l'état de vos plugins cloud installés et du catalogue :

- **Silencieuse** s'il n'y a rien de nouveau ou d'utile.
- **Intégrée au briefing** pour les mises à jour courantes, nouveaux plugins liés à vos intérêts, plugins cassés ou inutilisés.
- **Signalement immédiat et notification push urgente** en cas de problème de sécurité ou d'élargissement de permissions. Une mise à jour qui élargit les permissions n'est **jamais** appliquée automatiquement.

## 4. Mémoire partagée et centres d'intérêt

- La mémoire est partagée avec Chat, Agent et Plan (le mode **Plan** reste strictement en lecture seule).
- Vos centres d'intérêt déclarés à l'onboarding guident vos briefings. May peut aussi déduire silencieusement des intérêts non sensibles au fil de vos échanges.
- Chaque intérêt déduit est visible dans **Paramètres → May** avec son extrait, sa date, son lien vers le message source et un bouton de suppression. Supprimer un intérêt déduit empêche May de le redéduire depuis la même source.
- May ne déduit **jamais** de catégories sensibles (santé, politique, religion, orientation sexuelle, finances personnelles, localisation précise).

## 5. Permissions, tâches de fond et approbations

- Les écritures non destructives sont réglables par catégorie : **Mémoire**, **Rappels/tâches/veilles**, **Documents/fichiers**, **Plugins**, **MCP cloud** et **Skills**.
- **Jamais automatiques** (même si la catégorie est activée) : suppression, paiement, envoi externe, changement de permissions, changement de sécurité.
- Tout outil dont l'effet est inconnu demande toujours votre approbation (**fail-closed**).
- Les tâches en arrière-plan (jusqu'à 3 en parallèle par défaut) s'exécutent sans panneau de suivi ; seul leur résultat apparaît dans le fil. Demandez simplement à May dans le fil d'annuler une tâche en cours.

## 6. Quota, downgrade, export et réinitialisation

- Toute l'activité de May consomme votre quota hebdomadaire global mAI. Lorsque le quota est épuisé, May s'arrête proprement jusqu'au renouvellement (le fil reste lisible et exportable).
- En cas de retour au forfait **Free**, May est **gelée immédiatement** : la lecture et l'export restent disponibles pendant un **délai de grâce de 30 jours**, puis les données May (y compris les souvenirs d'origine May) sont supprimées automatiquement. Un réabonnement avant l'échéance reprend votre fil sans doublon.
- Vous pouvez exporter l'intégralité de vos données May (fil, réactions, épingles, intérêts, réglages, historiques) ou réinitialiser May indépendamment de votre compte mAI depuis **Paramètres → May**.

## 7. L'ordinateur de May

May dispose d'un ordinateur cloud inclus dans les forfaits **Plus**, **Pro** et **Max** (sans quota produit séparé). Techniquement, chaque compte exécute ses tâches dans un conteneur isolé au sein d'une machine virtuelle partagée de **20 Go** chez notre sous-traitant **Instabox** :

- **Navigation publique & terminal isolé** : May peut consulter des sites publics (avec un profil Chromium vierge à chaque tâche, sans cookies persistants, sans connexion à vos comptes et sans contournement de CAPTCHA) et exécuter du code (Python, Node.js, outils Linux de base) avec une limite de **5 minutes** par commande.
- **Espace et conservation** : jusqu'à **1 Go** de fichiers temporaires (non réservé sur les 20 Go partagés), expirant **7 jours** après création (avec avertissement préalable pour vous permettre de les sauvegarder dans votre Bibliothèque mAI). Les exécutables sont interdits et tous les fichiers entrants ou sortants sont analysés.
- **Transparence et contrôle** : vous voyez les étapes résumées et les sites consultés dans le fil, pouvez arrêter une tâche à tout moment, consulter vos fichiers et votre journal 7 jours en lecture seule dans **Paramètres → May**, et effacer l'espace après confirmation. Un retour au forfait Free supprime immédiatement l'espace VM.
