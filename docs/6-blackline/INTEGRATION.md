# Blackline & BlackWorld 2.0 intégrés : sources Vite, montage sous /blackline

Blackline (`apps/blackline/`) — étendu avec le mode monde ouvert **BlackWorld 2.0 (métropole Blackowl, 1 000 × 1 000 m, 6 quartiers, 8K / 140 FPS, 200+200 quêtes rotatives, monnaie BW)** — est un jeu 3D solo (Three.js, TypeScript, Vite). L'hôte mAI ne le compile pas : il le **monte**, dans une page qui charge le bundle du jeu comme un artefact statique.

## Vue d'ensemble

| Élément | Valeur |
|---|---|
| Source | `apps/blackline/` — 258 fichiers `.ts`/`.tsx`, 24 feuilles `.css` |
| Build | Vite 8 (Rolldown) → `public/blackline/` (artefact, copie atomique par staging, non versionné) |
| Bundle | 28 chunks JS ; entrée **au nom stable** `assets/blackline.js` (8,2 Ko / 3,6 Ko gzip) + `interface` (216,7 Ko / 71,0 Ko gzip) |
| Moteur & mondes | `three-core` 587,8 Ko (145,4 Ko gzip), `three-effects` 60,7 Ko, `weapon-models` 38,7 Ko, `world-models` 110,7 Ko, `world-terrain` 11,2 Ko, `game` 196,5 Ko — chargés **à la demande** (préfetch bas-priorité parallèle après validation PEGI 16) |
| BlackWorld paresseux | `blackworld-data` 383,7 Ko, `blackworld-transit` 275,6 Ko, `blackworld-world` 426,1 Ko, `bw-phone-app` 307,6 Ko (chargé en idle dans BlackWorld) |
| Feuilles de style | Critique `components/blackline/blackline.css` (113,8 Ko / 24,0 Ko gzip, ré-ancrée) + différées `@mdevs/ui` téléphone (`blackline-phone.css`, 51,3 Ko) et session BlackWorld (`blackline-blackworld.css`, 31,3 Ko) |
| Compression HTTP | Gzip / Brotli actifs en production (`compress: true` par défaut Next.js + CDN Vercel sur `/blackline/assets/*`) |
| Route | `/blackline` (groupe `(chat)` : la barre latérale mAI reste visible) |
| Réglages | table `BlacklineSettings` (migration 0064), par compte (`gtaoQuality: 'half'` par défaut en Ultra) |
| Accès | ouvert à **tous** les forfaits — aucun token IA consommé |
| Classification | **PEGI 16** — confirmation d'âge à chaque lancement par défaut, opt-out local possible |

## Le montage

### Un point d'entrée, deux mondes

`apps/blackline/src/entry.ts` expose `mountBlackline(options)`. C'est le seul
point de montage du jeu :

- `apps/blackline/src/mount.ts` l'appelle pour l'application autonome
  (Electron, Capacitor, `index.html` du dépôt) ;
- `components/blackline/blackline-host.tsx` l'appelle depuis la page hôte.

Extraire ce code dans un module unique évite d'avoir deux montages qui
divergent. Le moteur reste paresseux : `import('./game.ts')` est dynamique, et
`scripts/check-bundle.mjs` vérifie que le moteur n'est **pas** chargé avant
l'interface — c'est ce qui permet à l'hôte d'afficher son écran pendant que le
moteur arrive.

### Le contrat : un objet, pas un nom d'export

L'hôte mAI importe le jeu par un chemin **fixe** :

```
/blackline/assets/blackline.js
```

et appelle le contrat que le jeu publie sur `window` :

```ts
window.blackline.mount({ container, root, settings });
```

et, en quittant la page :

```ts
window.blackline.unmount();
```

**Pourquoi un objet et pas un export nommé** — c'est le point le plus subtil
de l'intégration. Rollup renomme les exports d'un chunk d'entrée
(`mountBlackline` devient `r`), et l'arbreur peut même les **élaguer** : le
point d'entrée n'a personne à qui parler tant que l'hôte ne l'appelle pas.
L'hôte chercherait alors `module.blackline.mount` dans le vide — **sans le
 moindre message**, puisque le chargement du module réussit.

Les **propriétés d'un objet** ne sont jamais renommées, et une affectation sur
`window` ne peut pas être élaguée : rien ne la rend inutile au regard de
l'arbreur. C'est donc un objet, publié sur `window`, qui constitue le
contrat.

### Le démontage : `unmount`

