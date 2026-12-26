# mAI CLI : pont unique, May en ligne de commande et contrôle à distance

Avec cette mise à jour, le CLI **`mai`** devient l'unique pont entre **mAI Web**, votre compte mAI et vos fichiers locaux — sans architecture dupliquée et avec **mAI Web** comme seule interface graphique.

## Ce qui arrive

- **Interface mAI CLI enrichie & commandes en français** : `mai` ouvre votre interface terminal interactive dans le dossier courant avec les nouvelles vues `/appareils`, `/execution` et `/may`, complétées par les commandes `mai appareils`, `mai dossiers`, `mai conversations`, `mai plugins` et `mai may`.
- **May dans le CLI (`mai may`)** : discutez avec May depuis votre terminal sur le **même fil unique cloud** que sur mAI Web (20 derniers messages affichés à l'ouverture, briefing quotidien unique tous supports confondus, approbations interactives `oui / non / détail`, aucun accès à votre disque local hors pièce jointe explicite).
- **Applications et Plugins OAuth unifiés** : vos connecteurs du compte mAI sont disponibles dans le CLI (`mai plugins liste|statut|connecter|déconnecter`) et exécutés côté serveur via la passerelle cloud — aucun jeton OAuth ne descend jamais sur votre appareil.
- **Appareils enregistrés et dossiers autorisés** : jusqu'à 5 appareils par compte, enregistrement automatique au login (navigateur ou OTP/TOTP, session glissante 30 jours), mode de disponibilité au choix (service d'arrière-plan ou CLI ouvert seulement) et confinement strict aux racines autorisées sur l'appareil (dossiers sensibles bloqués, `.env` jamais lu).
- **Contrôle à distance depuis mAI Web (Plus, Pro et Max)** : choisissez **Cloud** ou un **appareil en ligne + dossier** à la création d'une conversation Agent ou Plan, suivez le run en quasi direct dans mAI Web, approuvez ou refusez les actions, parcourez le dossier en lecture seule et annulez le dernier run depuis son checkpoint avec détection de conflits.
- **Synchronisation Web ↔ CLI** : toutes vos conversations (Chat, Agent, Plan et May) sont synchronisées entre le Web et le CLI sans jamais copier les fichiers source de vos projets dans le Cloud (rétention 90 jours pour les diffs synchronisés).

## Ce qui disparaît (et par quoi c'est remplacé)

Pour alléger le binaire et unifier l'expérience, les anciennes interfaces Web/GUI locales embarquées dans le CLI (**interface Web locale, `app`, `gui-plugins`**) ainsi que la commande **`mai serve`** ont été retirées. Elles sont remplacées par :

- l'**interface terminal mAI CLI** conservée et adaptée aux appareils et exécutions (`mai`, `/appareils`, `/execution`, `/may`) ;
- **mAI Web** (accessible aussi via **mAI Desktop** et **mAI Pulse**) comme unique interface graphique ;
- le protocole **ACP headless** conservé pour les intégrations éditeurs.

Vos anciennes sessions locales restent consultables et reprenables sans perte d'historique.
