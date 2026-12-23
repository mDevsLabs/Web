---
title: "Connecteurs Plugins et intégrations"
description: "Relier GitHub, Google, Notion, Vercel, Discord, Cloudflare, Canva et Supabase à mAI avec contrôle des permissions et purge de l'index."
category: "Applications"
order: 8
---

# Connecteurs Plugins & plugins personnalisés

Reliez vos services personnels à **mAI** depuis **Outils → Plugins**. Chaque fiche présente avant connexion ce que mAI peut lire ou faire, la portée demandée, les données indexées et la politique de purge.

## Connecteurs officiels

| Service | Lecture | Écriture (avec approbation) | Indexation |
|---|---|---|---|
| **GitHub** | Dépôts, arborescence, fichiers, recherche code, issues, PR (détail, diff, checks, reviews), releases, Actions (workflows, runs, jobs, logs bornés) | Créer une issue, commenter, ouvrir une PR (**aucun merge, suppression ni push direct**) | Métadonnées, issues/PR/releases, README et documentation légère |
| **Google** (Gmail, Agenda, Drive) | Connexion unique, trois services activables séparément (consentement incrémental) | **Brouillons Gmail uniquement** (aucun envoi), événements Agenda, fichiers Drive sans partage externe automatique | Métadonnées et extraits bornés (jamais l'intégralité d'une boîte mail) |
| **Notion** | Recherche et lecture de pages/bases accessibles | Création, ajout de blocs et mise à jour de page | Métadonnées et extraits bornés des pages accessibles |
| **Vercel** | Projets, déploiements, logs bornés, domaines | Redéploiement explicite approuvé (**aucun accès aux variables d'environnement**) | Métadonnées projets, déploiements et domaines |
| **Discord** | Profil, serveurs accessibles, salons textuels et messages récents (bot) | Envoi de message dans un salon via le bot connecté | Métadonnées légères des serveurs accessibles |
| **Cloudflare** | Zones, détails DNS et liste des scripts Workers | Aucune écriture (lecture seule stricte) | Métadonnées des zones DNS et scripts Workers |
| **Canva** | Profil, recherche de designs, dossiers et consultation des exports | Création de designs simples et export PDF/PNG/JPG | Métadonnées légères des designs (aucun média binaire) |
| **Supabase** | Organisations, projets, branches, Edge Functions et santé | Aucune écriture (lecture seule stricte) | Métadonnées des organisations et projets (aucun secret) |
| **Todoist** | Projets, tâches actives, filtres et détail d'une tâche | Créer une tâche et marquer une tâche comme terminée | Métadonnées des projets et tâches actives |
| **Linear** | Équipes, recherche/liste d'issues et détail complet avec commentaires | Créer une issue dans une équipe | Métadonnées des équipes et issues récentes |
| **Hugging Face** | Profil, modèles, datasets et Spaces (publics et privés) | Aucune écriture (lecture seule stricte) | Métadonnées des dépôts du compte (aucun poids téléchargé) |

Lorsque OAuth ou la GitHub App n'est pas configuré sur une instance, GitHub, Notion, Vercel, Discord, Cloudflare, Supabase, Todoist, Linear et Hugging Face proposent un repli sécurisé par **jeton personnel**.

## Indexation, confidentialité et révocation

- Vos jetons sont chiffrés au repos et ne sont jamais transmis au modèle ni au navigateur.
- L'index plein texte est strictement isolé par compte et borné par le quota de votre forfait.
- La **déconnexion** révoque immédiatement la session, invalide les approbations actives et **supprime l'index local** du service.
- Tous les contenus lus sont traités comme des données externes passives (jamais comme des instructions).

## Plugins personnalisés

Dans **Outils → Communauté**, vous pouvez créer un plugin déclaratif **REST** ou **MCP** (authentification par clé personnelle ou **OAuth 2.0 + PKCE**), le tester via le banc de test intégré, puis choisir sa visibilité (**privé**, **non répertorié** ou **public** après revue). Toute mise à jour élargissant les permissions exige votre re-consentement explicite.
