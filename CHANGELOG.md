# Notes de version

## 1.0.0

### Retraits

- **Navigation simplifiée** : mAI Code et mAI CLI ne sont plus présentés comme des applications indépendantes dans le sélecteur d'espaces, la recherche globale ni le centre d'assistance. Les quatre espaces principaux sont désormais mAI, Vibe, BlackWorld et Quizzly, accompagnés de Tools et du Site officiel.

### Nouveautés

- **mAI 1.0.0 — plateforme unifiée** : l'ensemble de la plateforme passe en version 1.0.0 sur le Web et les applications natives.
- **Génération mAI-3** : arrivée de la famille mAI-3 avec la gamme Cloud (mAI-3-Opal, mAI-3-Apex et mAI-3-Omni, qui devient le modèle gratuit par défaut) et la gamme Open Source gratuite (mAI-3-OSS, mAI-3-Coder-OSS et mAI-3-Omni-OSS).
- **Quatre modes complémentaires** : Chat, Agent, Plan et May forment désormais une seule expérience. Le mode Plan fonctionne en lecture seule dès le forfait Free et permet de transformer un plan en tâche Agent liée. May devient votre assistante personnelle continue sur les forfaits payants.
- **May en direct, partages et planification** : vous pouvez désormais suivre et prendre la main en direct sur l'ordinateur de May, partager une réponse précise par lien public, envoyer des retours de qualité, personnaliser le nom utilisé par May et programmer des tâches automatiques.
- **Voix et appels vocaux** : un mode vocal complet est intégré au Chat et à May, avec des réglages audio dédiés, la détection automatique de la parole et la lecture vocale des réponses.
- **Nouveaux outils intégrés** : l'assistant gagne de nouveaux utilitaires du quotidien pour effectuer des calculs, convertir des unités, consulter la date et l'heure, suivre des flux d'actualités, rechercher dans votre espace, analyser des textes et proposer des questions de suivi.
- **Tools et Community Apps** : un nouveau centre réunit vos applications natives, comptes externes connectés, applications communautaires vérifiées, Bots et Skills, avec un contrôle clair des permissions et une confirmation obligatoire pour toute action sensible.
- **Site officiel, documentation et assistance** : ajout de nouveaux guides utilisateur, intégration des fiches complètes de chaque modèle dans la documentation, enrichissement du suivi et des statistiques de tickets d'assistance, et amélioration de la connexion et de la sécurité du compte.

### Améliorations

- **BlackLine et BlackWorld** : optimisation globale des performances, de la fluidité d'affichage, de la sauvegarde, du son et de l'accessibilité des fenêtres et contrôles du jeu.
- **Sécurité et confidentialité** : renforcement de la connexion, de la double authentification, de la gestion des sessions et de la protection générale de la plateforme.
- **Modèles et benchmarks** : harmonisation du catalogue autour de mAI-3 et mise à jour des fiches modèles et tableaux comparatifs.
- **Notifications et automatisations** : fiabilisation des tâches planifiées, de la remise à zéro des quotas hebdomadaires et des notifications push sur mobile, y compris sur iOS.
- **Documentation** : nettoyage des anciens documents devenus inutiles et réorganisation complète de la documentation en ligne pour la version 1.0.0.

### Corrections

- **Maintenances du site** : les maintenances programmées et en cours sont désormais synchronisées automatiquement avec la page de statut officielle Instatus (avec prise en charge de la base de données en secours), s'actualisent correctement et ne provoquent plus de boucles de redirection.
- **Vibe et Stories** : fiabilisation du fil, de la messagerie, des médias des Stories et de l'accès à l'IA intégrée.
- **Site officiel** : correction du chargement de la documentation, de la recherche interne et de plusieurs redirections de navigation.

## 0.9.8

### Nouveautés

- **mAI Code (bêta)** : sortie en bêta de l’atelier de développement mAI Code réunissant l’application de bureau, son interface graphique, le terminal et les modes Agent, Plan et Chat.
- **Paquet npm officiel `@mdevs/cli`** : publication directe du CLI sur npm avec vérification d’intégrité lors de l’installation.
- **Icônes harmonisées dans les applications Desktop** : intégration d’icônes issues du catalogue maison dans les applications de bureau.

### Améliorations

