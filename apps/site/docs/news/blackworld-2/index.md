# BlackWorld 2.0 : Blackline ouvre sa métropole de Blackowl

![BlackWorld 2.0 — La métropole de Blackowl](</site/blackworld/cover.png>)

> **mAI** annonce **BlackWorld 2.0**, la plus grande évolution de **Blackline** depuis sa création. Le FPS 3D solo de la suite mAI troque ses arènes fermées pour une **métropole ouverte de 1 000 × 1 000 m**, **Blackowl**, ses six quartiers aux factions rivales, ses 88 bâtiments visitables, ses véhicules conduisibles et ses 200 quêtes rotatives. Le tout reste **gratuit**, **sans token IA** et **sans compte obligatoire**.

---

## Sommaire

1. [Blackline, deux expériences dans un même moteur](#blackline-deux-experiences-dans-un-meme-moteur)
2. [Blackowl, une métropole ouverte de 1 000 × 1 000 m](#blackowl-une-metropole-ouverte-de-1-000--1-000-m)
3. [Six quartiers, six factions, six dangers](#six-quartiers-six-factions-six-dangers)
4. [88 bâtiments visitables et des citoyens qui vivent leur vie](#88-batiments-visitables-et-des-citoyens-qui-vivent-leur-vie)
5. [Véhicules conduisibles, maison du joueur et garage](#vehicules-conduisibles-maison-du-joueur-et-garage)
6. [Fusillades par provocation, difficulté et LOD](#fusillades-par-provocation-difficulte-et-lod)
7. [Quêtes, succès, monnaie BW et Pass mensuel](#quetes-succes-monnaie-bw-et-pass-mensuel)
8. [BlackLine Classique : quatre modes en arènes](#blackline-classique-quatre-modes-en-arenes)
9. [Comment y jouer : accès, plateformes et classification](#comment-y-jouer-acces-plateformes-et-classification)
10. [Sources officielles](#sources-officielles)

---

## Blackline, deux expériences dans un même moteur

Blackline n'est pas un jeu de tir de plus. C'est un FPS 3D **solo**, écrit en TypeScript et rendu avec **Three.js** (WebGL2), dont la particularité est d'être **entièrement procédural** : les géométries, les textures et les sons sont **générés à la volée**, sans aucune texture externe. Le résultat est un jeu **léger**, qui se lance dans le navigateur et ne consomme **aucun token d'IA**.

Avec BlackWorld 2.0, le jeu propose **deux expériences distinctes** sous un même capot :

| Expérience | Terrain | Logique |
|:---|:---|:---|
| **BlackWorld 2.0** | Métropole ouverte de Blackowl | Exploration, factions, citoyens, missions, véhicules |
| **BlackLine Classique** | Arènes tactiques fermées | Quatre modes compétitifs contre des escouades IA |

Le menu d'accueil laisse choisir l'un ou l'autre, et un **guide intégré** prend le joueur par la main pour chaque expérience.

---

## Blackowl, une métropole ouverte de 1 000 × 1 000 m

Le cœur de BlackWorld 2.0, c'est **Blackowl** : une ville de **1 000 mètres de côté**, soit un kilomètre carré jouable, découpée en **six quartiers** et **88 bâtiments visitables**. La ville n'est pas un décor : elle est **streamée** autour du joueur, qui ne charge que ce qu'il voit, avec un niveau de détail (LOD) qui adapte PNJ, bâtiments, arbres et enseignes à la distance.

Blackowl se parcourt à pied, en voiture, à moto, et se lit sur une **carte complète** (touche `M`) doublée d'un **téléphone OWL-OS** (touche `T`) qui regroupe banque, GPS, missions, quêtes, maison et Pass. Chaque secteur se **débloque** à la découverte, ce qui ouvre le **voyage rapide**.

---

## Six quartiers, six factions, six dangers

Chaque quartier de Blackowl a son **ambiance**, sa **palette**, ses **particules** (pollen, neige, braises, embruns, néon) et sa **faction**. Le danger monte du centre vers la périphérie.

| Quartier | Ambiance | Danger | Faction |
|:---|:---|:---:|:---|
| **Owl** | Centre métropolitain | ★☆☆ | Sentinelles d'Owl |
| **Sylva** | Végétal, canopée | ★☆☆ | Rôdeurs de la Canopée |
| **Port-Aigue** | Portuaire, embruns | ★☆☆ | Corsaires d'Aigue |
| **Givremur** | Glacé, neige | ★★☆ | Syndicat Cryo |
| **Apex-Chantier** | Construction cyber | ★★☆ | Mercenaires d'Apex |
| **Braise** | En feu, braises | ★★★ | Écumeurs de Braise |

La réputation se gagne quartier par quartier, les dialogues à choix `[1]` / `[2]` l'influencent, et les **cinq ennemis nommés** — Saboteur, Sniper des Ombres, Exécuteur Lourd, Pirate Cyber et Pyromane de Braise — donnent un visage à la menace.

---

## 88 bâtiments visitables et des citoyens qui vivent leur vie

Blackowl compte **88 bâtiments visitables** répartis en **27 archétypes** : boutiques BW, armurerie, clinique, pharmacie, restaurant, cinéma, club d'arcade, musée-bibliothèque, hôtel, banque, commissariat, caserne de pompiers, station de métro, serre, laboratoire cryo, fonderie-forge, gratte-ciel et **maison du joueur**. Chaque archétype propose ses propres interactions.

La ville est **habitée** : un pool de **citoyens** aux **identités uniques** (prénoms, métiers cohérents, 15 PNJ vedettes) suit des **routines quotidiennes** — marche sur les trottoirs, visites de boutiques et de cafés, lèche-vitrine, repos, discussions de groupe. Les **Sentinelles alliées** peuvent être recrutées, et les PNJ **réagissent** aux coups de feu, aux véhicules lancés et aux témoins paniqués.

---

## Véhicules conduisibles, maison du joueur et garage

BlackWorld 2.0 ajoute une **physique de véhicule pure** (sans Three.js) : voitures et motos, adhérence bornée, frein à main et dérapage, inclinaison en moto, suspension, collisions OBB et **dégâts selon la vitesse**. On monte et on descend avec `E`, on **vole une voiture du trafic** (le conducteur est éjecté et fuit), et **Sprint** devient un boost tandis que **Saut** tire le frein à main.

La **santé du véhicule** évolue par paliers : intact, puis **fumée** sous 45 %, **feu** sous 18 %, et **explosion** après six secondes — un coup fatal laisse toujours deux secondes pour sauter. Un véhicule détruit **réapparaît** au bout de 120 s, et le jeu ne gère jamais plus de **six véhicules** à la fois.

Le joueur dispose aussi d'une **maison** avec pièces, lumières, **garage de deux places**, boîte aux lettres et domotique (TV, PC, alarme), ainsi que d'une **physique d'objets** pour attraper et lancer.

---

## Fusillades par provocation, difficulté et LOD

BlackWorld 2.0 ne déclenche **jamais** une fusillade sans raison. La **vue seule** d'un citoyen ne le rend pas hostile : il faut une **provocation** — viser 1,5 s à moins de 22 m, tirer à moins de 25 m avec ligne de vue, infliger des dégâts, tuer un membre de faction ou accepter une prime. Le directeur de fusillades impose un silence de 60 s, un cooldown de 2 à 4 min, et ne recrute ses renforts **qu'une fois** (plafond de 3 ennemis et 2 défenseurs).

La **difficulté** (`easy` / `normal` / `hard`) se change à tout moment, à l'accueil comme en pause, sans recharger la partie : elle ajuste le nombre d'ennemis, leur précision, la durée des missions, les récompenses, les prix de la boutique (de ×0,85 à ×1,2) et les PV des véhicules. L'exploration, elle, n'est **jamais** majorée.

La **performance** se règle par le LOD **avant** la résolution. La cible de rendu suit la **fréquence réelle de l'écran** (60 / 90 / 120 / 144, plafonnée à 140), la résolution native est prioritaire, et le LOD descend par hystérésis de 12 % : PNJ complets sous 20 m, simplifiés de 20 à 60 m, en silhouette de 60 à 170 m, puis disparition.

---

## Quêtes, succès, monnaie BW et Pass mensuel

La progression de BlackWorld 2.0 repose sur une **monnaie propre, la BW** (BlackWorld), avec un solde de départ de 600 BW et 2 XP par BW gagné.

- **200 quêtes quotidiennes + 200 hebdomadaires**, tirées de façon **déterministe** par période (jour `AAAA-MM-JJ`, semaine ISO Europe/Paris) : cinq quêtes par jour, cinq par semaine, sur des mesures variées (éliminations, tirs en tête, quartiers visités, bâtiments, dialogues, opérations classiques…).
- **30 succès permanents** en quatre catégories : exploration, combat, citoyens, collection.
- **Boutique BW** d'environ 55 articles : armes, effets de tir et d'élimination, skins, tenues, véhicules et boosts (endurance, kevlar, XP +30 %, BW +25 %).
- **BlackWorld Pass mensuel** : 50 paliers à 150 BW, une récompense et un boost par palier, remis à zéro chaque mois.
- **Arsenal** : chaque arme dispose de **200 niveaux de maîtrise**, d'accessoires déblocables et de rangs de **puissance**.

La **progression reste locale** (dans le `localStorage` de l'appareil, avec export/import JSON) : seuls les **réglages** sont partagés par compte. Blackline a **volontairement retiré** la synchronisation en ligne — les sauvegardes d'un jeu solo local ne relèvent pas d'une économie serveur anti-triche.

---

## BlackLine Classique : quatre modes en arènes

BlackLine Classique reste disponible et n'a rien perdu de son intensité. Quatre modes s'affrontent dans **quatre arènes** (Port de Néréïs, Bastion Kestrel, Réserve Sylve, Fonderie Vulcain), avec **13 armes** et une **IA d'escouade** à 13 états tactiques.

| Mode | Objectif |
|:---|:---|
| **Match à mort** | Première équipe à 40 éliminations |
| **Domination** | Capturer et tenir A, B et C jusqu'à 200 points |
| **Point stratégique** | Sécuriser la zone tournante toutes les 40 s jusqu'à 150 points |
| **Survie** | Une vie face à des vagues successives |

Le guide intégré détaille les déplacements, le tir, la prise de hauteur par échelles, les objectifs et la coordination d'escouade (ordres `F1` / `F2` / `F3`).

---

## Comment y jouer : accès, plateformes et classification

Blackline est **intégré à la suite mAI** et s'ouvre directement depuis l'application, dans le groupe de routes du chat.

- **Gratuit et ouvert à tous les forfaits** : aucun token IA n'est consommé, aucun quota de forfait ne s'applique, **pas de paywall**.
- **Toutes plateformes** : le jeu se joue au clavier et à la souris sur ordinateur, et au **joystick tactile** sur mobile — en **paysage** obligatoire, le portrait mettant la partie en pause.
- **Classification PEGI 16** : une **confirmation d'âge** est demandée à chaque lancement par défaut. L'option « Ne plus demander sur cet appareil » (décochée) mémorise l'accord **localement, par appareil** — jamais en base, jamais sur le compte — et reste révocable depuis Paramètres → Applications → Blackline.
- **Réglages partagés** : qualité, résolution, sensibilité, volume, FOV et réticule sont enregistrés par compte ; les touches PC et les réglages tactiles restent propres à l'appareil.

> **Deux expériences, une ville à explorer, zéro token dépensé.**
> **BlackWorld 2.0 est ouvert dans Blackline !**

[Jouer à Blackline](https://m-ai.fr/blackline)

---

## Sources officielles

1. **Documentation Blackline & BlackWorld 2.0** :
   - Guide d'intégration : `docs/6-blackline/INTEGRATION.md`
   - Règles d'or : `docs/6-blackline/AGENTS.md`
   - Source du jeu : [`apps/blackline/`](https://github.com/mDevsLabs/Web)
2. **Suite mAI & Dépôt officiel** :
   - Dépôt public mDevsLabs : [github.com/mDevsLabs/Web](https://github.com/mDevsLabs/Web)
   - Accès au jeu : [Blackline](https://m-ai.fr/blackline)