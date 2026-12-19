---
title: Authentification et sécurité des clés API
description: Créer, utiliser et révoquer vos clés API développeur mAI en toute sécurité.
category: API
order: 2
---

# Authentification et sécurité des clés API

Chaque requête adressée à l'API mAI doit être authentifiée à l'aide d'une clé API personnelle générée depuis **Mon compte → Clés API** (`/account/keys`).

## Format et transmission des clés

Les clés API mAI suivent la convention `mai-<forfait>-XXXXX-XXXXX` (ex. `mai-free-…`, `mai-plus-…`, `mai-pro-…`, `mai-max-…`).

Passez systématiquement votre clé dans l'en-tête HTTP `Authorization` :

```http
Authorization: Bearer mai-pro-votre-cle-secrete
```

## Bonnes pratiques de sécurité

1. **Ne jamais exposer une clé côté client** : n'embarquez aucune clé dans du code navigateur, une application mobile publique ou un dépôt Git.
2. **Utiliser des variables d'environnement** : stockez vos secrets dans `.env.local` (exclu de Git) ou dans votre coffre CI/CD.
3. **Révoquer sans délai en cas de fuite** : si une clé est compromise, supprimez ou révoquez-la immédiatement depuis `/account/keys` puis générez-en une nouvelle.
4. **Intégrations & MCP** : les jetons OAuth de vos connecteurs Google/GitHub et serveurs MCP sont chiffrés côté serveur via le coffre de secrets applicatif (`MCP_ENCRYPTION_KEY`) et ne sont jamais renvoyés en clair dans l'interface.
5. **Clés BYOK OpenRouter** : si vous renseignez une clé OpenRouter personnelle (`sk-or-…`), elle est employée avant la clé de l'instance tout en restant limitée aux modèles autorisés par votre compte.
