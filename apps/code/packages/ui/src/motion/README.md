# Animation

Ressorts, boucle d'images partagée et contrôleurs d'animation DOM pour les paquets d'interface.

- `@mdevs/mai-ui/motion` : physique et contrôleurs DOM. Aucun import Solid.
- `@mdevs/mai-ui/motion/solid` : primitives Solid (`springStyle`, `slidingHighlight`, `widthMorph`, `numberTween`).

## Provenance

Code intégré depuis `@problems/motion` de Kit Langton (dépôt `team-board`, `packages/motion`, commit `873f5d5`). Le comportement est inchangé. Le portage applique les règles de formatage et de lint de ce dépôt, supprime les branches `else` et exécute des tests unitaires Bun : des tests purs de ressort, de boucle et de curseur dans `core.test.ts`, avec `../motion-tuning.test.ts` et `../motion-tuning-features.test.ts`. Le bac à sable et le script de comparaison avec SwiftUI n'ont pas été repris. Pour resynchroniser, comparez le paquet amont avec `873f5d5` et appliquez les changements ici.

Les chemins critiques utilisent volontairement des boucles `for` indexées, une liste chaînée intrusive à compactage paresseux, des initialisateurs de champs numériques (qui évitent à V8 les transitions de représentation `undefined` vers `Double`) et une matrice de transition de l'oscillateur harmonique amorti, en forme close et mise en cache dans un `Float64Array`. La boucle d'images et `Spring.step` n'allouent donc rien à chaque image. Dans Chromium sans interface, 1 000 valeurs `springStyle` avec un rappel de dessin sans allocation allouent environ 0 octet par image pendant les pas rAF (environ 8,5 Ko par image en moyenne avec des mises à jour de cibles Solid toutes les 250 ms, et environ 58 Ko par image lors du formatage de 1 000 chaînes CSS `translate3d(...)`).

## API

```ts
// Ressort de masse unitaire, intégré par un pas exact en forme close.
class Spring {
  constructor(value: number, options?: { omega?: number; zeta?: number }) // défauts : omega 26, zeta 0.86
  static fromDuration(value: number, options: { duration: number; bounce: number }): Spring // paramètres SwiftUI
  value: number
  target: number
  velocity: number
  set(target: number, options?: { velocity?: number }): this
  snap(value: number): this
  step(dt: number): number // en secondes ; borne dt à 0.1 ; renvoie la valeur
  readonly resting: boolean
}

// Une boucle requestAnimationFrame partagée. Une tâche renvoie true tant qu'elle a besoin d'images.
const frameLoop: {
  add(job: (dt: number) => boolean): () => void
  addMeasured(read: () => void, write: (dt: number) => boolean): () => void
}
function createFrameLoop(scheduler?: { request(callback: (time: number) => void): number; cancel(id: number): void })

const prefersReducedMotion: () => boolean // data-motion à la racine, sinon matchMedia en direct
function observeReducedMotion(listener: () => void): () => void

class VelocityTracker {
  push(x: number, y: number, t: number): void
  velocity(): { x: number; y: number } // px/s sur les 90 dernières ms environ
  reset(): void
}

// Courtes entrées WAAPI pour les éléments qui apparaissent réellement ; sans effet en mouvement réduit.
function enter(el: Element, options?: { x?; y?; scale?; duration?; delay?; easing?; restart? }): void
// FLIP sur un seul nœud, d'un rectangle précédent vers la boîte actuelle de l'élément.
function slideFrom(el: HTMLElement, previous: DOMRect, options?: { duration?: number }): void
const ease: { out: string; pop: string }

function sliderStops(spec)
function sliderValue(spec, value)
function sliderStep(spec, value, direction, count?)
function sliderFraction(spec, value)
```

## Les ressorts reprennent la correspondance des rebonds positifs ou nuls de SwiftUI

```ts
const open = Spring.fromDuration(0, { duration: 0.42, bounce: 0.18 })
const close = Spring.fromDuration(0, { duration: 0.36, bounce: 0.08 })
```

Pour une masse `m = 1`, une durée `d` en secondes et un rebond `b` :

```
ω = 2π / d
ζ = 1 − b
raideur k = ω²
amortissement c = 2ζω
accélération = −k(valeur − cible) − c·vitesse
```

