# Notes de version

## 1.0.0

### Nouveautés

* **mAI 1.0.0 — plateforme unifiée** : passage de toute la plateforme en version `1.0.0` (application Web, mAI Code, CLI, applications natives et paquets du monorepo).
* **Génération mAI-3** : arrivée de la famille souveraine mAI-3 avec la gamme Cloud (mAI-3-Opal, mAI-3-Apex et mAI-3-Omni, contexte 1M ; Omni devient le modèle par défaut gratuit) et la gamme Open Source 256K (mAI-3-OSS, mAI-3-Coder-OSS et mAI-3-Omni-OSS, gratuite) exécutée via le serveur Instabox. L'identité mAI-3 est injectée et les modèles sous-jacents restent masqués.
* **Trois modes Chat, Agent et Plan** : Plan est strictement en lecture seule côté serveur (aucune écriture, mémoire, génération média ou exécution de code) et ouvert dès le forfait Free, en Cloud comme sur Desktop. « Exécuter ce plan dans Agent » crée une conversation enfant liée (`Chat.parentChatId`, `planMeta`) avec le plan Markdown injecté. Sur Desktop, Agent et Plan locaux sont ouverts dès Free avec le quota hebdomadaire partagé ; Agent Cloud reste réservé aux forfaits payants.
* **mAI Tools** : nouveau système central d'applications sous `/tools` réunissant applications natives, Connected Apps, Community Apps, Bots (`/agents`) et Skills, avec Vibe exposé en lecture seule. Manifeste 1.0.0, huit permissions granulaires (`read`, `write`, `create`, `delete`, `sensitive`, `personal_data`, `network`, `desktop_local`), approbation obligatoire pour les actions destructives ou sensibles, révocation dynamique des permissions et audit unifié.
* **Community Apps sécurisées** : moteur HTTP déclaratif sans code arbitraire exécuté par Next.js, allowlist d'hôtes HTTPS, protection SSRF avec DNS épinglé, plafonds 30 s / 1 Mo / 2 Mo / 60 requêtes par minute, interface déclarative ou iframe isolée (`sandbox`), secrets auteur/installateur séparés et chiffrés, banc de test, publication et revue administrateur.
* **Navigation 1.0.0** : les espaces principaux deviennent mAI, Vibe, BlackWorld (`/blackline`) et Quizzly ; mAI Tools a sa propre entrée (`/tools`) et le Site reste accessible via un lien discret. mAI Code et mAI CLI ne figurent plus comme espaces indépendants : `/code` et `/coder` mènent vers Agent (`/?mode=agent&source=code`) et `/settings?tab=applications` vers `/tools`.
* **mAI Desktop & mAI Code 1.0.0** : mAI Desktop embarque désormais l'interface SolidJS de mAI Code dans une `WebContentsView` reliée au serveur local `mai serve` (`local-runtime-view.ts`) ; `mai://code` ouvre le mode Agent local et `mai://cli` conserve l'outil terminal mAI CLI. Le catalogue de repli de mAI Code passe à mAI-3 (`mai-3-omni`, `mai-3-omni-oss`).
* **Site officiel & support** : authentification et API du Site passent en direct sur Next.js et Neon (`/api/site/v1/auth/*`), sans relais Val Town ; ajout des pages Documentation et Téléchargements, statistiques et suivi des tickets d'assistance, profils de facturation (`subscription_billing_profiles`) et refonte de la navigation, des actualités, des tarifs et de la recherche du Site.
* **BlackWorld enrichi** : nouveaux biomes forêt/montagne et lac/zoo, extensions des transports (bus, tramway, métro), nouvelles missions et contrats, superpositions carte et missions, applications téléphone (monde, social, combat).
* **Documentation & lancement** : guide technique [`docs/1-web/MAI_TOOLS.md`](docs/1-web/MAI_TOOLS.md), README remis à jour pour la 1.0.0

### Améliorations