- **Convergence CLI & mAI Code** : unification du CLI et de mAI Code afin de simplifier les mises à jour et l’intégration dans l’application de bureau.
- **Authentification et sécurité du terminal** : renforcement de la connexion (code unique, mot de passe, double authentification) et nettoyage des clés tierces dans l’environnement du terminal.
- **Alignement version 0.9.8** : passage de l’ensemble de la plateforme en version 0.9.8 et publication d’un article dédié à la bêta de mAI Code dans les actualités du Site.

### Corrections

- **Empaquetage npm** : correction de la publication de `@mdevs/cli` pour exclure les fichiers et dépendances internes.
- **Affichage des icônes Desktop** : correction des couleurs et des thèmes appliqués aux icônes dans les applications de bureau.

## 0.9.7

### Corrections

- **Corrections** : corrections multiples apportées.

## 0.9.6

### Nouveautés

- **Introducing mAI-3-OSS in Preview** : découvrez la famille mAI-3-OSS (3-OSS, 3-Omni-OSS et 3-Coder-OSS) en aperçu dans Ollama.

### Améliorations

- **BlackLine / BlackWorld** : améliorations de BlackLine et corrections de bugs dans BlackWorld.

### Corrections

- **Corrections** : corrections de bugs dans mAI et Création.

## 0.9.5

### Retraits

- **Wakies** : l'application Wakies est retirée. Les données déjà enregistrées restent toutefois conservées sans suppression.

### Nouveautés

- **Introducing mAI-2.5** : nous introduisons notre nouvelle génération de modèles : mAI-2.5 Opal, Apex et Omni ! Opal est notre fleuron (raisonnement approfondi, ingénierie logicielle et utilisation autonome de l’ordinateur), Apex l’élite analytique (audit de code et mathématiques) et Omni le modèle agile du quotidien. Omni reste accessible à tous les forfaits ; Opal et Apex sont réservés aux forfaits payants.
- **Suivi de l’utilisation** : dans les conversations, une jauge exprime la consommation en pourcentage du forfait plutôt qu’en nombre de jetons par message. Elle se remet à zéro chaque lundi à 00:00 UTC. L’API publique mAI n’impose plus de quota de requêtes distinct.
- **Changement de forfait** : depuis la page des tarifs, vous pouvez activer un forfait (Plus, Pro ou Max) avec un code, ou revenir au forfait Free sans code après confirmation.
- **BlackWorld** : nous ajoutons BlackWorld, un nouveau monde ouvert au sein même de BlackLine. Ville générée, quartiers, PNJ animés, missions, véhicules, intérieurs visitables et activités : pour le moment, BlackWorld reste en version bêta, mais il est déjà très complet ! Un BlackWorld Pass mensuel (50 paliers, récompenses et boosts) et une boutique l’accompagnent. Conduisez des véhicules, un bus, un tramway et plus encore !
- **Nouveaux modèles d’images** : de nouveaux fournisseurs rejoignent le catalogue d’images, dont la gamme FLUX, pour varier les rendus.
- **Nouveaux plugins** : Slack, Stripe, Cloudflare, PostHog, Linear, Airtable, arXiv, Wikipédia et une Boîte à outils Web rejoignent les plugins de l’Agent.

### Améliorations

- **Historique des conversations** : les conversations épinglées restent à part ; les autres sont classées selon la date du dernier message. Si la génération du titre échoue, le texte du message sert de titre de secours. Le défilement de l’historique est fluide, sans doublon ni saut.
- **Tâches planifiées** : l’Agent, le planning, Vibe, les notifications et Quizzly partagent désormais un mécanisme empêchant deux déclencheurs de lancer le même traitement pour un même créneau.
- **Connexions internes** : mAI gère directement les connexions aux services d’authentification, de sessions et d’intégrations IA.
- **Messages du chat** : refonte des messages, des pièces jointes et des approbations d’outils pour un affichage plus robuste.
- **Vibe** : enrichissement des profils (bandeau, édition, onglets créateur), de la messagerie (modales, modération) et du compositeur de publications.
- **Quizzly** : nouvelles statistiques.
- **Sécurité** : une garde d'origine unique protège les mutations (anti-CSRF) et la lecture des requêtes est bornée en octets (anti-saturation mémoire).
- **Assistance** : affichage plus rapide de l’état des services et écrans de chargement pour éviter les écrans blancs.
- **Dépendances** : mises à jour de sécurité et de compatibilité des composants internes.

### Corrections