`step()` avance la solution exacte, en forme close, de l'oscillateur harmonique amorti d'un intervalle `dt` (en réutilisant une matrice de transition d'état 2×2 mise en cache lorsque `(omega, zeta, dt)` correspond au pas précédent), avec une image bornée à 100 ms. Changer de cible préserve la vitesse, sauf si vous en fournissez une nouvelle. Le repos est atteint exactement quand le déplacement est inférieur à `0.005` et la vitesse inférieure à `0.02` unité/s.

La correspondance a été vérifiée avec le `SwiftUI.Spring` natif sur macOS. Pour `d = 0.42, b = 0.18`, SwiftUI renvoie `k = 223.80055331268386` et `c = 24.534342628034576` ; `core.test.ts` fige ces valeurs.

Apple présente la durée comme un temps de stabilisation approximatif. C'est un paramètre de rythme, pas un délai maximal. Un ressort à amortissement critique atteint 98 % vers `0.93d`. Un rebond de `0.3` correspond à `ζ = 0.7` et à environ 4,6 % de dépassement, et non 30 %.

`fromDuration` accepte `d >= 2π/240` et `0 <= b < 1`. Le rebond négatif d'Apple suit une autre correspondance et n'est pas pris en charge ; un rebond de `1` ne se stabilise jamais. Le constructeur accepte `omega` dans `(0, 240]` et `zeta` dans `[0, 2]`, et rejette les combinaisons instables pour l'intégrateur à 480 Hz.

## Mesurer avant d'écrire

`frameLoop.addMeasured(read, write)` exécute toutes les lectures enregistrées avant toute écriture : les lectures de mise en page ne s'entrelacent donc jamais avec les écritures de style. Les nouvelles tâches rejoignent l'image suivante ; retirer une tâche pendant l'une des deux phases empêche le reste de son travail. La boucle annule rAF quand sa dernière tâche est retirée. La première image après un sommeil utilise `1/60` s ; les suivantes utilisent le temps écoulé borné.

`createFrameLoop(scheduler?)` fournit la même API avec un ordonnanceur injectable pour les tests. Les ressorts de base ne consultent pas les réglages d'accessibilité ; les primitives DOM le font et se stabilisent quand la préférence change, y compris les sorties WAAPI en attente.

## Solid possède les cibles, l'animation les valeurs affichées

```ts
springStyle(
  () => button,
  () => ({ width: selected() ? 84 : 22 }),
  (el, v) => {
    el.style.width = `${v.width}px`
  },
)
```

Appelez les utilitaires Solid à l'intérieur d'un propriétaire ; ils libèrent les tâches et les observateurs au nettoyage. Les signaux ne fournissent que les cibles. Les rappels de dessin doivent écrire directement dans le DOM, pas dans des signaux. `springStyle` réutilise son enregistrement de valeurs : ne le conservez pas. Les nouvelles références et la première cible sont appliquées instantanément ; les cibles suivantes préservent la vitesse.

`slidingHighlight` attend que le conteneur positionné soit le parent de décalage de la ligne sélectionnée. La surbrillance possède `transform` ainsi que la largeur ou la hauteur de l'axe actif. Elle mesure pendant 420 ms après un changement et observe les redimensionnements du conteneur et de la ligne sélectionnée. `spring(distance)` peut choisir la courbe de chaque trajet ; `paint(box)` reçoit chaque boîte écrite.

`widthMorph({ ref, content, watch, spring, inset })` clone le contenu une fois par changement de cible, mesure sa largeur `max-content` masquée pendant la phase de lecture partagée et retire le clone pendant la phase d'écriture. Il écrit la largeur extérieure et donne au contenu `width: 100%`. `watch` doit inclure tout état qui change la largeur naturelle du contenu. Le ressort par défaut est `0.42 / 0.18`, avec `inset: 4`. Donnez à la pastille `box-sizing: border-box; padding: 4px`, au contenu `display: flex; min-width: 0`, et gardez la largeur et l'opacité sur des nœuds distincts.

`numberTween({ ref, value, format })` anime un nombre par ressort et ne met à jour `textContent` que lorsque le texte formaté change.

## Vérifier

- `bun test src/motion` depuis `packages/ui`
- `strobe bench packages/ui/perf/motion.bench.ts --base origin/dev --head .` : change la cible et fait avancer 1 000 ressorts pendant 60 images, et compare le coût processeur avec un intervalle.
