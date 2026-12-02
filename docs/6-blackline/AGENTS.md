# Directives & Règles pour Agents IA — Blackline (`6-blackline`)

Ce document contient les règles fondamentales et les consignes de développement
à respecter impérativement lors de toute modification concernant **Blackline**
(dans `apps/blackline/`, `components/blackline/`, `lib/blackline/`,
`app/(chat)/blackline/` et `app/(chat)/api/blackline/`).

---

## 1. Les Règles d'Or de l'Intégration

### Règle n° 1 — `components/blackline/blackline.css` ne s'édite jamais manuellement

| Fichier | Produit par | Règle |
|---|---|---|
| `components/blackline/blackline.css` | `node scripts/build-blackline-css.mjs` | **NE JAMAIS ÉDITER DIRECTEMENT**. Source: le CSS produit par le build Vite du jeu. |

### Règle n° 2 — Tout Blackline vit strictement sous `.blackline-root`

Le jeu a été écrit pour **posséder le document**: sa feuille déclarait
`:root`, `html` et `body`, et posait ses composants sur des sélecteurs nus
(`button`, `input`, `select`, `*`). Intégré tel quel, il repeindrait le chat,
la barre latérale et les réglages de mAI.

Le script de build **re-ancre** chaque sélecteur sous `.blackline-root`,
l'élément posé par `app/(chat)/blackline/layout.tsx`. Le test
`tests/unit/blackline-style-isolation.test.ts` vérifie qu'aucun sélecteur ne
sort de cette racine.

> [!CAUTION]
> Deux transformations sont faites en plus du ré-ancrage, et elles sont
> **indispensables**:
> - `position: fixed` → `position: absolute`: sinon le canvas du jeu
> couvrirait la barre latérale du chat (`fixed` se référence au viewport);
> - les `@keyframes` sont préfixés `blackline-`: leurs noms (`pulse`,
> `loading`…) sont globaux, et l'interface mAI ne doit pas les hériter.

### Règle n° 3 — Le jeu ne touche JAMAIS `<html>`

Les classes d'état du jeu (`touch-device`, `reduced-motion`,
`no-screen-effects`, `left-handed`, `portrait-blocked`) et ses variables CSS
(`--reticle-scale`, `--crosshair`, `--touch-scale`, `--touch-opacity`) sont
posées sur la **racine du jeu**, jamais sur `document.documentElement`.

Le point d'accès unique est `apps/blackline/src/root.ts` (`setRoot`,
`toggleRootClass`, `setRootProperty`). Un `document.documentElement` dans le
code du jeu est une régression: il repeindrait l'hôte.

> [!NOTE]
> L'application autonome (Electron, Capacitor) monte le jeu sur `<html>` —
> il possède le document, et la feuille d'origine s'y applique. C'est le MÊME
> code: `root.ts` ne connaît pas la différence.

### Règle n° 4 — La confirmation d'âge n'est JAMAIS stockée sur le COMPTE

Blackline est classé **PEGI 16**. Par défaut, la confirmation est demandée **à
chaque lancement** : rien n'est écrit en base, ni dans un cookie, ni sur le
compte.

L'utilisateur peut cocher **« Ne plus demander sur cet appareil »** (décoché par
défaut). L'accord est alors écrit dans le `localStorage` uniquement, sous la clé
versionnée `mai.blackline.age-confirmation`
(`lib/blackline/age-confirmation.ts`), et uniquement après une acceptation
explicite. Une valeur absente, inconnue ou illisible vaut « non confirmé » : la
question revient. La portée est **le navigateur**, pas la personne : un autre
profil mAI sur le même appareil en hérite. C'est réversible depuis
Paramètres → Applications → Blackline, et un échec d'écriture ne bloque jamais
l'accès.

Le composant `components/blackline/age-gate.tsx` reste **pur** : il ne lit ni
n'écrit le stockage. La décision et la mémorisation appartiennent à
`components/blackline/blackline-host.tsx`.