* **Sécurité & authentification** : politiques dédiées pour la connexion, l'inscription, le renvoi de code et le hachage des mots de passe, gestion du 2FA/TOTP, révocation de session et état de compte synchronisé Redis/Neon.
* **Modèles & catalogue** : synchronisation OpenRouter qui protège les alias souverains mAI, masque les modèles sous-jacents, intègre Instabox et aligne les valeurs par défaut (`mai-3-omni`) des agents et tâches planifiées.
* **Base de données** : migrations 0124 à 0127 (modes Plan, mAI Tools, catalogue mAI-3, profils de facturation), toutes idempotentes et inscrites au journal Drizzle.
* **Applications & architecture** : retrait des derniers modules et relais hérités Val Town, découpage des gros modules Site/Vibe/BlackWorld/Quizzly, backend Vibe modularisé et allègement du coach Quizzly.
* **Qualité** : nouveaux tests unitaires sur les modes, mAI Tools, permissions, isolation des iframes, catalogue de modèles et documentation du Site ; vérifications Biome et TypeScript disponibles pour la racine et `apps/code`.

### Corrections

* **Vibe & Stories** : contrôles serveur renforcés sur les médias et quotas des Stories, accès Vibe et raisonnement de l'IA révisés, stabilité du fil et de la messagerie.
* **Site** : suppression des routes de relais Val Town obsolètes, correction des routes d'API, du chargement de la documentation et des redirections de navigation.
* **mAI Code** : purge des références et variables de fournisseurs tiers, synchronisation fiable du catalogue plugins/MCP et alignement de version 1.0.0 sur les 29 paquets `@mdevs/*` d'`apps/code` (38 `package.json` au total dans le monorepo).

## 0.9.8

### Nouveautés

* **mAI Code (Bêta)** : sortie en bêta de l'atelier de développement mAI Code (`apps/code`) regroupant l'application Electron native, l'interface SolidJS, la TUI terminal et les modes Agent, Plan et Chat.
* **Paquet npm officiel `@mdevs/cli`** : préparation et publication directe de `apps/code/packages/cli` en un paquet npm autonome doté d'un script `postinstall` vérifiant l'empreinte SHA-256 via `installer-manifest.json` depuis les releases GitHub `mDevsLabs/Web`.
* **Icônes `@mdevs/icons` dans les applications Desktop** : remplacement des SVG écrits en dur par les icônes SVG du catalogue `@mdevs/icons` dans `apps/desktop` (`about`, `terminal`, `offline`) et enregistrement typé dans `apps/code/packages/desktop`.

### Améliorations

* **Convergence CLI & mAI Code** : suppression du wrapper séparé `apps/cli` ; la compilation, les tests, les workflows CI/CD et l'embarquement dans `apps/desktop` ciblent désormais directement `apps/code/packages/cli`.
* **Authentification souveraine et isolation shell** : conservation stricte du fournisseur `mai` (OTP, mot de passe, 2FA, `MAI_SESSION_TOKEN`) avec purge des clés API tierces dans `bin/mai.cjs`.
* **Alignement version 0.9.8** : passage complet des 38 paquets `package.json` du monorepo en version `0.9.8`, avec lancement du billet dédié à la bêta de mAI Code dans les actualités du site.

### Corrections

* **Empaquetage npm sans fuites workspace** : génération d'un manifeste public isolé dans `script/pack-npm.mjs` afin d'exclure les dépendances `workspace:*` et les binaires locaux lors de la publication `@mdevs/cli`.
* **Compatibilité thématique des icônes Desktop** : normalisation des attributs `color`/`style` sur les SVG bruts de `@mdevs/icons` injectés au build dans `apps/desktop` pour préserver `currentColor` et les couleurs d'état.

## 0.9.7

### Corrections
* **Corrections** : corrections multiples apportées

## 0.9.6

### Nouveautés

* **Introducing mAI-3-OSS in Preview** : découvrez la famille mAI-3-OSS (3-OSS, 3-Omni-OSS et 3-Coder-OSS) en preview dans Ollama.

### Améliorations

* **BlackLine/BlackWorld** : améliorations de BlackLine et corrections de bugs dans BlackWorld.

### Corrections

* **Corrections** : corrections de bugs dans mAI et Création

## 0.9.5

### Retraits

* **Wakies** : l'application Wakies et son espace `/wakies` sont retirés. Les données déjà persistées restent dans la base et les migrations appliquées sont conservées ; aucune DDL destructive n'est exécutée.

### Nouveautés

