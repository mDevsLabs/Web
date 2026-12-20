---
title: Forfaits, quotas et limites
description: Comparatif complet des forfaits Free, Plus, Pro et Max (tokens IA, API, stockage Cloud, images, audio, bots, Vibe et mode Agent).
category: Guides
order: 1
---

# Forfaits, quotas et limites

La plateforme mAI propose quatre forfaits (**Free**, **Plus**, **Pro** et **Max**) dont les limites sont appliquées automatiquement afin de garantir une qualité de service constante sur l'ensemble des applications (Web, Desktop, CLI, Vibe et API).

## Tableau comparatif des forfaits

| Ressource | Free | Plus | Pro *(recommandé)* | Max |
|---|---|---|---|---|
| **Tokens IA (Chat & Agent)** | 20 000 000 / semaine | 40 000 000 / semaine | 60 000 000 / semaine | 100 000 000 / semaine |
| **Requêtes API développeur** | 500 / semaine | 1 500 / semaine | 3 000 / semaine | 7 500 / semaine |
| **Stockage Cloud** | 10 Go | 20 Go | 40 Go | 60 Go |
| **Génération d'images** | 5 / jour *(100 req. API)* | 10 / jour *(50 req. API)* | 20 / jour *(25 req. API)* | 35 / jour *(10 req. API)* |
| **Synthèse vocale (Audio / TTS)** | 30 000 000 tokens / sem. | 75 000 000 tokens / sem. | 150 000 000 tokens / sem. | 300 000 000 tokens / sem. |
| **Transcription audio** | 10 min / jour | 45 min / jour | 120 min / jour | 300 min / jour |
| **Bots personnalisés (`/agents`)** | 8 bots | 15 bots | 25 bots | Illimité |
| **Pages Markdown (`/pages`)** | 10 pages | 40 pages | 100 pages | Illimité |
| **Instructions personnalisées** | 2 000 caractères | 3 000 caractères | 5 000 caractères | Illimité *(plafond technique 100 000)* |
| **Résultats mAI Search (par source)** | 50 | 100 | 150 | 200 |
| **Alertes de veille actives** | 2 | 10 | 25 | 50 |
| **Mode Agent / Plan & Commandes perso** | Non inclus *(paywall)* | Inclus | Inclus | Inclus |
| **Vibe — envoi média** | 50 Mo max | 1 Go max | 1 Go max | 1 Go max |
| **Vibe — stories** | 50 Mo · 1 / jour | 50 Mo | 50 Mo | 50 Mo |

## Distinction entre quota et restriction

Certaines fonctionnalités sont ouvertes à tous les forfaits avec des bornes progressives (**bots personnalisés**, **stories Vibe**, **mAI Search**, **plugins et MCP**), tandis que le **mode Agent / Plan** et les **commandes personnalisées** nécessitent un forfait payant (**Plus**, **Pro** ou **Max**).

- **Tokens de raisonnement (thinking)** : lorsque le raisonnement avancé est activé, les tokens générés sont comptabilisés dans votre consommation hebdomadaire globale.
- **Clés personnelles (BYOK)** : l'ajout d'une clé OpenRouter personnelle (`sk-or-…`) est utilisé en priorité avant la clé de l'instance pour les requêtes éligibles, tout en respectant les modèles autorisés par votre forfait.
- **Médias sur Vibe** : la limite de téléversement est de 50 Mo en Free et 1 Go pour Plus/Pro/Max, tandis que les **stories** restent strictement plafonnées à **50 Mo** quel que soit le forfait.

## Suivre sa consommation et changer de forfait

1. Consultez votre tableau de bord dans **Mon compte → Usage** (`/account`) ou dans **Tarifs** (`/pricing`).
2. Utilisez un code de mise à niveau depuis l'espace **Tarifs** ou **Mon compte** pour activer un forfait supérieur instantanément.
3. En cas de dépassement ponctuel (`HTTP 429`), reportez-vous au guide [Codes d'erreur et limites](/docs?doc=6-erreurs-et-limites).
