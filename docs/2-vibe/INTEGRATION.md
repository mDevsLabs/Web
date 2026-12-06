# Vibe dans mAI Web — l'intégration `/vibe`

> Périmètre : l'application sociale **Vibe**, portée de `apps/vibe/` (app Vite +
> react-router) sous `/vibe` dans l'application Next. Pour le portage composant
> par composant, voir `components/vibe/README.md` ; pour le backend qui sert
> Vibe (`/v1/*`), voir `docs/BACKEND_API.md` §7.

---

## 1. Pourquoi un portage et pas une iframe

Vibe est une application complète : fil, profils, messages, notifications,
studio mAI, livres, statistiques, réglages. Elle possède sa propre session, son
propre thème et sa propre feuille de style. Deux options se présentaient :

- **iframe** : rapide, mais deux sessions à maintenir, un thème impossible à
  synchroniser, et un `postMessage` pour chaque action qui touche à l'hôte ;
- **portage** : Vibe vit dans l'arbre React de mAI Web, partage sa session et
  son historique de navigation.

C'est le portage qui a été retenu. Le graphe de composants de Vibe n'a pas été
réécrit : il a été **monté tel quel** derrière un adaptateur de routage, et sa
feuille de style **ré-ancrée** sous un conteneur. Ce sont les deux seules
coutures.

## 2. Les routes

Les 15 routes sont générées par `scripts/build-vibe-routes.mjs` dans
`app/(chat)/vibe/**/page.tsx` : chacune ne fait que rendre un adaptateur de
`components/vibe/pages/vibe-routes.tsx`.

| URL | Page Vibe | Rendu |
|---|---|---|
| `/vibe` | `HomePage` | fil |
| `/vibe/explore`, `/vibe/explore/[tab]` | `ExplorePage` | exploration |
| `/vibe/post/[postId]` | `PostDetailPage` | publication + commentaires |
| `/vibe/@pseudo` | `ProfilePage` | profil (**réécrit**, voir §4) |
| `/vibe/u/[username]`, `/vibe/profile/[username]` | `ProfilePage` | profil |
| `/vibe/profile` | `ProfilePage` | profil de l'utilisateur connecté |
| `/vibe/messages` | `MessagesPage` | messagerie privée + groupes |
| `/vibe/notifications` | `NotificationsPage` | notifications |
| `/vibe/mai` | `MAIStudioPage` | studio mAI |
| `/vibe/settings` | `SettingsPage` | réglages Vibe |
| `/vibe/stats` | `StatsPage` | statistiques |
| `/vibe/books`, `/vibe/books/[bookId]` | `BooksPage` | livres collaboratifs |
| `/vibe/books/join/[code]` | `BooksJoinPage` | rejoindre un livre |

Deux points de forme :

- **`vibe-routes.tsx` reste écrit à la main.** Les pages Vibe reçoivent leur
  navigation par props (`onOpenThread`, `onOpenProfile`, `onBack`), c'était le
  routeur Vite qui les injectait. Plutôt que de réécrire quinze signatures, les
  adaptateurs fournissent ces props à partir du routeur de l'hôte.
- **`/vibe/books/join/:code` est déclaré avant `/vibe/books/:bookId`** dans la
  table du générateur : deux segments dynamiques au même niveau, l'ordre décide
  lequel gagne.

## 3. La coquille (`components/vibe/vibe-app.tsx`)

L'ordre des providers est un contrat, pas une préférence :

```
ThemeProvider → AuthProvider → VibeSessionBridge → AudioPlayerProvider → VibeShell
```

- `ThemeProvider` rend le `<div class="vibe-root">` et écrit le thème de Vibe
  dessus (jamais sur `<html>`) ;
- `VibeSessionBridge` reçoit le jeton de session lu côté serveur et le pose dans
  `ApiService` : c'est ce qui évite une seconde connexion ;
- `AudioPlayerProvider` est monté haut car le mini-lecteur survit aux
  navigations ;
- le flux SSE, les toasts et le gestionnaire de scroll vivent dans `VibeShell`.

## 4. La session

`app/(chat)/vibe/layout.tsx` lit le cookie **httpOnly** `mai_session_token`
(`getMaiSessionToken`) et le passe à la coquille. Aucun composant client ne peut
lire ce cookie : c'est la seule raison d'être du layout.

