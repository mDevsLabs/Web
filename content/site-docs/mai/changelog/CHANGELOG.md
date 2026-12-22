## [Version 3.2.0](https://github.com/mDevsLabs/mAI/releases/latest)

<sup>Released on **2026-12-22**</sup>

**Title:** CLI pont unique, May CLI & contrôle à distance
**Type:** feature
**Icon:** Terminal

#### CLI mAI & May en ligne de commande
- Session CLI interactive en mode ligne (`mai`) et prompt direct (`mai "…"`), avec commandes françaises (`mai appareils`, `mai dossiers`, `mai conversations`, `mai plugins`, `mai may`, `mai update` / `/update`).
- **May dans le CLI** : même fil unique cloud que sur mAI Web, 20 derniers messages à l'ouverture, briefing quotidien unique tous supports confondus, approbations interactives `oui / non / détail` et zéro accès disque local (sauf pièce jointe explicite `--fichier`).
- Connexion CLI double voie (navigateur mAI ou OTP/TOTP), session glissante de 30 jours révocable par appareil et plafond de 5 appareils par compte.

#### Contrôle à distance, synchronisation et sécurité
- Choix du lieu d'exécution (**Cloud** ou **appareil en ligne + dossier autorisé**) figé à la création des conversations Agent et Plan, filiation Plan → Agent sur le même lieu, livrable Plan `~/.mai/plan/` synchronisé sur le Web.
- Vue Web intégrée quasi directe (forfaits Plus, Pro et Max) avec approbations, arrêt, explorateur de fichiers en lecture seule, annulation du dernier run par checkpoint avec détection de conflits et proposition de bascule Cloud liée quand l'appareil est hors ligne.
- Durcissement workspace-trust (MCP/plugins projet non auto-exécutés, verrou Plan lecture seule, purge du JWT des sous-processus, denylist des dossiers sensibles, `.env` jamais lu, signatures anti-rejeu et relais serveur sans exposition de l'URL de tunnel).
- Synchronisation Web ↔ CLI des messages, étapes et diffs (rétention 90 jours avec mention « Diff expiré », suppression par tombstone sans toucher aux fichiers locaux).

#### Retrait des interfaces locales du CLI
- Suppression des anciennes interfaces locales embarquées du CLI (TUI plein écran, mode `mini`, interface Web locale) au profit du CLI ligne et de mAI Web. mAI Desktop Web, mAI Pulse et le protocole ACP headless restent intacts.

## [Version 3.1.0](https://github.com/mDevsLabs/mAI/releases/latest)

<sup>Released on **2026-12-21**</sup>

**Title:** Recherche approfondie & Connecteurs Plugins
**Type:** feature
**Icon:** Search

#### Recherche approfondie (Deep Research)
- Jobs de recherche en arrière-plan survivant à la fermeture d'onglet, reprise événementielle et annulation propre.
- Plan auto-généré et modifiable en cours d'exécution (ajout, retrait, relance d'angles et historique).
- Collecte multi-sources (web, fichiers, projets, Bibliothèque, connecteurs personnels) avec séparation stricte web vs personnel et score de fiabilité explicable.
- Rapport document structuré, garde anti-hallucination, citations cliquables et export **Markdown / PDF** (liens cliquables dans le PDF).

#### Connecteurs Plugins & Plugins personnalisés
- Socle générique de connecteurs avec OAuth 2.0 / PKCE / GitHub App (+ repli jeton personnel), rafraîchissement atomique, révocation immédiate, résilience rate-limit et cartes UI typées dans le chat.
- Indexation incrémentale plein texte isolée par utilisateur et purgée à la déconnexion.
- **GitHub** : PR (détail, diff borné, checks, reviews), releases et Actions (workflows, runs, jobs, logs bornés), sans merge/suppression/push.
- **Google** : connexion unique avec Gmail (brouillons uniquement), Agenda et Drive en consentement incrémental.
- **Notion** : mise à jour de page approuvée et indexation des pages accessibles.
- **Vercel** : lecture des domaines et redéploiement approuvé, sans aucun accès aux variables d'environnement.
- **Plugins personnalisés** : support OAuth 2.0 + PKCE (client public ou confidentiel), caps serveur alignés (30 s, 60 req/min), exécution REST déclarative câblée dans Chat/Agent/Plan/May, banc de test borné et re-consentement sur élargissement de permissions.