* **Introducing mAI-2.5** : nous introduisons notre nouvelle génération de modèles : mAI-2.5 Opal, Apex et Omni ! Opal est notre fleuron (raisonnement approfondi, ingénierie logicielle et utilisation autonome de l’ordinateur), Apex l’élite analytique (audit de code et mathématiques) et Omni le modèle agile du quotidien. Omni reste accessible à tous les forfaits ; Opal et Apex sont réservés aux forfaits payants.
* **Suivi de l’utilisation** : dans les conversations, une jauge exprime la consommation en pourcentage du forfait plutôt qu’en nombre de jetons par message. Elle se remet à zéro chaque lundi à 00:00 UTC. L’API publique mAI n’impose plus de quota de requêtes distinct.
* **Changement de forfait** : depuis la page des tarifs, vous pouvez activer un forfait (Plus, Pro ou Max) avec un code, ou revenir au forfait Free sans code, après confirmation.
* **BlackWorld** : nous ajoutons BlackWorld, un nouveau monde ouvert au sein même de BlackLine. Ville générée, quartiers, PNJ animés, missions, véhicules, intérieurs visitables et activités : pour le moment, BlackWorld reste une version bêta mais très complète ! Un BlackWorld Pass mensuel (50 paliers, récompenses et boosts) et une boutique l’accompagnent. Conduisez des véhicules, un bus, tramway et plus encore !
* **Nouveaux modèles d’images** : de nouveaux fournisseurs rejoignent le catalogue d’images, dont la gamme FLUX, pour varier les rendus.
* **Nouveaux plugins** : Slack, Stripe, Cloudflare, PostHog, Linear, Airtable, arXiv, Wikipédia et une Boîte à outils Web (URL, regex, JWT, Base64, SHA-256, CSV) rejoignent les plugins de l’Agent.

### Améliorations

* **Historique des conversations** : les conversations épinglées restent à part ; les autres sont classées selon la date du dernier message. Si la génération du titre échoue, le texte du message sert de titre de secours. Le défilement de l’historique est paginé sans doublon ni saut.
* **Tâches planifiées** : l’Agent, le planning, Vibe, les notifications et Quizzly partagent un mécanisme qui empêche deux déclencheurs de lancer le même traitement pour un même créneau. Les réveils passent par GitHub Actions et le cron quotidien de Vercel, avec des ticks paresseux en secours.
* **Migrations** : mAI gère directement les connexions en base de données (authentification, codes de connexion, sessions, intégrations IA), sans passer par Val Town, en cours de dépréciation.
* **Messages du chat** : messages, pièces jointes et approbations d’outils ont été refondus pour un affichage plus robuste.
* **Vibe** : profils (bandeau, édition, onglets créateur), messagerie (modales, modération) et compositeur de publications ont été enrichis.
* **Quizzly** : nouvelles statistiques.
* **Sécurité** : une garde d’origine unique protège les mutations (anti-CSRF) et la lecture des requêtes est bornée en octets (anti-saturation mémoire).
* **Assistance** : l’état des services est mis en cache et des squelettes de chargement évitent les écrans blancs.
* **Dépendances** : montées de versions (mermaid 12, Electron 45, SDK AI 7, Biome, Vitest…) validées par les tests.

### Corrections

* **Fournisseur d’images** : correction de l’erreur « Le fournisseur d’images a renvoyé une erreur » pour les modèles FLUX, qui doivent être appelés dans un format dédié.
* **Formats audio** : la synthèse vocale ne renvoie plus du WAV, FLAC ou Opus encapsulé en `audio/mp3` ; le type MIME suit désormais le format réellement produit.
* **Corrections diverses** : déploiement de nombreuses corrections majeures.

## 0.9.4

### Nouveautés

* **Quizzly** : refonte de l'interface et de nouvelles fonctionnalités ont été ajoutées ! mAI connaît mieux votre profil, vos activités et de nouvelles matières, chapitres et fiches ont été crées.

### Améliorations

* **Performances et chargement** : optimisation du chargement des ressources et performances accrues.

### Corrections

* **Nombreuses corrections** : correction de nombreux bugs majeurs et mineurs ainsi que des vulnérabilités de sécurité

## 0.9.3

### Nouveautés

* **Quizzly 2.0** : introduction de Quizzly 2.0 : Quizzly devient une vraie application, pas un simple plugin ! Apprenez, accompagnez vous d'mAI pour des explications et progressez dans vos études et apprentissages. Sachez que l'intelligence artificielle a été amplement utilisée pour la conception de ces quiz. Nous tenions à être clair sur ce point. Pour plus d'informations, fiez vous à l'article de blog d'introduction de Quizzly.
* **Pages** : écrivez plus rapidement et plus intelligemment avec mAI ! Rédigez dans un éditeur moderne puis téléchargez vos documents !

