---
title: Génération d'images (Web et API)
description: Générer des visuels avec mAI, comprendre les limites quotidiennes et le coût en requêtes API selon votre forfait.
category: API
order: 4
---

# Génération d'images

La génération d'images est intégrée dans **mAI Web** (`/images`), dans **mAI Vibe** et accessible via vos **clés API** dans la console développeur.

## Limites et coût par forfait

| Forfait | Images par jour | Coût par appel API image |
|---|---|---|
| **Free** | 5 images / jour | 100 requêtes API |
| **Plus** | 10 images / jour | 50 requêtes API |
| **Pro** | 20 images / jour | 25 requêtes API |
| **Max** | 35 images / jour | 10 requêtes API |

## Conseils de formulation et dépannage

- **Précisez le sujet, la composition, la lumière et le format attendu** pour éviter les générations répétées inutiles.
- En cas d'erreur `429`, vérifiez votre compteur quotidien dans **Mon compte → Usage Images** (`/account`) ou patientez jusqu'à la remise à zéro journalière.
- Pour consulter votre historique de consommation images sur l'API, accédez à `/account/models/images`.