### Règle n° 5 — La PROGRESSION reste locale

Seuls les **réglages** du jeu sont partagés par le compte (table
`BlacklineSettings`, migration 0064). L'XP, les armes, la collection et la
carrière restent dans le `localStorage` de l'appareil, avec export/import JSON.

Blackline a **volontairement retiré** la synchronisation en ligne (version
1.2.0): « les récompenses et sauvegardes d'un jeu solo local ne sont pas une
économie serveur anti-triche». Ne pas rouvrir ce chantier sans décision
produit explicite.

---

## 2. Le montage: un point d'entrée, deux mondes

`apps/blackline/src/entry.ts` expose `mountBlackline(options)`. C'est le **seul**
point de montage, partagé par:

- `apps/blackline/src/mount.ts` — l'application autonome (Electron, Capacitor);
- `components/blackline/blackline-host.tsx` — l'hôte mAI.

Extraire ce code dans un module unique évite d'avoir deux montages qui
divergent: le bug « l'un marche, l'autre non» serait quasi certain.

Le moteur reste **paresseux**: `import('./game.ts')` est dynamique, et
`scripts/check-bundle.mjs` vérifie que le moteur n'est PAS chargé avant
l'interface. C'est ce qui permet à l'hôte d'afficher son écran pendant que
le moteur arrive.

> [!WARNING]
> `manualChunks` (dans `apps/blackline/vite.config.ts`) **écrase** le
> découpage naturel de Rollup: un module importé dynamiquement et capturé
> par une règle manuelle se retrouve dans un chunk STATIQUE. La règle
> « tout `src/ui/` va dans `interface`» a un jour capturé la visionneuse de
> l'arsenal — et le contrôle du bundle a échoué. Toute nouvelle règle
> `manualChunks` doit vérifier ce point.

### Règle n° 6 — Le contrat d'intégration est un OBJET sur `window`

L'hôte mAI importe le jeu par un chemin **fixe**
(`/blackline/assets/blackline.js`) et appelle:

```ts
window.blackline.mount({ container, root, settings });
```

Et, en quittant la page:

```ts
window.blackline.unmount();
```

**Ne jamais** transformer ce contrat en export nommé. Rollup renomme les
exports d'un chunk d'entrée (`mountBlackline` devient `r`), et l'arbreur peut
même les **élaguer** — le point d'entrée n'a personne à qui parler tant que
l'hôte ne l'appelle pas. L'hôte chercherait alors un contrat absent,
**sans le moindre message**, puisque le chargement du module réussit.

Les **propriétés d'un objet** ne sont jamais renommées, et une affectation sur
`window` ne peut pas être élaguée.

> [!IMPORTANT]
> `unmount` n'est pas un détail: sans lui, l'hôte ne peut que retirer la
> balise `<script>`. Le moteur continue alors de tourner dans le vide — la
> boucle `requestAnimationFrame` se relance elle-même, le `WebGLRenderer`
> garde son tampon GPU, et le navigateur refuse d'ouvrir un nouveau contexte
> WebGL tant que l'ancien n'a pas été lâché. Sur un poste où l'on enchaîne
> les pages, c'est une perte de mémoire et un plancher de fluidité.
>
> `Game.dispose()` arrête la boucle, retire les écouteurs, libère le monde,
> les effets et le post-traitement, puis **lâche le contexte WebGL**
> (`forceContextLoss`). L'ordre compte: tant que le contexte vit, les
> `dispose` de textures ont un effet.

> [!NOTE]
> `tests/unit/blackline-integration-contract.test.ts` verrouille ce contrat
> des deux côtés: c'est le seul endroit où les deux moitiés peuvent être
> comparées, les deux fichiers ne se compilant pas ensemble.

---

## 3. Les réglages: le serveur fait foi

Les réglages passent par `lib/blackline/settings.ts`, qui **normalise**:

- une énumération illisible est **ignorée** (absente du résultat);
- un nombre hors bornes est **borné** dans l'intervalle du jeu;
- un booléen absent prend sa **valeur par défaut**;
- une clé inconnue est **ignorée**.

Un réglage illisible ne fait **jamais** échouer l'enregistrement des autres:
c'est le contrat de l'hôte (« le serveur fait foi»), le même que pour le
thème, le modèle par défaut ou le mode de création.

L'interface (`components/blackline/blackline-settings-section.tsx`) ne
**recalcule** aucun réglage: elle affiche ce que le serveur renvoie et lui
renvoie ce que l'utilisateur a choisi.

---

### Règle n° 7 — La performance se règle par le LOD avant la résolution

Ne jamais réintroduire une cible fixe de 140 FPS : `Game` mesure la fréquence
de l’écran et plafonne la boucle à celle-ci (60/90/120/144, maximum 140).
La résolution native est prioritaire ; le plancher adaptatif est de 75 %
desktop (70 % mobile, 50 % en Performance explicite). `applySettings` ne doit
pas remettre `adaptiveScale` à 1 : on descend d’abord le LOD, les ombres et
les particules.

Toute distance de LOD passe par `src/blackworld/visual-lod.ts` (module pur,
hystérésis 12 %). Les PNJ restent complets sous 20 m, simplifiés de 20 à 60 m,
en silhouette de 60 à 170 m, puis disparaissent. Les chunks sont en détail sous
90 m, en enveloppe sous 300 m ; les arbres à 220 m. Les enseignes sont
fusionnées par chunk et masquées près de la caméra.

### Règle n° 8 — Aucune fusillade sans provocation

`src/blackworld/provocation.ts` est la seule autorité : vue seule = `wary`,
jamais `hostile`. Une visée de 1,5 s à moins de 22 m, un tir à moins de 25 m
avec ligne de vue, des dégâts, la mort d’un membre de faction ou une prime
sont des provocations. Le directeur ne reçoit plus les tirs/éliminations des
PNJ ; il garde un silence de 60 s, un cooldown de 2–4 min et des cibles
mémorisées par ID. Ne pas réintroduire de renforts périodiques : le plafond
est de 3 ennemis et 2 défenseurs, recrutés une seule fois. `isHostile` ne
considère que les cibles de l’évènement et les PNJ provoqués.

Les escarmouches PNJ-PNJ sont rares : une seule à la fois, au plus une toutes
les 5 min, à plus de 80 m et hors cône de vision ; elles se dissipent sous
50 m. Les citoyens pacifiques ne construisent pas de modèle d’arme tant qu’ils
ne sont pas recrutés.

### Règle n° 9 — Difficulté BlackWorld : un seul module fait foi

`src/blackworld/difficulty.ts` (pur) définit `easy` / `normal` / `hard` et
toutes les mises à l'échelle : nombre d'ennemis, portée de vue, réactivité et
dispersion des tirs ennemis, durée des missions, récompenses de combat (pas
5 BW / 10 XP), prix de la boutique (bornés de ×0,85 à ×1,2 côté
`lib/game/shop-catalog.js`) et PV des véhicules. La difficulté se change à
tout moment (accueil ou pause) sans recharger la partie ; `Game.setBlackWorldDifficulty`
la propage au directeur et aux missions. L'exploration n'est jamais majorée.
Le plafond d'une fusillade (3 ennemis en `normal`, règle n° 8) suit
`scaleEnemyCount`, et le plafond global de combattants `maxCombatants`.

### Règle n° 10 — Véhicules : physique pure, un seul contrôleur