### Améliorations

* **Performances et chargement** : optimisation du chargement des ressources et performances accrues.

### Corrections

* **Nombreuses corrections** : application de nombreuses corrections dans l'interface et les plugins

## 0.9.2

### Nouveautés

* **Blackline** : intégration de BlackLine, un jeu vidéo divertissant pour attendre vos agents en jouant ! Disponible pour tous les plans et sur toutes les plateformes.
* **Conversations sécurisées** : introduction de la fonctionnalité Locked Chats dans mAI pour vous permettre de verrouiller les conversations publiques avec un code PIN à 4 chiffres. Disponible pour tous les plans et sur toutes les plateformes mais uniquement dans mAI Web.



### Améliorations

* **Performances et chargement** : optimisation du chargement des ressources et performances accrues.

### Corrections

* **Nombreuses corrections** : application de nombreuses corrections dans l'API et dans la gestion des requêtes.

## 0.9.1

### Nouveautés

* **Recherche mAI** : un moteur de recherche complet, avec recherche web, actualités, images et vidéos, un résumé par l’IA affiché en continu, les sources citées cliquables, une discussion de suivi sur un résultat précis, un vote de qualité et un historique des recherches conservé.
* **Application de bureau** : une fenêtre « À propos de mAI » présente la version, le canal, la plateforme et les versions d’Electron, de Node et de Chromium. Les mises à jour se téléchargent depuis l’application, avec progression, et Coder se lance avec la session mAI déjà connectée.
* **Mises à jour automatiques de Coder** : un panneau complet recherche, télécharge et redémarre l’application. Les préversions sont détectées par commit, et le panneau est neutralisé quand Coder est fourni avec mAI Desktop.
* **Recherche dans le sélecteur de modèle** : un filtre insensible aux accents et à la casse permet de retrouver un modèle dans Coder, avec sélection directe quand un seul correspond.
* **Catalogue de modèles** : le laboratoire concepteur est distingué du fournisseur d’accès, un nouveau fournisseur d’images rejoint le catalogue, les modèles sont typés (chat, audio, image) et l’API permet de filtrer par type.
* **Résolution des conflits de synchronisation** : lorsqu’une mise à jour automatique écrase une surcharge d’administration, un résolveur interactif est proposé en ligne de commande. Sans résolveur, la base l’emporte.
* **Réflexion en direct** : le raisonnement des modèles s’affiche au fil de la réponse dans le Chat, au lieu d’apparaître seulement une fois la réponse terminée.
* **Onglet Applications** : les réglages de Vibe et de Wakies sont regroupés dans les paramètres de mAI, avec un sommaire par section.
* **Modification et copie de message** : dans une conversation Wakies, un message peut être modifié — ses pièces jointes d’origine sont conservées — ou copié.
* **Raisonnement dans Vibe** : la réflexion des modèles est conservée et présentée dans un panneau repliable.
* **Outils portables** : calculatrice, date et heure et lecture d’une page sont disponibles dans Vibe, comme dans le Chat et l’Agent.
* **Compte des tâches planifiées** : les tâches Wakies enregistrent enfin leur consommation réelle de jetons.

### Améliorations

* **Réflexion par répondant** : dans un fil Wakies, chaque assistant expose sa propre réflexion. Le niveau d’effort proposé correspond à ce que le modèle sait réellement faire.
* **Sélecteur de modèle unifié** : Wakies réutilise le sélecteur du Chat et de l’Agent, avec la même recherche et le même sous-menu de réflexion.
* **Modèle par défaut** : quand ni la conversation ni le Wakie n’imposent de modèle, la préférence enregistrée de l’utilisateur s’applique, comme dans les autres espaces.
* **Enregistrement du déploiement** : les applications natives identifient le déploiement Web courante sans mise en cache, et la version de Coder embarquée est vérifiée avant tout lancement.
* **Journalisation de l’usage** : la traduction et les commentaires IA de Vibe sont désormais comptés dans les quotas, au lieu d’être ignorés ou estimés.
* **Modèles audio** : l’accès ne dépend plus du suffixe « gratuit » mais du forfait, et un jeu de repli évite un sélecteur vide.

