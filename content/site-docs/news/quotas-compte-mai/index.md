# Disponibilité du suivi des quotas et gestion du compte mAI

![Compte mAI](https://upload.fs.fr/acJN4xd9ys.png)

L'écosystème **mAI** intègre de nouvelles fonctionnalités d'administration pour offrir une visibilité complète sur la consommation de ressources. Le **suivi des quotas** et le **compte mAI unifié** sont désormais directement accessibles depuis la plateforme **mAI**.

Cette intégration centralise la gestion de profil, le suivi d'utilisation des modèles et l'administration des forfaits au sein d'une interface unique.

---

## Fonctionnement du suivi des quotas mAI

Chaque requête adressée aux modèles **mAI** s'impute sur votre capacité hebdomadaire. Afin de garantir une répartition équitable des ressources d'inférence, un système de **quotas hebdomadaires** est appliqué.

Depuis le tableau de bord, vous pouvez suivre en temps réel :

- **Votre niveau de consommation** affiché en pourcentage du forfait.
- **Le taux d'utilisation** du quota, représenté par un indicateur visuel de progression.
- **La date et l'heure de réinitialisation**, indiquant le moment précis du renouvellement du quota.
- **Le forfait associé** (Free, Plus, Pro ou Max).

Un contrôle d'actualisation permet de synchroniser instantanément l'état des compteurs avec les services backend.

---

## Le Compte mAI unifié

Le **Compte mAI** constitue le point d'accès centralisé entre **mAI** et l'ensemble des services de **mDevsLabs**. Il regroupe :

### Profil et identité
- **Informations de compte** : Nom d'utilisateur et adresse de messagerie associée.
- **Niveau d'abonnement** : Affichage du forfait actif (Free, Plus, Pro, Max).
- **Identifiant visuel** : Génération automatique des initiales de profil.

### Gestion des forfaits
- **Suivi d'utilisation** : Visualisation claire de la progression de votre quota hebdomadaire.
- **Mise à niveau** : Activation de codes d'évolution (*Plus*, *Pro* ou *Max*) pour étendre instantanément les capacités de traitement.

### Outils et accès développeur
- **Clés API** : Console de génération et d'administration des clés d'accès programmatiques.
- **mAI CLI** : Accès direct à la documentation et aux commandes d'installation de l'interface terminal.

---

## Niveaux d'utilisation par forfait

La grille ci-dessous présente le palier hebdomadaire attribué par niveau :

*Remarque : Aucune limitation restrictive de débit par minute (RPM/TPM) n'est imposée. Le suivi porte sur votre capacité hebdomadaire globale.*

| Forfait | Capacité hebdomadaire IA |
|---|---|
| **Community / Free** | Limites standard |
| **Plus** | Limites élevées |
| **Pro** | Limites très élevées |
| **Max** | Limites maximales |

*En cas d'atteinte du plafond alloué, l'accès aux modèles est suspendu jusqu'à la réinitialisation hebdomadaire suivante.*

---

## Accéder à votre espace compte mAI

1. Connectez-vous à votre espace utilisateur sur [le portail mAI](/).
2. Rendez-vous sur la page **[Mon compte](/account)**.
3. Consultez le tableau de bord analytique et l'état de vos quotas.
4. Le cas échéant, appliquez un code d'évolution pour ajuster votre forfait.

---

## Synthèse

- Suivi en temps réel de la consommation hebdomadaire de tokens.
- Compte unifié entre mAI et l'écosystème mDevsLabs.
- Gestion fluide des niveaux de service via des codes d'activation.
- Administration directe des clés API et de l'outil mAI CLI.
- Renouvellement automatique hebdomadaire des quotas.

Ces fonctionnalités sont dès à présent actives et accessibles depuis votre espace [mAI](/).

---

*Équipe mAI – mDevsLabs*
