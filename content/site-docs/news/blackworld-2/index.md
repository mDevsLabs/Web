# BlackWorld 2.0 : Blackline ouvre sa métropole de Blackowl

![BlackWorld 2.0 — La métropole de Blackowl](</site/blackworld/cover.png>)

> **mAI** annonce **BlackWorld 2.0**, la plus grande évolution de **Blackline** depuis sa création. Le FPS 3D solo de la suite mAI troque ses arènes fermées pour une **métropole ouverte de Blackowl**, étendue à **1 700 × 1 700 m jouables**, ses six quartiers et quatre biomes périphériques, son **métro souterrain à trois lignes**, ses **88 bâtiments visitables**, ses véhicules conduisibles — voitures, motos, bus, tram, camions, avions et barques — et ses **200 quêtes quotidiennes + 200 hebdomadaires**. Le tout reste **gratuit**, **sans token IA** et **sans compte obligatoire**.

---

## Sommaire

1. [Blackline, deux expériences dans un même moteur](#blackline-deux-experiences-dans-un-meme-moteur)
2. [Blackowl, une métropole étendue à 1 700 × 1 700 m](#blackowl-une-metropole-etendue-a-1-700--1-700-m)
3. [Dix secteurs, six quartiers et quatre biomes](#dix-secteurs-six-quartiers-et-quatre-biomes)
4. [Métro, tram et bus pour traverser la ville](#metro-tram-et-bus-pour-traverser-la-ville)
5. [88 bâtiments visitables et des citoyens qui vivent leur vie](#88-batiments-visitables-et-des-citoyens-qui-vivent-leur-vie)
6. [Véhicules, du garage personnel au trafic aérien](#vehicules-du-garage-personnel-au-trafic-aerien)
7. [Fusillades par provocation, difficulté et LOD](#fusillades-par-provocation-difficulte-et-lod)
8. [Quêtes, succès, monnaie BW et Pass mensuel](#quetes-succes-monnaie-bw-et-pass-mensuel)
9. [BlackLine Classique, quatre modes en arènes](#blackline-classique-quatre-modes-en-arenes)
10. [Comment y jouer, accès, plateformes et classification](#comment-y-jouer-acces-plateformes-et-classification)
11. [Sources officielles](#sources-officielles)

---

## Blackline, deux expériences dans un même moteur

Blackline n'est pas un jeu de tir de plus. C'est un FPS 3D **solo**, écrit en TypeScript et rendu avec **Three.js** (WebGL2), dont la particularité est d'être **entièrement procédural** : les géométries, les textures et les sons sont **générés à la volée**, sans aucune texture externe. Le résultat est un jeu **léger**, qui se lance dans le navigateur et ne consomme **aucun token d'IA**.

Avec BlackWorld 2.0, le jeu propose **deux expériences distinctes** sous un même capot :

| Expérience | Terrain | Logique |
|:---|:---|:---|
| **BlackWorld 2.0** | Métropole ouverte de Blackowl et ses biomes | Exploration, factions, citoyens, transports, missions, véhicules |
| **BlackLine Classique** | Arènes tactiques fermées | Quatre modes compétitifs contre des escouades IA |

Le menu d'accueil laisse choisir l'un ou l'autre, et un **guide intégré** prend le joueur par la main pour chaque expérience.

---

## Blackowl, une métropole étendue à 1 700 × 1 700 m

Le cœur de BlackWorld 2.0, c'est **Blackowl**. La métropole centrale conserve son kilomètre carré d'origine — **1 000 × 1 000 m**, une grille orthogonale de 8 × 8 îlots — mais elle ne s'arrête plus à ses murs : les quatre façades cardinales sont désormais **jouables**. La zone de jeu atteint **1 700 × 1 700 m** (de −850 à +850 m sur chaque axe), streamée en **324 chunks de 100 m** (grille de 18 × 18).

La ville n'est pas un décor : elle est **streamée** autour du joueur, qui ne charge que ce qu'il voit, avec un niveau de détail (LOD) qui adapte PNJ, bâtiments, arbres et enseignes à la distance. Blackowl se parcourt **à pied, en voiture, en moto, en bus, en tram ou en métro**, et se lit sur une **carte complète** (touche `M`) doublée d'un **téléphone OWL-OS** (touche `T`) qui regroupe banque, GPS, missions, quêtes, maison et Pass. Chaque secteur se **débloque** à la découverte, ce qui ouvre le **voyage rapide**.

---

## Dix secteurs, six quartiers et quatre biomes

Chaque quartier de Blackowl a son **ambiance**, sa **palette**, ses **particules** (pollen, neige, braises, embruns, néon) et sa **faction**. Le danger monte du centre vers la périphérie.

| Quartier | Ambiance | Danger | Faction |
|:---|:---|:---:|:---|
| **Owl** | Centre métropolitain | ★☆☆ | Sentinelles d'Owl |
| **Sylva** | Végétal, canopée | ★☆☆ | Rôdeurs de la Canopée |
| **Port-Aigue** | Portuaire, embruns | ★☆☆ | Corsaires d'Aigue |
| **Givremur** | Glacé, neige | ★★☆ | Syndicat Cryo |
| **Apex-Chantier** | Construction cyber | ★★☆ | Mercenaires d'Apex |
| **Braise** | En feu, braises | ★★★ | Écumeurs de Braise |

Au-delà des six quartiers, l'extension périphérique ajoute **quatre biomes** complets, chacun avec son relief, sa faune et ses activités :

| Biome | Situation | Ce qu'on y fait |
|:---|:---|:---|
| **Forêt d'Émeraude** | Est | Sentiers sous la canopée, faune, cueillette et observation |
| **Massif des Cimes** | Ouest | Relief, belvédères et descentes en luge |
| **Grand Lac Boréal** | Nord | Barques et kayaks pilotables, pontons et pêche |
| **Bio-Zoo de Blackowl** | Sud | Animaux, pavillons et visites guidées |

La réputation se gagne **secteur par secteur**, les dialogues à choix `[1]` / `[2]` l'influencent, et les **cinq ennemis nommés** — Saboteur, Sniper des Ombres, Exécuteur Lourd, Pirate Cyber et Pyromane de Braise — donnent un visage à la menace.

---

## Métro, tram et bus pour traverser la ville

Blackowl s'est dotée d'un **réseau de transport complet**, et chaque véhicule peut être pris en main par le joueur.

Le **métro** est **entièrement souterrain**, à trois lignes :

| Ligne | Tracé | Profondeur |
|:---|:---|:---|
| **M1** (magenta) | Est–Ouest — Massif des Cimes ↔ Porte de Braise ↔ Grande Gare Centrale Owl ↔ Apex ↔ Forêt d'Émeraude | −9,5 m |
| **M2** (or) | Nord–Sud — Grand Lac Boréal ↔ Stade Nord ↔ Grande Gare Centrale Owl ↔ Parc Sud · La Villa ↔ Bio-Zoo | −14,5 m |
| **M3** (émeraude) | Grande rocade circulaire, avec ateliers souterrains à Braise et raccordements vers M1 et M2 | −9,5 m |

Les gares souterraines disposent de **mezzanines intermédiaires**, d'escaliers doux et d'**escalators animés**, de quais de 36 m protégés par des **portes palières vitrées** et de couloirs de correspondance entre lignes. **Neuf rames IA** circulent en service commercial et **six rames** attendent aux trois dépôts : on peut les **piloter en cabine** ou les prendre **en passager**. Trois dépôts (Cimes, Lac Boréal, Ateliers Braise) permettent d'insérer une rame sur la ligne.

En surface, le **tramway** relie les quartiers (ligne T1 Sylva ↔ Port-Aigue, T2 express Givremur ↔ Riviera, T3 rocade des quatre biomes) et les **bus urbains** complètent la desserte (B1 axe nord-sud et corniche, B2 ceinture et villa du joueur, B3 grand tour des biomes), avec **gares routières** et stations intermédiaires à abribus. Comme pour le métro, on monte avec `E`, on conduit au pupitre ou on voyage en passager.

---

## 88 bâtiments visitables et des citoyens qui vivent leur vie

Blackowl compte **88 bâtiments majeurs visitables** répartis sur **36 archétypes**, auxquels s'ajoutent environ **170 immeubles d'îlot** qui remplissent les parcelles. Boutiques BW, armurerie, clinique, pharmacie, restaurant, cinéma, club d'arcade, musée-bibliothèque, hôtel, banque, commissariat, caserne de pompiers, **station de métro**, **gare routière**, **entrepôt logistique**, serre, laboratoire cryo, fonderie-forge, gratte-ciel, **pavillon du zoo**, **chalet de montagne**, **belvédère d'observation**, quai Est de Port-Aigue et **maison du joueur** : chaque archétype propose ses propres interactions.

La ville est **habitée** : un pool de **citoyens** aux **identités uniques** (prénom, nom, métier cohérent, tenue dédiée, **15 PNJ vedettes**) suit des **routines quotidiennes** — marche sur les trottoirs, visites de boutiques et de cafés, lèche-vitrine, repos dans les parcs, sport sur les terrains de loisirs, patrouilles de sécurité et **discussions en groupes de deux à trois**. Les **Sentinelles alliées** peuvent être recrutées, et les PNJ **réagissent** aux coups de feu, aux véhicules lancés et aux témoins paniqués : ils se réfugient à l'intérieur du bâtiment le plus proche et les combattants cherchent un **couvert tactique**.

---

## Véhicules, du garage personnel au trafic aérien

BlackWorld 2.0 ajoute une **physique de véhicule pure** (sans Three.js) : voitures et motos, adhérence bornée, frein à main et dérapage, inclinaison en moto, suspension, collisions OBB et **dégâts selon la vitesse**. On monte et on descend avec `E`, on **vole un véhicule du trafic** (le conducteur est éjecté et fuit), et **Sprint** devient un boost tandis que **Saut** tire le frein à main.

Le joueur dispose d'un **garage personnel de deux places** et d'un catalogue de **13 véhicules** — berlines, coupés, SUV, pick-up, motos et scooter — avec palette de couleurs et caractéristiques propres (vitesse de pointe, accélération, adhérence). La ville est parcourue par un **trafic de 26 véhicules** multi-pièces : berlines, SUV, patrouilles, motos avec pilote, bus, camions porteurs et citernes, ambulances et utilitaires, tous dotés de colliders et d'un freinage d'urgence.

La **santé du véhicule** évolue par paliers : intact, puis **fumée** sous 45 %, **feu** sous 18 %, et **explosion** après six secondes — un coup fatal laisse toujours deux secondes pour sauter. Un véhicule détruit **réapparaît** au bout de 120 s, et le jeu ne gère jamais plus de **six véhicules** à la fois.

L'extension ne s'arrête pas au sol : le **trafic aérien** met en scène un avion de ligne biréacteur, un jet tactique et un hélicoptère de patrouille, tous **destructibles** (avec riposte des hélicoptères), et le Grand Lac Boréal accueille des **barques et des kayaks** pilotables.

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
- **Boutique BW** d'une cinquantaine d'articles : armes, effets de tir et d'élimination, skins, tenues, véhicules et boosts (endurance, kevlar, XP +30 %, BW +25 %).
- **BlackWorld Pass mensuel** : 50 paliers à 150 BW, une récompense et un boost par palier, remis à zéro chaque mois.
- **Arsenal** : chaque arme dispose de **200 niveaux de maîtrise**, d'accessoires déblocables et de rangs de **puissance**.

La **progression reste locale** (dans le `localStorage` de l'appareil, avec export/import JSON) : seuls les **réglages** sont partagés par compte. Blackline a **volontairement retiré** la synchronisation en ligne — les sauvegardes d'un jeu solo local ne relèvent pas d'une économie serveur anti-triche.

---

## BlackLine Classique, quatre modes en arènes

BlackLine Classique reste disponible et n'a rien perdu de son intensité. Quatre modes s'affrontent dans **quatre arènes** (Port de Néréïs, Bastion Kestrel, Réserve Sylve, Fonderie Vulcain), avec **13 armes** et une **IA d'escouade** à 13 états tactiques.

| Mode | Objectif |
|:---|:---|
| **Match à mort** | Première équipe à 40 éliminations |
| **Domination** | Capturer et tenir A, B et C jusqu'à 200 points |
| **Point stratégique** | Sécuriser la zone tournante toutes les 40 s jusqu'à 150 points |
| **Survie** | Une vie face à des vagues successives |

Le guide intégré détaille les déplacements, le tir, la prise de hauteur par échelles, les objectifs et la coordination d'escouade (ordres `F1` / `F2` / `F3`).

---

## Comment y jouer, accès, plateformes et classification

Blackline est **intégré à la suite mAI** et s'ouvre directement depuis l'application, dans le groupe de routes du chat.

- **Gratuit et ouvert à tous les forfaits** : aucun token IA n'est consommé, aucun quota de forfait ne s'applique, **pas de paywall**.
- **Toutes plateformes** : le jeu se joue au clavier et à la souris sur ordinateur, et au **joystick tactile** sur mobile — en **paysage** obligatoire, le portrait mettant la partie en pause.
- **Transports pilotables** : métro, tram et bus se conduisent au pupitre (portes, aiguillages, frein d'urgence) ou se prennent en passager ; les véhicules personnels, le trafic, les avions et les barques complètent les déplacements.
- **Classification PEGI 16** : une **confirmation d'âge** est demandée à chaque lancement par défaut. L'option « Ne plus demander sur cet appareil » (décochée) mémorise l'accord **localement, par appareil** — jamais en base, jamais sur le compte — et reste révocable depuis Paramètres → Applications → Blackline.
- **Réglages partagés** : qualité, résolution, sensibilité, volume, FOV et réticule sont enregistrés par compte ; les touches PC et les réglages tactiles restent propres à l'appareil.

> **Une métropole étendue, dix secteurs, un métro souterrain, zéro token dépensé.**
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