#### May
- Briefing enrichi depuis les connecteurs indexés, alertes proactives critiques dédupliquées et désactivables, permissions d'écriture par connecteur désactivées par défaut (opt-in explicite).

## [Version 3.0.0](https://github.com/mDevsLabs/mAI/releases/latest)

<sup>Released on **2026-12-15**</sup>

**Title:** Lancement de la génération mAI-3 & refonte compte site
**Type:** feature
**Icon:** Sparkles

#### Modèles mAI-3 (Cloud 1M & Open Source 256K)
- **Gamme Cloud (1M tokens)** : Sortie de **mAI-3-Opal** (tâches complexes et raisonnement puissant), **mAI-3-Apex** (intelligence au meilleur rapport qualité/prix) et **mAI-3-Omni** (modèle par défaut gratuit pour le quotidien et la réflexion légère), avec prise en charge native des images et des outils.
- **Gamme Open Source (256K tokens)** : Sortie officielle de **mAI-3-OSS**, **mAI-3-Coder-OSS** et **mAI-3-Omni-OSS** (gratuit), disponibles en local (Ollama / Hugging Face) et en exécution Cloud via l'API mAI.
- **Identité souveraine & opacité** : Injection systématique de l'identité **mAI-3** et masquage complet des modèles sous-jacents côté API, sélecteur, site officiel et benchmarks.

#### Site & Compte
- **Mon compte (`/account`)** : Suppression des compteurs de quotas redondants (consultables dans `/settings?tab=usage`) pour recentrer la page sur le profil et la gestion des **appareils connectés**, et suppression définitive du panneau de réinitialisation.

## [Version 1.0.0](https://github.com/mDevsLabs/mAI/compare/v0.9.0...v1.0.0)

<sup>Released on **2026-06-28**</sup>

#### Récompenses et ludification
- **Quêtes**: Création de 700 quêtes quotidiennes à difficulté allégée (10-30 MP) et 700 quêtes hebdomadaires standards (100-150 MP) entièrement rédigées en français sans aucun numéro générique.
- **Badges**: Création de 100 badges uniques associés à 100 emojis différents, classés par rareté (50 Rare, 30 Épique, 10 Légendaire, 7 Mythique, 3 Ultra) avec tags colorés d'Ant Design.
- **Niveau**: Courbe de progression réajustée pour demander exactement 200 MP par niveau.
- **Bonus**: Limitation à 3 quêtes quotidiennes bonus par jour maximum avec message d'erreur d'Ant Design en cas de dépassement.
- **FAQ & Paramètres**: Intégration d'une FAQ en Markdown de 10 guides, contours de l'accordéon polis, suppression des emojis superflus dans les titres, et réorganisation de l'onglet Paramètres en 4ème position dans le menu déroulant.

#### Compagnons virtuels (mascottes)
- **Orientation des pattes**: Correction du bug d'orientation des jambes/pattes du compagnon lors de son déplacement vers la droite (la jambe va maintenant dans le sens naturel de la marche).

#### Localisation (i18n)
- **Langues**: Traduction intégrale et manuelle de toutes les clés de gamification (`gamification.*`), de compagnons (`settingPets.*`), et de navigation (`tab.rewards*`, `tab.pets`) dans les 18 langues de l'application.

#### Performances et interface
- **Performances**: Mémoïsation du composant `BadgeCard` pour un chargement instantané et une recherche fluide sans aucun lag de rendu.
- **Colonnes de badges**: Correction du bug d'affichage en colonnes multiples (interpolation de la variable `${columns}`).
- **Page Niveau**: Effets de fondu de page (`fadeIn`), pulsation lumineuse (`pulseGlow`) sur le cercle, et survol interactif sur les cartes de statistiques.