- **Fournisseur d’images** : correction de l’erreur « Le fournisseur d’images a renvoyé une erreur » pour les modèles FLUX.
- **Formats audio** : correction de la détection des formats audio (WAV, FLAC, Opus) lors de la synthèse vocale.
- **Corrections diverses** : déploiement de nombreuses corrections majeures.

## 0.9.4

### Nouveautés

- **Quizzly** : refonte de l’interface et ajout de nouvelles fonctionnalités ! mAI connaît mieux votre profil et vos activités, et de nouvelles matières, de nouveaux chapitres et de nouvelles fiches ont été créés.

### Améliorations

- **Performances et chargement** : optimisation du chargement des ressources et performances accrues.

### Corrections

- **Nombreuses corrections** : correction de nombreux bugs majeurs et mineurs ainsi que de vulnérabilités de sécurité.

## 0.9.3

### Nouveautés

- **Quizzly 2.0** : introduction de Quizzly 2.0 : Quizzly devient une vraie application, pas un simple plugin ! Apprenez, accompagnez-vous de mAI pour obtenir des explications et progressez dans vos études et apprentissages. Sachez que l’intelligence artificielle a été amplement utilisée pour la conception de ces quiz. Nous tenions à être clairs sur ce point. Pour plus d’informations, fiez-vous à l’article de blog de présentation de Quizzly.
- **Pages** : écrivez plus rapidement et plus intelligemment avec mAI ! Rédigez dans un éditeur moderne, puis téléchargez vos documents !

### Améliorations

- **Performances et chargement** : optimisation du chargement des ressources et performances accrues.

### Corrections

- **Nombreuses corrections** : application de nombreuses corrections dans l’interface et les plugins.

## 0.9.2

### Nouveautés

- **BlackLine** : intégration de BlackLine, un jeu vidéo divertissant pour patienter pendant le travail de vos agents ! Disponible pour tous les forfaits et sur toutes les plateformes.
- **Conversations sécurisées** : introduction de la fonctionnalité Locked Chats dans mAI pour vous permettre de verrouiller les conversations publiques avec un code PIN à quatre chiffres. Disponible pour tous les forfaits et sur toutes les plateformes, mais uniquement dans mAI Web.

### Améliorations

- **Performances et chargement** : optimisation du chargement des ressources et performances accrues.

### Corrections

- **Nombreuses corrections** : application de nombreuses corrections dans l’API et dans la gestion des requêtes.

## 0.9.1

### Nouveautés

- **Espace de travail Wakies** : environnement personnel intégrant des assistants dédiés (Wakies) configurables, la prise de notes avec arborescence de pages et d’espaces, une messagerie avec gestion des pièces jointes et des tâches planifiées automatisées.
- **Partage et découverte de Wakies** : publication de profils d’agents sur une page publique dédiée avec code QR, consultation sans session et possibilité de cloner ou d’importer un agent public dans son espace.
- **Application sociale Vibe** : réseau social intégré proposant un flux interactif de publications, des réactions, des cercles, des clubs de lecture et une messagerie privée (messages directs et groupes).
- **Stories Vibe** : création et consultation de publications éphémères photo et vidéo visibles 24 heures, avec lecteur dédié, quotas quotidiens adaptés au forfait et contrôle renforcé des médias.
- **Site officiel mAI** : portail officiel intégré dans l’application avec présentation des modèles d’IA, actualités, benchmarks et connexion transparente par authentification unique.
- **Intégrations externes OAuth** : connexion sécurisée de comptes tiers (Google et GitHub) pour étendre les outils et actions disponibles pour l’Agent.
- **Formulaires et récompenses** : onglet dédié dans les paramètres pour répondre à des sondages ou signalements de bugs avec attribution de récompenses.
- **Recherche mAI** : un moteur de recherche complet, avec recherche web, actualités, images et vidéos, résumé par l’IA en continu, sources citées cliquables, discussion de suivi sur un résultat précis, vote de qualité et historique des recherches.
- **Application de bureau et mAI Coder** : intégration de l’atelier mAI Coder et du client de bureau avec une fenêtre « À propos de mAI » (version, canal et plateforme), téléchargement des mises à jour avec suivi de progression, détection et synchronisation fluides sans interruption du travail actif, et lancement de Coder avec la session mAI déjà connectée.
- **Mises à jour automatiques de Coder** : un panneau permet de rechercher et télécharger les mises à jour puis de redémarrer l’application ; il est désactivé lorsque Coder est intégré à mAI Desktop.
- **Recherche dans le sélecteur de modèle** : un filtre rapide (sans tenir compte des accents ni des majuscules) permet de retrouver un modèle dans Coder, avec sélection directe lorsqu’un seul résultat correspond.
- **Catalogue de modèles** : distinction entre le créateur et le fournisseur des modèles, ajout d’un nouveau fournisseur d’images et classement par type (discussion, audio, image).
- **Résolution des conflits de synchronisation** : lorsqu’une mise à jour automatique entre en conflit avec un réglage d’administration, un outil interactif permet de choisir la version à conserver.
- **Réflexion en direct** : le raisonnement des modèles s’affiche au fil de la réponse dans le Chat, au lieu d’apparaître seulement une fois la réponse terminée.
- **Onglet Applications** : les réglages de Vibe et de Wakies sont regroupés dans les paramètres de mAI, avec un sommaire par section.
- **Modification et copie de message** : dans une conversation Wakies, un message peut être modifié (avec conservation de ses pièces jointes) ou copié.
- **Raisonnement dans Vibe** : la réflexion des modèles est conservée et présentée dans un panneau repliable.
- **Outils portables** : calculatrice, date et heure, et lecture d’une page sont disponibles dans Vibe, comme dans le Chat et l’Agent.
- **Compte des tâches planifiées** : les tâches Wakies enregistrent désormais leur consommation réelle de jetons.