### Corrections

* **Compte fantôme dans Coder** : une réponse vide de l’API de consommation ne fabrique plus un compte « Free » à zéro jeton. Le profil incomplet est signalé à l’utilisateur.
* **Session expirée** : un jeton invalide efface la session locale et invite à se reconnecter, tandis qu’une panne réseau conserve l’identité déjà connue.
* **Installation de Coder impossible** : le dépôt de releases pointe désormais vers le bon projet, et le paquet portable n’est plus proposé sur Windows.
* **Terminal local** : un module natif manquant affiche un message explicite au lieu d’arrêter l’application, et la détection du CLI ne confond plus l’exécutable de mAI Desktop avec celui du CLI.
* **Boucle de redirection** : la bascule entre la connexion et l’éditeur de Coder ne boucle plus.
* **Palette de réactions des Wakies** : le serveur et l’interface proposent la même liste d’émojis. Quatre réactions acceptées par l’interface étaient refusées par le serveur.
* **Auto réaction** : un compte ne peut plus réagir à son propre message.
* **Réflexion interrompue** : la collecte du raisonnement est plafonnée sans jamais tronquer son affichage, et les réponses cumulatives ne sont plus dupliquées.
* **Modèles en double** : la liste des modèles ne contient plus de doublons, ni dans l’application Web ni dans Coder, et les surcharges d’administration survivent à la synchronisation.
* **Double adresse d’API** : dans Coder, le fournisseur, le compte et les modèles visent le même hôte.
* **Recherche mAI** : les images distantes qui bloquent l’affichage passent par un proxy sûr, et les hôtes internes sont refusés.
* **Compte des jetons** : le relevé accepte un total de jetons explicite, et les limites de jetons peuvent valoir zéro.
* **Connexion Google et GitHub** : l’erreur « le coffre de secrets n’est pas configuré » est remplacée par un encart explicite qui nomme la variable d’environnement manquante, et le bouton « Connecter » est désactivé tant que l’instance n’est pas prête.
* **Enregistrement des paramètres de Vibe** : les réglages de Vibe, du cercle et du thème s’enregistrent enfin depuis les paramètres de mAI. Les appels Vibe passent par un relais authentifié par la session, au lieu d’être refusés par le serveur faute de jeton.
* **Page Coder** : la section « Pourquoi mAI Coder est une application desktop native ? », le badge « agent-first » et le bloc sur le respect des données ont été retirés de la page.

## 0.9.1

### Nouveautés

* **Espace de travail Wakies** : environnement personnel intégrant des assistants dédiés (Wakies) configurables, la prise de notes avec arborescence de pages et espaces, une messagerie avec gestion des pièces jointes et des tâches planifiées automatisées.
* **Partage et découverte de Wakies** : publication de profils d’agents sur une page publique dédiée avec code QR, consultation sans session et possibilité de cloner ou d’importer un agent public dans son espace.
* **Application sociale Vibe** : réseau social intégré proposant un flux interactif de publications, des réactions, des cercles, des clubs de lecture et une messagerie privée (DMs et groupes).
* **Stories Vibe** : création et consultation de publications éphémères photo et vidéo visibles 24 heures, avec lecteur dédié, quotas quotidiens adaptés au forfait et contrôle strict des médias.
* **Site officiel mAI** : portail officiel intégré dans l’application avec présentation des modèles d’IA, actualités, benchmarks et connexion transparente par authentification unique.
* **Intégrations externes OAuth** : connexion sécurisée de comptes tiers (Google et GitHub) avec gestion chiffrée des jetons d’accès pour étendre les outils et actions disponibles pour l’Agent.
* **Formulaires et récompenses** : onglet dédié dans les paramètres pour répondre à des sondages ou signalements de bugs avec attribution de récompenses.
* **mAI Coder et applications natives** : intégration de l’IDE mAI Coder et du client de bureau, avec détection et synchronisation fluide des mises à jour sans interruption du travail actif.
* **mAI Search** : intégration d'un moteur de recherche mAI pour résumer, avoir des images, vidéos et plus encore, avec l'aide d'mAI !

### Améliorations