`unmount` est le pendant obligatoire de `mount`. Sans lui, l'hôte ne peut que
retirer la balise `<script>` : le moteur continue de tourner dans le vide, la
boucle `requestAnimationFrame` se relance elle-même, et le contexte WebGL
n'est jamais relâché. Le navigateur limite le nombre de contextes WebGL
vivants par page — un jeu relancé plusieurs fois finit par échouer.

`Game.dispose()` fait le travail, dans cet ordre : arrêt de la boucle, retrait
des écouteurs, libération des entrées tactiles, du son, du monde, des effets
et du post-traitement, puis `forceContextLoss()` sur le contexte.

`scripts/build-blackline.mjs` vérifie ensuite strictement les budgets en octets par
chunk nommé (`interface`, `weapon-models`, `world-models`, `world-terrain`,
`three-core`, `three-effects`, `blackworld-data`, `blackworld-transit`,
`blackworld-world`, `game`, `bw-phone-app` et `mount-*.css`), interdit tout marqueur
de données de ville dans `blackline.js` / `interface`, puis publie les artefacts
vers `public/blackline/` via un répertoire temporaire renommé atomiquement (police
`blackline-<hash>.woff` incluse, `mount-*.css` orpheline exclue).

Les caches procéduraux GPU (géométries/textures/matériaux) sont purgés dans
`Game.dispose()` avant `forceContextLoss()`, tandis que le graphe CPU pur de
la ville (`getBlackowlCity`) reste mémoïsé sur la session pour accélérer les
remontages.

`tests/unit/blackline-integration-contract.test.ts` vérifie que les deux
moitiés restent d'accord — c'est le seul endroit où elles peuvent l'être, les
deux fichiers ne se compilant pas ensemble.

### Le DOM du jeu

Le point d'entrée **construit** ce qu'il attend (`#game-canvas`, `#app`,
`#boot`) dans le conteneur fourni. L'hôte n'a pas à connaître la structure
interne du jeu, et le jeu n'a pas à connaître celle de l'hôte.

Trois rôles sont distincts, et les confondre est un bug silencieux :

| Rôle | Élément | Autonome | Hôte mAI |
|---|---|---|---|
| Conteneur | canvas + interface | `<body>` | `.blackline-root` |
| Racine | classes et variables CSS | `<html>` | `.blackline-root` |
| Overlay | orientation (paysage) | `<html>` | `.blackline-root` |

### Les classes du jeu

Le jeu posait ses classes (`touch-device`, `reduced-motion`,
`no-screen-effects`, `left-handed`, `portrait-blocked`) et ses variables CSS
sur `document.documentElement`. Dans l'hôte, ce document est celui du CHAT :
le jeu repeindrait la barre latérale, les réglages et le composeur.

Elles sont désormais posées sur la **racine du jeu** — `apps/blackline/src/root.ts`
est le point d'accès unique. L'application autonome monte le jeu sur `<html>`
(il possède le document) et n'est donc pas affectée : c'est le même code.

## La feuille de style

`components/blackline/blackline.css` (critique : accueil, menu et HUD de base)
ainsi que les feuilles différées `blackline-phone.css` (`@mdevs/ui` + police Inter)
et `blackline-blackworld.css` (HUD/panneaux de session BlackWorld) sont produites
par `scripts/build-blackline-css.mjs`, qui lit les feuilles du build Vite et les
**re-ancre** sous `.blackline-root` — la même mécanique que
`scripts/build-vibe-css.mjs`. Les feuilles différées sont injectées à la demande
lors du chargement de `bw-phone-app` et `bw-session-style` (CSS dans `/blackline/assets/`).

Deux transformations vont au-delà du ré-ancrage :

- **`position: fixed` → `position: absolute`** : le canvas et l'overlay
  d'orientation doivent être bornés par le JEU, pas par le viewport — sinon
  ils couvriraient la barre latérale du chat ;
- **`@keyframes` préfixés `blackline-`** : leurs noms (`pulse`, `loading`,
  `scan`…) sont globaux, et l'interface mAI ne doit pas les hériter.

Le script **échoue** (code 1) si une règle n'a pas pu être ancrée ou si un
sélecteur document survit : il n'écrit jamais de feuille partielle.
`tests/unit/blackline-style-isolation.test.ts` vérifie le résultat.

## La confirmation d'âge (16+, PEGI 16)