Sans jeton (`null`), Vibe affiche **son** écran de connexion, qui écrit dans le
même cookie par `POST /login` — la session mAI est donc partagée, pas dupliquée.

Le layout déclare `export const instant = false`. `cacheComponents` exige de
l'annoncer, puisqu'une lecture de `cookies()` rend la route non instante, et un
`<Suspense>` de repli serait rendu **hors** de `.vibe-root` — donc avec les
jetons de l'hôte, remplacés ensuite par ceux de Vibe : un clignotement de
palette à chaque entrée. C'est le même arbitrage que
`app/(chat)/recherche/page.tsx`, pour la même raison.

## 5. Le CSS : ré-ancrage sous `.vibe-root`

`components/vibe/vibe.css` est **généré** depuis `apps/vibe/src/index.css` par
`scripts/build-vibe-css.mjs`. Le script analyse la source en AST (PostCSS) et
ré-écrit chaque liste de sélecteurs sous `.vibe-root` :

| Source | Devient |
|---|---|
| `html`, `body`, `:root` | `.vibe-root` |
| `html.light`, `html.dark` | `.vibe-root.light`, `.vibe-root.dark` |
| `[data-theme="dark"] .x` | `.vibe-root[data-theme="dark"] .x` |
| `.x` | `.vibe-root .x` |
| `::view-transition-old(root)` | inchangé (pseudo-élément du document) |

Sans cet ancrage, Vibe remapperait la palette Tailwind de l'hôte
(`--color-zinc-*`, `--color-black`, `--color-white`) et ses règles `html`/`body`
repeindraient le chat, la barre latérale et les réglages de mAI. Deux
réécritures de valeur accompagnent l'ancrage :

- `overflow-x: hidden` → `clip` sur l'ancien `body` : `.vibe-root` est un flux
  normal, pas un conteneur de défilement, sinon tous les `sticky` de Vibe
  cesseraient de coller ;
- `var(--font-sans)`/`var(--font-mono)` → `var(--vibe-font-sans)`/
  `var(--vibe-font-mono)`, avec repli sur les polices de l'hôte.

Le script **refuse d'écrire** si un sélecteur reste non ancré, si un at-rule de
Tailwind subsiste (`@import "tailwindcss"`, `@theme`, `@custom-variant`) ou si
un sélecteur du document n'a pas été traité : il sort en code 1, car une feuille
incomplète échoue silencieusement à l'écran.

### La variante `vibe-dark`

Tailwind ne lit que `app/globals.css`. Le CSS de Vibe ne peut donc pas déclarer
sa propre variante sombre : `@custom-variant vibe-dark` est déclarée dans
`app/globals.css`, ancrée sur `.vibe-root.dark` / `.vibe-root[data-theme="dark"]`,
et les 354 classes `dark:` de Vibe ont été renommées `vibe-dark:`. La variante
`dark:` de l'hôte suit `<html>` : elle s'allumerait dans une page Vibe claire
dès que mAI est sombre.

## 6. Les URL : un seul convertisseur

`components/vibe/router.tsx` porte les trois conversions, et rien d'autre ne
doit écrire `/vibe` à la main :

- `toVibePath(to)` : chemin relatif de Vibe → URL de l'hôte (`/explore` →
  `/vibe/explore`), idempotent, sans toucher aux URL absolues (`mailto:`,
  `https:`) ;
- `stripVibeBasePath(pathname)` : l'inverse, pour les composants qui comparent
  `location.pathname === '/'` ;