* Centralisation de la validation et dérivation d’identité utilisateur sur toutes les routes API.
* Renforcement de la sécurité : rapport des violations CSP, protection anti-clickjacking et limitation de débit sur les routes API coûteuses.
* Ajout de squelettes de chargement sur toutes les pages de l’espace de travail pour fluidifier la navigation sans écran blanc.
* Ordonnancement automatique unifié par tick régulier pour les tâches de l’Agent, du planning, de Wakies et de Vibe.
* Accessibilité ARIA, navigation au clavier et ergonomie mobile perfectionnées sur l’ensemble de l’interface.
* Plafonds d’envoi de fichiers harmonisés et contrôle renforcé de la taille réelle des médias côté serveur.
* Interface entièrement francisée et nettoyage des composants ou dépendances inutilisés.

### Corrections

* Rétablissement de l’accès aux sections Planification et Préférences pour les comptes identifiés par leur courriel.
* Les tâches planifiées bloquées par un quota atteint sont désormais reportées automatiquement au lieu d’être interrompues.
* Meilleure distinction entre incident temporaire d’infrastructure et erreur d’authentification lors des pannes réseau ou de base de données.
* Correction du double comptage des jetons sur les réponses des modèles qui raisonnent.
* Correction de l’erreur SQL sur le filtre de dates empêchant le chargement des formulaires dans les paramètres.
* Correction du dimensionnement et de l’alignement des cases à cocher dans les modales et formulaires.
* Traitement des requêtes asynchrones fiabilisé pour empêcher une réponse tardive d’écraser les résultats récents en recherche, profil ou mémoire.

## 0.9.0

### Nouveautés

* **Statistiques détaillées** : historique de consommation de tokens texte et audio, générations d’images, conversations et classement des modèles. Filtres par période, contenu, mode, modèle et projet.
* **Activité du compte** : calendrier sur douze mois, séries de jours consécutifs, pic hebdomadaire, durée des tâches Agent et classement des outils utilisés.
* **Analyse avec l’IA et partage** : préparation d’une demande d’analyse dans le chat et export visuel des statistiques.
* **Recherche globale** : recherche dans les conversations, projets, Bots, Skills et applications depuis une page dédiée.
* **Langues** : réglages de dictée vocale et traduction des messages vers la langue choisie.
* **Bots personnalisables** : éditeur d’instructions, réglage de température, choix d’icône et de couleur.
* **Skills et MCP personnels** : accès direct à la création et à la gestion de ses Skills et de ses configurations de serveurs MCP depuis Applications.
* **Notes de version** : nouvelle page accessible depuis l’assistance, avec l’historique des évolutions.

### Améliorations

* Interface et composants de surface harmonisés, navigation du chat et de l’Agent améliorée, et nouveau symbole vectoriel de robot lisible dans les thèmes clair et sombre.
* Sélection du niveau de réflexion de l’Agent et paramétrage des outils des tâches planifiées clarifiés.
* Brouillon partagé lors de la bascule entre Chat et Agent ; commandes de conversation et export d’historique améliorés.
* Quotas de Bots adaptés aux forfaits : 15 pour Plus, 25 pour Pro, sans plafond pour Max.
* Configuration MCP renforcée : secrets chiffrés, contrôles d’autorisations et validation des transports.
* Appels aux services de plugins mieux bornés et récupération de session améliorée.

### Corrections

* Correction du regroupement SQL du classement des modèles : des paramètres distincts dans le SELECT et le GROUP BY pouvaient empêcher le chargement des statistiques.
* Le bouton « Réessayer » relance directement la requête de statistiques.
* Les indicateurs à zéro ne sont plus affichés comme des résultats lorsque le premier chargement échoue.
* L’outil « Analyser mes statistiques » reste désactivé au chargement. Son activation depuis « Analyser avec l’IA » accompagne uniquement la demande préparée par l’utilisateur.
* Le bouton d’analyse ouvre le mode Chat et reste indisponible tant que les données ne sont pas chargées correctement.
* Les outils sélectionnés ne sont plus affichés en double au-dessus et dans le champ de saisie.
* Le bouton « Avancé » des Skills est remplacé par des accès explicites à la gestion et à la création.
* Les fiches de modèles MCP s’ouvrent dans l’onglet courant avec la navigation de l’application.
* Les notes de version restent accessibles sans connexion et sont incluses dans l’artefact de déploiement.

