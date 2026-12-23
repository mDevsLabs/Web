---
title: "CLI mAI et contrôle à distance"
description: "Installer le CLI mai, autoriser vos dossiers locaux et piloter votre machine à distance depuis mAI Web (Agent et Plan)."
category: "Applications"
order: 7
---

# CLI mAI et contrôle à distance

Le CLI **`mai`** est le pont unique entre **mAI Web**, votre compte mAI et vos fichiers locaux. L'interface graphique unifiée est **mAI Web** (y compris via mAI Desktop et mAI Pulse) ; côté appareil subsistent uniquement le CLI en ligne de commande, le service d'arrière-plan optionnel et le protocole headless ACP pour les éditeurs.

---

## 1. Installation (systèmes pris en charge)

Le CLI `mai` est distribué pour les **12 cibles** suivantes (vérification SHA-256 obligatoire à l'installation) :

- **Linux (glibc)** : `arm64`, `x64`, `x64-baseline`
- **Linux (musl)** : `arm64`, `x64`, `x64-baseline`
- **macOS** : `arm64` (Apple Silicon), `x64`, `x64-baseline`
- **Windows** : `arm64`, `x64`, `x64-baseline`

```bash
npm install -g @mdevs/cli
```

Pour mettre à jour votre installation à tout moment :

```bash
mai update
```

ou directement `/update` dans une session CLI interactive. Une mise à jour n'est imposée que si le protocole distant devient incompatible (avec un message explicite, sans jamais casser silencieusement un run en cours).

---

## 2. Connexion et session 30 jours

Lancez `mai login` et choisissez l'une des deux méthodes :

1. **Connexion par navigateur mAI** : ouvrez la page mAI Web affichée et validez le code à usage unique dans **Réglages → Appareils**.
2. **OTP par e-mail / TOTP 2FA** : saisissez votre identifiant et le code de vérification dans le terminal.

- La session CLI dure **30 jours** et se renouvelle en silence à l'usage.
- Elle est révocable à tout moment depuis **Réglages → Appareils** ou via `mai logout`.
- **Un seul compte mAI** à la fois par appareil : changer de compte déconnecte l'ancien, ré-enregistre l'appareil sur le nouveau et retire les racines précédentes.

---

## 3. Session interactive en mode ligne et prompt direct

- **`mai`** (sans argument) ouvre la session CLI interactive en mode ligne (Agent local dans le dossier courant, jamais de TUI plein écran) avec les commandes slash : `/aide`, `/may`, `/plan`, `/agent`, `/statut`, `/update`, `/quitter`.
- **`mai "fais ceci"`** lance directement un Agent local dans le dossier courant et crée la conversation synchronisée correspondante.
- Les demandes d'approbation s'affichent dans le terminal au format **`[o]ui / [n]on / [d]étail`** (le détail indique l'outil, la cible et l'effet avant votre décision).

---

## 4. May dans le CLI

```bash
mai may "Fais-moi un point sur ma journée"
mai may
```

- `mai may` parle au **même fil unique cloud** que sur mAI Web (même historique, même mémoire, mêmes réglages, même quota, même briefing quotidien déclenché une seule fois par jour tous supports confondus).
- À l'ouverture interactive, les **20 derniers messages** s'affichent, avec pagination (`/plus`), recherche (`/recherche <terme>`) et approbations (`/approbations`).
- **Aucun accès disque local** : May ne lit jamais votre dossier courant ni vos fichiers locaux. Seule exception : une pièce jointe explicitement transmise via `--fichier <chemin>` (bornée en taille ; les fichiers `.env` et dossiers sensibles sont toujours bloqués).
- Réservée aux forfaits **Plus, Pro et Max**.

---

## 5. Applications et Plugins OAuth dans le CLI

```bash
mai plugins liste
mai plugins statut github
mai plugins connecter github
mai plugins déconnecter github
```

- Vos Applications et Plugins OAuth dans le CLI sont ceux de **votre compte mAI Web** (source unique).
- La connexion ouvre le flux de consentement mAI Web dans votre navigateur ; la déconnexion révoque immédiatement l'accès et purge l'index associé.
- **Sécurité** : même lors d'un run local sur votre appareil, les outils des plugins OAuth s'exécutent via la passerelle cloud mAI. Aucun jeton OAuth ne descend jamais sur votre machine.

---

## 6. Appareils, dossiers autorisés et sécurité

- **Enregistrement automatique** : dès la connexion réussie, l'appareil apparaît dans **Réglages → Appareils** (plafond de **5 appareils** par compte, tous forfaits). Au-delà, le mode local reste utilisable ; révoquez un appareil pour activer le distant sur le nouveau.
- **Disponibilité** : choisissez entre le **service d'arrière-plan** (proposé au premier login, refus possible) ou **CLI ouvert seulement**, via `mai appareils disponibilité` ou mAI Web.
- **Dossiers autorisés (racines)** : sans racine autorisée, aucun run distant ne peut accéder à vos fichiers.
  ```bash
  mai dossiers ajouter ~/projets
  mai dossiers liste
  mai dossiers valider <id>
  mai dossiers retirer <id>
  ```
  Une demande d'ajout envoyée depuis mAI Web doit toujours être **validée localement** sur l'appareil.
- **Protections non négociables** :
  - Les dossiers sensibles (`.ssh`, `.gnupg`, clés privées, profils de navigateurs, coffres de mots de passe) ne sont jamais autorisables ni lisibles à distance.
  - Les fichiers cachés et `.gitignore` sont masqués par défaut en navigation distante et dans l'explorateur Web.
  - Le contenu des fichiers `.env` n'est **jamais** lu, affiché ni synchronisé (seuls les noms de variables peuvent être consultés).
  - Les options `--auto` / `--yolo` ne s'activent que sur l'appareil (jamais depuis le Web), restent visibles en permanence et ne lèvent jamais l'approbation pour les suppressions/actions destructives, paiements, envois externes et changements de permissions/sécurité.

---

## 7. Choisir Cloud ou Appareil et contrôler depuis mAI Web

- À la création d'une conversation **Agent** ou **Plan**, choisissez **Cloud** ou un **appareil en ligne** + un dossier dans ses racines autorisées. Le lieu est **figé** pour toute la conversation ; une conversation **Plan → Agent** hérite du même lieu. **Chat** et **May** restent toujours Cloud.
- Un **Plan** exécuté sur un appareil est strictement lecture seule, écrit son livrable Markdown dans `~/.mai/plan/` et synchronise une copie lisible dans mAI Web.
- Depuis mAI Web (forfaits **Plus, Pro et Max**) :
  - Suivez étapes, appels d'outils, diffs et sorties bornées en quasi direct.
  - Envoyez des messages, approuvez ou refusez les permissions, arrêtez un run, parcourez le dossier dans l'**explorateur en lecture seule**, ou **annulez le dernier run** depuis son checkpoint (avec détection de conflit si des fichiers ont été modifiés entre-temps).
  - Si l'appareil est hors ligne, mAI propose de créer une **nouvelle conversation Cloud liée** (jamais automatique, avec avertissement que les fichiers locaux ne suivent pas) ou de laisser la conversation en attente.
- **Synchronisation et rétention** : messages, étapes et diffs sont synchronisés Web ↔ CLI (les fichiers du projet ne sont jamais copiés dans le Cloud). Les diffs et sorties de commandes synchronisés sont conservés **90 jours** (mention « Diff expiré » ensuite, messages conservés). Supprimer une conversation supprime sa copie Cloud et la synchronisation, jamais vos fichiers sur disque.

---

## 8. Forfaits

| Usage | Free | Plus / Pro / Max |
|---|---|---|
| Mode **Chat** | Inclus | Inclus |
| Agent et Plan (Cloud, Desktop et CLI) | Non inclus | Inclus |
| Synchronisation en **lecture** sur mAI Web & approbations dans le CLI | Inclus | Inclus |
| **Contrôle à distance** depuis mAI Web (démarrer, approuver, arrêter, vue quasi directe, explorateur lecture seule, annuler dernier run) | Non inclus | Inclus |
| **May** (Web et `mai may`) | Non inclus | Inclus |
| Nombre d'appareils enregistrés | 5 maximum | 5 maximum |

---

## 9. Fin des anciennes interfaces Web locales du CLI et de `mai serve`

Les anciennes interfaces Web/GUI locales embarquées dans le CLI (`app`, `gui-plugins`, interface Web locale) ainsi que la commande `mai serve` ont été retirées afin d'offrir une architecture unique, plus légère et plus sûre. L'interface terminal mAI CLI est conservée et enrichie des vues `/appareils`, `/execution` et `/may`, tandis que **mAI Web**, **mAI Desktop**, **mAI Pulse** et le protocole **ACP** pour éditeurs restent pleinement pris en charge.