- `toVibeAbsoluteUrl(to)` : liens copiés et partagés (permaliens, QR codes,
  codes d'invitation), **basePath inclus** — `router.push` l'ajoute lui-même,
  pas un `window.location.origin + chemin` écrit à la main.

Les profils sont l'exception à l'App Router : Vibe nomme ses profils
`/@pseudo` (barre latérale, notifications, recherche, partage), et l'App Router
ne peut pas porter de dossier commençant par `@` — le préfixe est réservé aux
slots parallèles. D'où la réécriture de `next.config.ts` :

```
/vibe/@:username  →  /vibe/u/[username]
```

L'URL visible reste `/vibe/@pseudo`, donc les liens partagés sont ceux de Vibe.
`tests/unit/vibe-router.test.ts` couvre les trois conversions et la dérivation
des paramètres de route (`/u/:username`, `/profile/:username`, `/@pseudo`,
`/post/:id`, `/books/:id`, `/books/join/:code`).

## 7. Réseau : le relais BFF `/api/vibe/**`

Vibe passe désormais par un **relais BFF** de l'hôte
(`app/(chat)/api/vibe/[...path]/route.ts`), comme le reste de mAI Web.

### 7.1 Pourquoi ce relais existe

Vibe appelait l'API mAI **directement depuis le navigateur**, en posant
`Authorization: Bearer <vibe_jwt_token>` — un jeton que le client détenait dans
`localStorage`, posé par `VibeSessionBridge`, qui n'est monté **que** sous
`/vibe` (`app/(chat)/vibe/layout.tsx`).

Conséquence : l'onglet « Applications » des paramètres de l'hôte
(`/settings?tab=applications`, `components/settings/applications-tab.tsx`)
utilise le même client Vibe mais vit **hors** de `/vibe`. Aucun jeton à
présenter, requête partie sans authentification, et le backend répondait
« Service Unavailable. API Key missing. » (401, `api-middleware.ts:301`).
Toute écriture Vibe faite hors de `/vibe` était touchée du même défaut.

### 7.2 Ce que fait le relais

- **Il lit le cookie httpOnly `mai_session_token`** et pose
  `Authorization: Bearer <jeton>` vers l'amont. Le client ne détient plus de
  secret : une seule identité pour toute l'application, et les écritures
  fonctionnent dans `/vibe` comme dans `/settings`.
- **Il ferme la liste des chemins relayés** (`lib/vibe/server/relay-policy.ts`) :
  une liste blanche de préfixes `/v1/…`, reconstruite segment par segment.
  Un segment `..`, `%` ou `\` est refusé — une traversée ne peut pas remonter
  hors de `/v1`.
- **Il exclut l'authentification Vibe** (`/login`, `/register`,
  `/verify-*`, `/resend-code`) : elle est pilotée par les Server Actions de
  l'hôte, qui posent le cookie de session. Un relais lui ouvrirait une seconde
  porte.
- **Il normalise les erreurs amont** (`normalizeUpstreamError`) : le message
  brut du backend devient une enveloppe française unifiée.
- **Il relaie le SSE** (`/v1/realtime/stream`) en flux continu, sans délai
  d'attente — le couper figerait la messagerie temps réel. Le jeton ne part
  plus en query string : `EventSource` ne porte pas d'en-tête, et c'était
  précisément pourquoi le jeton y figurait.
- **Il relaie les `FormData` tels quels**, sans fixer `Content-Type` : le
  runtime recalcule la frontière multipart (même contrainte que
  `upstreamForm`, `lib/api/upstream.ts`).

### 7.3 Ce qui reste en accès direct

Seules l'authentification Vibe et la révocation de session (route inexistante
côté backend, conservée par prudence) partent en accès direct vers
`NEXT_PUBLIC_MAI_API_URL`. C'est pourquoi cette origine reste déclarée dans
le `connect-src` de la CSP (`next.config.ts`).

### 7.4 Ce que ça change pour le client

`lib/vibe/services/api/base.ts` :

- `API_BASE` vaut désormais `apiUrl("/api/vibe")` — une URL **relative**, donc
  préfixée du `basePath` de démo ;
- `resolveUrl()` route chaque endpoint : `/v1/…` par le relais, les endpoints
  d'authentification en direct ;
- le client ne pose plus d'`Authorization` sur les appels relayés : le cookie
  de session fait foi. Le poser écraserait l'identité du relais par celle d'un
  jeton Vibe, qui n'est pas forcément le même compte ;
- le repli d'alias (`toVibeAliasEndpoint`) a disparu : le relais EST le
  chemin normal, et le backend expose déjà les deux alias (`/v1/…` et
  `/api/vibe/…`).

`apps/vibe/src/services/api.ts` (source Vite de référence) reste **inchangée** :
elle n'est pas compilée par Next et conserve l'accès direct.

### 7bis. Pré-hydratation : les lectures de premier écran viennent de Postgres

Depuis la migration « lectures base », les GET de premier écran ne partent
plus du navigateur : les pages générées (`scripts/build-vibe-routes.mjs`,
template async) appellent `getVibeHydration()` — `lib/vibe/server/` lit le
**même Neon Postgres** que le backend (`DATABASE_URL` partagé, pooler
`-pooler`) et transmet une graine `{ as, hydratedAt, key, data }` aux
adaptateurs de `vibe-routes.tsx`. Concrètement : `/vibe` (session : /v1/me,
réglages, badges), le profil, Explorer, une publication + ses réponses, les
notifications, les conversations, les Livres et le Cercle s'affichent sans
aucun appel `mai.val.run` au premier rendu.

Contrats à respecter en intervenant sur cette couche :

- **Les écritures, l'IA et le SSE restent à l'API.** Un lecteur serveur ne
  fait jamais `POST`/`PATCH`/`DELETE`, n'appelle pas les modèles, et
  n'exécute aucun DDL : les tables Vibe appartiennent au backend
  (`ensure*`). Table ou colonne absente ⇒ graine `null` ⇒ repli API.
- **Toute erreur de lecture vaut `data: null`**, jamais une exception : la
  page se comporte alors exactement comme avant la migration.
- **Les graines portent l'identité du lecteur (`as`)** : une page rejette une
  graine qui ne vient pas du visiteur courant. Les données injectées dans le
  cache d'`ApiService` passent par `seedEndpointFor`/`profileEndpoint`/
  `feedEndpoint` — clés identiques aux getters, sinon le cache ne sert pas.
- **Pas de prefetch** : le `Link` de `components/vibe/router.tsx` pose
  `prefetch={false}`, sinon chaque survol exécuterait des lectures Postgres.
- La publication des contenus programmés, effet de bord caché des GET du
  backend, est déportée dans `app/api/cron/vibe` (déclenché à la demande via
  `scripts/cron/run-tick.mjs` ; le val Val Town `cron.ts` est **désactivé** pour
  préserver le quota CU Neon) ; le backend garde sa publication paresseuse pour mobile.
- **Flux temps réel (`lib/vibe/server/api/backend/realtime.ts`)** : backoff progressif
  de scrutation (1 s → 5 s → 15 s) avec fermeture propre au bout de 5 minutes
  (`stream_end`), pause/reprise automatique côté client sur `visibilitychange`,
  purge `DELETE` throttlée à 1×/min max par instance, et indicateurs `dm_typing`
  diffusés uniquement par Redis pub/sub (jamais écrits dans Postgres).

## 8. Décisions de lint

`biome.jsonc` contient trois exceptions documentées, toutes limitées à Vibe :

- `components/vibe/vibe.css` et `apps/vibe/**` sont exclus (sortie de script ;
  sources Vite conservées comme référence, avec leur propre linter) ;
- `useExhaustiveDependencies` ne signale plus les dépendances **superflues** du
  code porté (déclencheurs volontaires), mais toujours les manquantes ;
- `useSortedKeys` est désactivé sur `lib/vibe/context/ThemeContext.tsx`, dont
  l'ordre des clés de cinq tables de réglages est l'ordre d'affichage.

## 9. Ce qui reste ouvert

- **Deux navigations superposées.** `/vibe` est monté dans le layout `(chat)` :
  la barre latérale de mAI reste visible à gauche, et Vibe rend la sienne (barre
  latérale à lui plus barre d'onglets mobile). Les deux fonctionnent, mais elles
  se répondent visuellement. Trois sorties : garder les deux (Vibe est une
  application dans l'application), masquer celle de l'hôte sur `/vibe`, ou
  intégrer les entrées de Vibe à la navigation de mAI.
- **`apps/vibe/` (la source Vite) est suivie par git**, y compris
  `src/index.css` et les migrations `lib/db/migrations/*.sql`. La régénération de
  `components/vibe/vibe.css` par `scripts/build-vibe-css.mjs` est donc
  reproductible en intégration continue : ce point, qui figurait ici comme une
  dette, est soldé. Ne pas le rouvrir en retirant la source du suivi — sans elle,
  la feuille de style générée ne peut plus être produite.