`components/blackline/age-gate.tsx` affiche le logo officiel PEGI 16
(`public/images/blackline/pegi-16.jpg`) et la question, **à chaque entrée**
dans `/blackline` par défaut. L'utilisateur peut cocher « Ne plus demander sur
cet appareil » (décoché par défaut) : l'accord est alors retenu dans le
`localStorage` du navigateur (`lib/blackline/age-confirmation.ts`, clé
`mai.blackline.age-confirmation`, valeur versionnée `pegi-16:v1`) — jamais en
base, jamais dans un cookie, jamais sur le compte. L'accueil est alors sauté et
le jeu démarre directement.

Le stockage est une mémoire d'**APPAREIL** : un autre profil sur le même
navigateur en hérite. Toute valeur absente ou illisible vaut « non confirmé »
(fail-safe), et l'écriture n'a lieu qu'après une acceptation explicite. La
révocation se fait dans Paramètres → Applications → Blackline (« Redemander la
confirmation d'âge »).

Tant que l'âge n'est pas confirmé (saisi ou mémorisé), le bundle du jeu n'est
même pas demandé : ni moteur, ni texture, ni bande passante.

## Les réglages

### Ce qui est partagé

Les **réglages** du jeu (qualité, résolution de rendu, sensibilité, volume,
FOV, réticule, caméra…) sont enregistrés par compte dans `BlacklineSettings`
(migration 0064) et lus par le jeu à son montage.

- `GET /api/blackline/settings` — les réglages du compte ;
- `PUT /api/blackline/settings` — les remplace.

Le serveur **normalise** avant d'écrire (`lib/blackline/settings.ts`) : une
énumération illisible est ignorée, un nombre hors bornes est borné dans
l'intervalle du jeu, un booléen absent prend sa valeur par défaut. Un réglage
illisible ne fait jamais échouer l'enregistrement des autres.

Les réglages sont pilotables depuis l'onglet **Paramètres → Applications →
Blackline** (`components/blackline/blackline-settings-section.tsx`).

### Ce qui reste local

La **progression** (XP, armes, collection, carrière) reste dans le
`localStorage` de l'appareil, avec export/import JSON depuis l'onglet
Sauvegarde du jeu. Blackline a volontairement retiré la synchronisation en
ligne (version 1.2.0) : « les récompenses et sauvegardes d'un jeu solo local
ne sont pas une économie serveur anti-triche ».

Les **touches PC** et les **réglages tactiles** (zone morte du joystick, taille
des commandes) restent dans le jeu : ils dépendent de l'appareil, pas du
compte.

## Build

```bash
# Compiler le jeu et copier ses artefacts vers public/blackline/
node scripts/build-blackline.mjs

# Re-générer la feuille de style re-ancrée (lit la sortie du build)
node scripts/build-blackline-css.mjs

# Les deux
pnpm run build:blackline
```

`pnpm build` enchaîne les deux avant `next build`.

Le jeu n'est **pas** membre du workspace pnpm (`pnpm-workspace.yaml` liste
`packages: []`) : il a son propre `package-lock.json` et ses propres
`node_modules`, installés par `npm ci --prefix apps/blackline`. La CI le fait
avant le build Vercel.

## Contraintes de sécurité

- La CSP de l'hôte n'a pas besoin d'être touchée : le jeu est servi depuis la
  **même origine** (`/blackline/assets/…`), donc `script-src 'self'` et
  `font-src 'self'` couvrent déjà le bundle et la police.
- `frame-ancestors 'none'` interdit l'iframe — le jeu n'en utilise pas.
- Le bundle ne contient aucune chaîne de connexion (vérifié par
  `apps/blackline/scripts/check-bundle.mjs`).
- `/api/blackline/**` est protégé par `proxy.ts` (cookie de session) ; la
  mutation vérifie en plus l'origine de la requête.

## Rendu : cible réelle, LOD et provocations

### La cible de rendu suit l’écran

La cible n’est plus un `140 FPS` fixe. `Game` mesure la fréquence réelle de
l’écran au démarrage (`sampleDisplayRefresh`, 40 intervalles de
`requestAnimationFrame`) et plafonne la boucle à cette valeur, dans la limite
de 140. Sur un écran 60 Hz, la cible est donc 60 : le gouverneur ne peut plus
être « en échec permanent » et forcer la résolution à 50 %.

La résolution native est prioritaire. Le plancher adaptatif est de **75 %**
desktop / **70 %** mobile (50 % seulement en mode Performance explicite), et
`applySettings` ne remet plus `adaptiveScale` à 1 à chaque palier. Le LOD, les
ombres et les particules descendent avant la définition.

### Bandes de LOD