### Améliorations

- **Réflexion par répondant** : dans un fil Wakies, chaque assistant expose sa propre réflexion, avec un niveau d’effort adapté aux capacités réelles du modèle.
- **Sélecteur de modèle unifié** : Wakies réutilise le sélecteur du Chat et de l’Agent, avec la même recherche et le même sous-menu de réflexion.
- **Modèle par défaut** : quand ni la conversation ni le Wakie n’imposent de modèle, la préférence enregistrée de l’utilisateur s’applique, comme dans les autres espaces.
- **Enregistrement du déploiement** : les applications natives détectent correctement la version Web active et vérifient la version de Coder embarquée avant tout lancement.
- **Journalisation de l’usage** : la traduction et les commentaires IA de Vibe sont désormais comptabilisés dans les quotas.
- **Modèles audio** : l’accès dépend désormais du forfait plutôt que du libellé « gratuit », avec un choix de secours pour éviter une liste vide.
- **Vérification d’identité** : centralisation et harmonisation sur l’ensemble du service.
- **Sécurité** : renforcement de la protection de la navigation et de la limitation des requêtes excessives.
- **Chargement des pages** : ajout d’écrans de chargement sur toutes les pages de l’espace de travail pour fluidifier la navigation sans écran blanc.
- **Tâches planifiées** : ordonnancement automatique unifié pour les tâches de l’Agent, du planning, de Wakies et de Vibe.
- **Accessibilité et ergonomie** : amélioration de l’accessibilité, de la navigation au clavier et de l’ergonomie mobile sur l’ensemble de l’interface.
- **Envoi de fichiers** : harmonisation des plafonds d’envoi et contrôle renforcé de la taille réelle des médias.
- **Interface** : francisation complète et nettoyage général.

### Corrections

