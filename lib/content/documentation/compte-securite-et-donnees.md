---
title: "Compte, sécurité, 2FA (TOTP) et gestion des données"
description: "Protéger votre compte mAI par double authentification TOTP, gérer vos comptes liés, contrôler la mémoire IA et supprimer vos données."
category: "Guides"
order: 4
---

# Compte, sécurité, 2FA (TOTP) et gestion des données

Votre compte mAI centralise votre profil, vos préférences et vos contenus sur l'ensemble des applications officielles. Retrouvez tous les contrôles dans **Paramètres** (`/settings`).

## 1. Connexion et comptes liés

- **Connexion sécurisée** : authentification par mot de passe + code de vérification unique (OTP) envoyé par e-mail, ou via un fournisseur de connexion lié (Google, GitHub, Discord, Notion, Vercel).
- **Comptes liés** : associez ou dissociez un fournisseur depuis **Paramètres → Mon Profil → Comptes liés** (`/settings?tab=profile`).

## 2. Double authentification (2FA TOTP)

Activez la double authentification dans **Paramètres → Mon Profil → Double authentification** :

1. Scannez le QR code avec votre application d'authentification (Authenticator, Bitwarden, 1Password, etc.) ;
2. Saisissez le code à 6 chiffres pour confirmer l'activation ;
3. Conservez précieusement vos **codes de secours** en lieu sûr en cas de perte d'appareil.

## 3. Appareils connectés (`Paramètres → Appareils`)

Consultez la liste des machines reliées via le CLI `mai` (jusqu'à **5 appareils actifs** par compte), renommez-les, gérez les dossiers autorisés ou **révoquez** instantanément un appareil pour couper toutes ses sessions distantes.

## 4. Mémoire IA et contrôle de vos données

- **Mémoire (`/settings?tab=memory`)** : consultez, modifiez ou supprimez à tout moment chaque élément mémorisé par mAI ;
- **Mode Fantôme** : échangez sans enregistrer la conversation dans votre historique ;
- **Gestion et réinitialisation (`/settings?tab=data`)** : purgez sélectivement votre historique de discussions, votre mémoire, vos générations d'images/audios, les données de May ou la machine virtuelle cloud ;
- **Export RGPD** : téléchargez vos données et consultez les informations de confidentialité directement depuis vos paramètres.

## Voir aussi

- [Support, statut et dépannage](/docs?doc=support-et-depannage)
- [Forfaits, quotas et limites](/docs?doc=forfaits-et-quotas)