`src/blackworld/visual-lod.ts` est un module pur, sans Three.js, avec une
hystérésis de 12 % (10 % pour les chunks) :

| Élément | Complet | Simplifié | Silhouette | Disparition |
|---|---:|---:|---:|---:|
| PNJ | < 20 m | 20–60 m | 60–170 m | > 170 m |
| Bâtiment / chunk | < 90 m | < 300 m | skyline | — |
| Arbre | < 70 m | < 160 m | < 240 m | > 240 m |
| Enseigne | < 28 m | < 62 m | < 95 m | > 95 m |

Les PNJ ont trois représentations construites au même endroit : corps complet
animé, humanoïde simplifié (sans visage ni doigts) et silhouette fusionnée en
un seul mesh. Les citoyens non recrutés n’instancient pas de fusil. Les ombres
ne sont projetées que par les chunks proches et les PNJ complets.

Le streaming construit les enveloppes LOD1 d’abord (300 m), puis le détail LOD0
(90 m) à l’approche ; les chunks lointains ne projettent pas d’ombre. Les
enseignes sont fusionnées par chunk dans l’atlas (jamais reconstruit en boucle)
et masquées à moins de 3,6 m ou lorsque le joueur est à l’intérieur du bâtiment.

### Fusillades : provocation uniquement

`src/blackworld/provocation.ts` centralise les causes légitimes :

- visée maintenue **1,5 s** à moins de **22 m** ;
- tir à moins de **25 m** avec ligne de vue ;
- dégâts infligés par le joueur ;
- mort d’un membre de la faction à proximité ;
- prime acceptée.

La vue seule ne dépasse pas `wary`. Les PNJ provoqués reviennent au calme après
20 s s’ils sont à plus de 40 m. Le directeur de fusillades n’écoute plus les
tirs ni les éliminations des PNJ : seuls les actes du joueur ou un évènement
scripté comptent. Il impose un silence de 60 s au démarrage, un cooldown de
2–4 min, mémorise les IDs et la zone des cibles, et ne recrute les renforts
qu’une fois (plafond de 3 ennemis / 2 défenseurs). `isHostile` ne renvoie vrai
que pour ces cibles ou un PNJ provoqué.

Une escarmouche PNJ-PNJ rare (une seule à la fois, au plus une toutes les 5 min)
se déclenche à plus de 80 m dans un quartier dangereux, hors cône de vision,
avec 3 contre 3 au maximum. Elle se dissipe si le joueur approche à moins de
50 m.

### Réalisme proche

Les armes partagent le même constructeur pour les trois niveaux de LOD :
rails M-LOK, vis, port d’éjection, levier d’armement, plaque de couche,
grenadières, hausse/guidon de secours et frein de bouche sont ajoutés près de
l’optique sans masquer son axe. Les mains de la vue subjective sont posées sur
la poignée et le garde-main, doigts enroulés.

Les tenues ajoutent col, zip, poches, bretelles, ceinture, genouillères et
cheville, avec normale/rugosité de tissu. Les Sentinelles alliées ont leur
propre tenue tactique (`ally_unit`) au lieu d’un costume civil. Les noms sont
réservés par session : plus deux « GARDE ELSA » simultanés.

## Limites connues

- La mémoire de la confirmation d'âge est **par navigateur**, pas par compte
  ni par personne : un autre profil mAI sur le même appareil hérite de
  l'accord. La révocation est disponible dans les paramètres de Blackline.
- Le moteur (`three-core`, `three-effects`, `weapon-models`, `world-models`,
  `world-terrain`, `game`) est préchargé en parallèle basse priorité après validation
  de l'âge PEGI 16 (`navigator.connection.saveData` / réseaux lents exclus), pas à
  l'entrée dans la page : l'interface mAI et l'écran d'âge restent instantanés.
- Le viseur FPS du HUD échantillonne `renderer.info` (draw calls, triangles,
  géométries, textures) et les temps de frame médian / p95 à **1 Hz** uniquement.
- La visée exige un pointeur. Le jeu gère un repli sans capture de souris.
- Sur mobile, le jeu se joue en paysage : le portrait met la partie en pause.
- Le rendu reste procédural (géométrie et matériaux générés, aucune texture
externe) : le réalisme proche est stylisé, pas photoréaliste.
- La mesure de fréquence d’écran utilise 40 images et se ré-échantillonne lors
  des changements de visibilité, redimensionnement ou changement d’écran (`dpr`) :
  sur une machine très lente ou un onglet masqué au lancement, la cible reste à
  60 par défaut jusqu’au prochain échantillon.