- **Compte fantôme dans Coder** : une réponse incomplète ne génère plus un compte « Free » à zéro jeton ; le profil incomplet est désormais signalé.
- **Session expirée et pannes réseau** : une session invalide déconnecte l’utilisateur et l’invite à se reconnecter, tandis qu’un incident temporaire ou une panne réseau est mieux distingué d’une erreur d’authentification et conserve les informations déjà connues.
- **Installation de Coder impossible** : correction de la source de téléchargement et retrait de l’option portable sur Windows.
- **Terminal local** : un composant manquant affiche désormais un message explicite au lieu de fermer l’application, et la détection du CLI ne confond plus l’exécutable de mAI Desktop avec celui du CLI.
- **Boucle de redirection** : la bascule entre la connexion et l’éditeur de Coder ne boucle plus.
- **Palette de réactions des Wakies** : l’interface et le serveur proposent désormais la même liste d’émojis ; quatre réactions auparavant refusées fonctionnent maintenant.
- **Autoréaction** : un compte ne peut plus réagir à son propre message.
- **Réflexion interrompue** : la collecte du raisonnement est plafonnée sans tronquer son affichage, et les réponses cumulatives ne sont plus dupliquées.
- **Modèles en double** : la liste des modèles ne contient plus de doublons dans l’application Web ni dans Coder, et les réglages d’administration sont conservés après synchronisation.
- **Double adresse dans Coder** : cohérence des adresses utilisées pour le fournisseur, le compte et les modèles.
- **Recherche mAI** : correction de l’affichage des images distantes bloquées, avec filtrage renforcé des adresses non autorisées.
- **Compte des jetons** : prise en charge correcte des totaux explicites et des limites égales à zéro, et correction du double comptage sur les réponses des modèles qui raisonnent.
- **Connexion Google et GitHub** : remplacement de l’erreur de configuration du coffre de secrets par un message explicite lorsque l’instance n’est pas prête, et désactivation temporaire du bouton « Connecter ».
- **Enregistrement des paramètres de Vibe** : les réglages de Vibe, du cercle et du thème s’enregistrent désormais correctement depuis les paramètres de mAI.
- **Page Coder** : la section « Pourquoi mAI Coder est une application desktop native ? », le badge « agent-first » et le bloc sur le respect des données ont été retirés de la page.
- **Planification et Préférences** : rétablissement de l’accès pour les comptes identifiés par leur courriel.
- **Tâches planifiées** : les tâches bloquées par un quota atteint sont désormais reportées automatiquement au lieu d’être interrompues.
- **Formulaires des paramètres** : correction du filtre de dates empêchant leur chargement.
- **Cases à cocher** : correction du dimensionnement et de l’alignement dans les modales et formulaires.
- **Résultats récents** : fiabilisation de l’affichage des résultats les plus récents dans la recherche, le profil et la mémoire.

## 0.9.0

### Nouveautés

- **Statistiques détaillées** : historique de consommation de jetons texte et audio, générations d’images, conversations et classement des modèles, avec filtres par période, contenu, mode, modèle et projet.
- **Activité du compte** : calendrier sur douze mois, séries de jours consécutifs, pic hebdomadaire, durée des tâches Agent et classement des outils utilisés.
- **Analyse avec l’IA et partage** : préparation d’une demande d’analyse dans le Chat et export visuel des statistiques.
- **Recherche globale** : recherche dans les conversations, projets, Bots, Skills et applications depuis une page dédiée.
- **Langues** : réglages de dictée vocale et traduction des messages vers la langue choisie.
- **Bots personnalisables** : éditeur d’instructions, réglage de température, choix d’icône et de couleur.
- **Skills et MCP personnels** : accès direct à la création et à la gestion de ses Skills et de ses serveurs MCP depuis Applications.
- **Notes de version** : nouvelle page accessible depuis l’assistance, avec l’historique des évolutions.

### Améliorations

- Interface harmonisée, navigation du Chat et de l’Agent améliorée, et nouveau symbole de robot lisible dans les thèmes clair et sombre.
- Sélection du niveau de réflexion de l’Agent et paramétrage des outils des tâches planifiées clarifiés.
- Brouillon partagé lors de la bascule entre Chat et Agent ; commandes de conversation et export d’historique améliorés.
- Quotas de Bots adaptés aux forfaits : 15 pour Plus, 25 pour Pro, sans plafond pour Max.
- Sécurisation renforcée des configurations MCP (chiffrement des identifiants et contrôles d’autorisations).
- Meilleur encadrement des extensions et récupération de session améliorée.

### Corrections

- Correction du classement des modèles empêchant parfois le chargement des statistiques.
- Le bouton « Réessayer » relance directement la requête de statistiques.
- Les indicateurs à zéro ne sont plus affichés comme des résultats lorsque le premier chargement échoue.
- L’outil « Analyser mes statistiques » reste désactivé au chargement et ne s’active qu’à la demande depuis « Analyser avec l’IA ».
- Le bouton d’analyse ouvre le mode Chat et reste indisponible tant que les données ne sont pas chargées correctement.
- Les outils sélectionnés ne sont plus affichés en double au-dessus et dans le champ de saisie.
- Le bouton « Avancé » des Skills est remplacé par des accès explicites à la gestion et à la création.
- Les fiches de modèles MCP s’ouvrent dans l’onglet courant avec la navigation de l’application.
- Les notes de version restent accessibles sans connexion.