| Module | Rôle |
|---|---|
| `src/blackworld/vehicle-physics.ts` | Physique **pure** (aucun Three.js) : voiture et moto, adhérence bornée, frein à main / dérapage, inclinaison moto, suspension, collisions OBB et rebonds, dégâts selon la vitesse. Avant = `(sin yaw, cos yaw)`, braquage > 0 = droite. |
| `src/blackworld/vehicle-health.ts` | Vie **pure** : intact → fumée (< 45 %) → feu (≤ 18 %) → explosion après `BURN_FUSE` = 6 s. Un coup fatal laisse toujours au moins 2 s pour sauter. Réapparition après 120 s. |
| `src/blackworld/npc-reactions.ts` | Réactions **pures** des PNJ : esquive des véhicules lancés, durée de panique des témoins, répliques. |
| `src/blackworld/vehicle-controller.ts` | Seul lien avec le jeu : montée / descente (`E`), vol d'une voiture du trafic (conducteur éjecté qui fuit), caméra 3ᵉ personne, dégâts, explosions, traces de pneus, son moteur, vibrations. |

Règles à respecter :

- **Pas de tir, de grenade ni de mêlée au volant** : `firePlayer`,
  `throwGrenade` et `melee` sortent tôt quand `blackworld.vehicles.active`.
- Au volant, `Sprint` = boost et `Saut` = frein à main (bouton tactile :
  impulsion de 0,45 s). `updatePlayer` délègue entièrement à
  `vehicles.updateDriver(dt)`.
- La carrosserie absorbe 70 % des dégâts reçus par le conducteur (20 % sur une
  moto). Les dégâts d'accident (source `id: -98`) ne sont **jamais** absorbés :
  ils sont déjà calculés pour l'occupant.
- Une voiture garée réquisitionnée est retirée du chunk (`rebuildChunkAt`) et
  son collider statique passe en `solid: false` ; tout est restauré à son
  retour. Une voiture du trafic passe par `RoadTrafficSystem.requisition` /
  `restore` ; le trafic ignore les voitures `driven` et contourne les
  véhicules abandonnés (`obstacles`).
- Au plus 6 véhicules gérés à la fois ; le plus ancien abandonné est recyclé.
- Les distances de LOD des véhicules passent par `VEHICLE_LOD`
  (`visual-lod.ts`), comme le reste du monde.
- Les vibrations ne se déclenchent que sur mobile, si le réglage `vibration`
  est actif et que les mouvements réduits sont désactivés. Le réglage est
  normalisé par `lib/blackline/settings.ts` et exposé dans la section
  « Commandes tactiles » des réglages Blackline.

### Règle n° 11 — Bâtiments visitables

Les lieux visitables se déclarent dans `src/blackworld/city-layout.ts`
(`PLAZA_ADJACENT_LANDMARKS` ou `SLOT_LANDMARKS`, sur une parcelle d'îlot
**libre**, hors places et zones de loisirs). Les interactions découlent de
l'archétype. Blackowl compte aujourd'hui **88 bâtiments visitables** ; le test
de non-chevauchement de `tests/blackworld.test.ts` doit rester vert.

---

## 4. Scripts de maintenance

```bash
# Compiler le jeu et copier ses artefacts vers public/blackline/
node scripts/build-blackline.mjs

# Re-générer la feuille de style re-ancrée
node scripts/build-blackline-css.mjs

# Les deux, dans l'ordre (le CSS lit la sortie du build)
pnpm run build:blackline
```

`public/blackline/` est un **artefact**: il n'est pas versionné et se
reconstruit par `pnpm build`. Le jeu n'est **pas** membre du workspace pnpm:
ses dépendances s'installent par `npm ci --prefix apps/blackline`.

---

## 5. Ce que Blackline n'est pas

- **Pas un iframe**: la CSP de l'hôte interdit `frame-ancestors` externe, et
  le README du jeu refuse explicitement tout iframe.
- **Pas une application de bureau**: contrairement à Coder, Blackline est un
  jeu web, servi par l'hôte. Il n'a pas de fenêtre native.
- **Pas un service payant**: le jeu ne consomme aucun token IA. Il n'y a
  **pas de paywall**, et aucun quota de forfait ne le concerne.
- **Pas un portage React**: le moteur Three.js (522 Ko) n'a pas de version
  React. Le jeu reste un artefact statique, monté par l'hôte.
