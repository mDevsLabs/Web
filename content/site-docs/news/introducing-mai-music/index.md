# Introducing mAI Music

![mAI Music — L'application musicale de la suite mAI](/music.png)

> **mAI** présente **mAI Music** : une application musicale complète, intégrée directement au cœur de la suite mAI, accessible dès aujourd'hui sur `/music`. Conçue pour accompagner vos sessions de travail, de création ou de détente sans jamais quitter votre espace mAI, elle embarque dès son lancement **18 créations originales** (plus d'une heure d'écoute — `60:46`), un lecteur global persistant, des mix automatiques, la recherche interne et un assistant IA dédié.

---

## Sommaire

1. [Une expérience musicale intégrée à la suite mAI](#une-experience-musicale-integree-a-la-suite-mai)
2. [Dix-huit créations originales disponibles dès maintenant](#dix-huit-creations-originales-disponibles-des-maintenant)
3. [Pochettes extraites des fichiers MP3 et durées réelles](#pochettes-extraites-des-fichiers-mp3-et-durees-reelles)
4. [Lecteur audio global persistant](#lecteur-audio-global-persistant)
5. [Recherche interne et assistant IA intégré](#recherche-interne-et-assistant-ia-integre)
6. [Mix automatiques, playlists et partage public](#mix-automatiques-playlists-et-partage-public)
7. [Priorité au catalogue embarqué et suite du programme](#priorite-au-catalogue-embarque-et-suite-du-programme)

---

## Une expérience musicale intégrée à la suite mAI

Travailler avec un assistant IA, lire une synthèse, écrire du code ou explorer Vibe se fait souvent en musique. Jusqu'ici, il fallait jongler avec un onglet externe pour lancer une ambiance sonore. **mAI Music** supprime cette friction en réunissant l'écoute musicale et vos outils mAI dans un même environnement cohérent, achromatique, pensé en thème clair comme en thème sombre.

L'interface est volontairement épurée : les pistes sont présentées par **titre, genre, ambiance, description et durée réelle**, sans mention d'artiste superflue, afin de mettre pleinement en valeur chaque création mAI.

---

## Dix-huit créations originales disponibles dès maintenant

Dès l'ouverture de `/music`, un catalogue embarqué de **18 morceaux originaux** est immédiatement prêt à l'écoute :

| Titre | Genre | Ambiance | Durée | Description |
|:---|:---|:---|:---|:---|
| **Bankroll** | Hip-Hop | Énergie | 2:56 | Titre hip-hop affirmé et énergique célébrant l'ambition et l'indépendance. |
| **Celestial Drift** | Ambient | Détente | 3:16 | Escapade sonore aérienne et cosmique pensée pour ralentir le rythme. |
| **Cybernetic Decay** | Électro | Nocturne | 3:32 | Pièce électronique futuriste aux teintes sombres et hypnotiques. |
| **Deep Ocean Calm** | Ambient | Détente | 3:14 | Immersion sonore paisible évoquant le calme des abysses et des vagues. |
| **Direction Dubaï** | Rap FR | Énergie | 3:09 | Morceau de rap français déterminé sur la persévérance et la réussite. |
| **Dreamy** | Lo-Fi | Chill & Lo-Fi | 3:44 | Parenthèse douce aux harmonies flottantes pour la concentration calme. |
| **Midnight Study** | Lo-Fi | Focus & Code | 3:10 | Boucle feutrée pensée pour les sessions tardives d'étude ou de code. |
| **Neon Drive** | Synthwave | Nocturne | 3:39 | Virée nocturne en synthwave portée par des nappes rétro-futuristes. |
| **Neon Horizons** | Synthwave | Focus & Code | 3:35 | Voyage synthwave rétro-futuriste taillé pour les longues sessions de travail. |
| **One in Space** | Ambient | Nocturne | 3:20 | Ballade cosmique et nostalgique sur l'enfance et les souvenirs persistants. |
| **Problem Child** | Hip-Hop | Énergie | 3:29 | Hymne hip-hop rebelle et sans filtre sur la résilience et la liberté. |
| **Sovereign Ascent** | Cinématique | Cinématique | 3:45 | Montée cinématique ample et solennelle au souffle épique. |
| **Starlight Odyssey** | Cinématique | Cinématique | 3:06 | Odyssée lumineuse à travers les étoiles mêlant grandeur et mélodies. |
| **Summer Gold** | Pop | Énergie | 3:28 | Titre solaire et euphorique célébrant l'été et les couchers de soleil. |
| **Take Me There** | Pop | Détente | 3:24 | Morceau lumineux et dépaysant inspiré des plages de sable blanc et du soleil. |
| **Twilight Dreams** | Électro | Nocturne | 3:01 | Ambiance crépusculaire et onirique suspendue entre la nuit et l'aube. |
| **Voice Away** | Pop | Cinématique | 3:22 | Titre introspectif et chargé d'émotion sur l'espoir et le nouveau départ. |
| **We Are Free** | Pop | Cinématique | 3:36 | Hymne lumineux de liberté et d'aventure vers l'horizon. |

Chaque fiche dispose également de ses mots-clés thématiques pour affiner les recherches et alimenter automatiquement les recommandations.

---

## Pochettes extraites des fichiers MP3 et durées réelles

Plutôt que de dupliquer manuellement les visuels ou de saisir chaque durée à la main, **mAI Music** lit directement les métadonnées binaires des fichiers MP3 :

- **Pochettes embarquées (`APIC`)** : lorsqu'un fichier MP3 contient une image de couverture, celle-ci est extraite automatiquement côté serveur et diffusée via la même origine avec mise en cache.
- **Repli propre** : si une piste ne possède pas encore de pochette intégrée (comme *Celestial Drift*, *Cybernetic Decay*, *Dreamy* et *Neon Horizons*), une icône musicale harmonisée prend automatiquement le relais.
- **Pochettes animées (GIF)** : le lecteur prend également en charge des pochettes GIF animées, désactivées automatiquement lorsque le mode économie ou la préférence de mouvement réduit est active.
- **Durées exactes** : les temps d'affichage (`2:56`, `3:09`, `3:44`, etc.) sont calculés directement à partir des trames audio MPEG Layer III.

---

## Lecteur audio global persistant

La lecture ne s'interrompt jamais lorsque vous naviguez d'une application à l'autre dans mAI :

- **Sur `/music`** : barre de lecture complète dockée en bas de l'écran, avec vue détaillée « En cours de lecture », gestion de la file d'attente, modes aléatoire et boucle (`off`, file, piste).
- **Ailleurs dans mAI** (Chat, Vibe, Quizzly, Site…) : mini-lecteur flottant compact, repliable en pilule discrète pour préserver tout l'espace de travail.
- **Contrôles avancés** : vitesse de lecture (`0.75×` à `1.5×`), minuterie de veille (`15` à `60 min` ou fin de piste), raccourcis clavier (`Espace`, `←/→`, `M`, `S`, `R`) et intégration aux touches multimédias du système via **MediaSession**.
- **Navigation fluide** : le streaming audio prend en charge les requêtes par plage d'octets (`Range` / `206 Partial Content`) pour déplacer instantanément le curseur de lecture.

---

## Recherche interne et assistant IA intégré

Les pistes d'**mAI Music** sont désormais indexées dans la **recherche interne globale** de mAI (`Cmd/Ctrl + K` et `/search`) :

- Tapez simplement un titre, un genre, une ambiance ou un mot tiré d'une description, ou utilisez l'opérateur **`in:music`** pour filtrer directement les morceaux et playlists (exemple : `in:music synthwave`, `in:music evasion`).
- Dans l'application, la page `/music/search` permet de croiser texte libre, ambiance, genre et tri (nouveautés, popularité, ordre alphabétique ou BPM).
- Le panneau **mAI intégré à Music** (ainsi que l'outil `maiMusic` dans le Chat) peut rechercher des pistes, recommander un mix, composer, réorganiser ou dupliquer une playlist, gérer vos favoris et piloter directement le lecteur.

---

## Mix automatiques, playlists et partage public

mAI Music réunit les essentiels d'une vraie plateforme d'écoute :

- **Mix automatiques** : *En boucle* (vos favoris et titres les plus réécoutés), *Mix Découverte*, mix par ambiance et *Radio similaire* construite à partir de la proximité musicale d'un titre.
- **Bibliothèque & Favoris** : aimez vos pistes favorites, retrouvez votre historique d'écoute et organisez vos playlists personnelles librement.
- **Partage public** : rendez une playlist partageable via un lien dédié (`/music/share/<jeton>`) permettant l'écoute et l'importation en un clic.

---

## Priorité au catalogue embarqué et suite du programme

Afin de garantir une disponibilité immédiate et une grande réactivité, le catalogue local embarqué est **prioritaire** sur les entrées complémentaires : les pistes locales prennent automatiquement le dessus sur un identifiant identique tout en préservant les compteurs d'écoutes, les favoris et l'appartenance aux playlists existantes.

Les prochaines étapes enrichiront progressivement le catalogue avec de nouvelles créations mAI, davantage de pochettes dédiées pour les morceaux instrumentaux et de nouveaux mix thématiques.

---

**Dix-huit créations originales.**
**Pochettes et durées extraites directement des MP3.**
**Intégré au lecteur global, à la recherche interne et à l'assistant mAI.**

**mAI Music est disponible dès maintenant sur `/music`.**
