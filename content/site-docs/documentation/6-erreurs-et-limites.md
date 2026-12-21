---
title: Erreurs HTTP et gestion des limites
description: Comprendre les codes d'erreur (400, 401, 403, 429) et gérer les quotas hebdomadaires et quotidiens.
category: API
order: 3
---

# Erreurs HTTP et gestion des limites

Les API mAI retournent des codes HTTP standard accompagnés d'un message explicite pour faciliter le diagnostic.

## Principaux codes de statut

| Code | Signification | Action corrective |
|---|---|---|
| `400 Bad Request` | Paramètre manquant, corps JSON invalide ou modèle inconnu | Vérifiez la structure de la requête et l'alias du modèle. |
| `401 Unauthorized` | Clé API ou session manquante, invalide ou révoquée | Contrôlez l'en-tête `Authorization: Bearer ...` ou reconnectez-vous. |
| `403 Forbidden` | Modèle ou fonctionnalité réservé à un forfait supérieur | Vérifiez les droits de votre forfait dans `/pricing`. |
| `429 Too Many Requests` | Limite de débit ou quota (requêtes, tokens, images) atteint | Patientez jusqu'à la fenêtre de réinitialisation indiquée et réduisez la cadence d'appel. |
| `500 / 503` | Erreur temporaire du fournisseur ou service momentanément indisponible | Réessayez avec un délai progressif *(backoff exponentiel)* et consultez la page de statut. |

## Quotas hebdomadaires et journaliers

- **Utilisation IA hebdomadaire** (*Limites standard / élevées / très élevées / maximales*) : réinitialisée chaque semaine.
- **Requêtes API hebdomadaires** (`500 / 1 500 / 3 000 / 7 500`) : dédiées aux appels effectués avec vos clés développeur (`/account/keys`).
- **Génération d'images** : soumise à la fois au plafond quotidien (`5 / 10 / 20 / 35` images par jour) et, via l'API, au coût en requêtes (`100 / 50 / 25 / 10` requêtes par image).

Consultez le détail complet dans [Forfaits, quotas et limites](/docs?doc=forfaits-et-quotas).
