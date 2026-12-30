# Architecture et guide d'intégration — Site Officiel (`5-site`)

Ce document décrit l'intégration technique du Site officiel mAI au sein de l'application unifiée mAI Web (l'ancien arbre autonome `apps/site/` a été supprimé).

---

## 1. Vue d'ensemble et objectifs

L'application `apps/site` était initialement une application autonome.
Elle est désormais intégrée en source unique dans la racine mAI Web selon les principes établis pour **Vibe** (`docs/2-vibe/`) :
1. **Zéro régression sur l'hôte** : l'accès à la racine `/` reste strictement dédié au chat principal mAI.
2. **Accessibilité fluide** : une entrée dédiée « Site officiel » figure dans la barre latérale (`components/chat/app-sidebar.tsx`).
3. **Isolation visuelle** : styles confinés sous `.site-root` via PostCSS dans `components/site/site.css`.
4. **Compilation unifiée** : génération CSS automatisée dans `pnpm build` et intégration dans la CI.
5. **Authentification unique transparente** : session synchronisée via le cookie de session mAI.
6. **Recherche native préservée** : recherche interactive `CommandMenu` (`Cmd+K` / `Ctrl+K`).

---

## 2. Structure des fichiers intégrés

```
app/(chat)/
├── site/                    # Pages et layouts de l'espace Site
│ ├── layout.tsx             # Layout englobant (.site-root, Header, Footer, AuthProvider)
│ ├── page.tsx               # Page d'accueil du site officiel (/site)
│ ├── account/               # Profil et gestion de compte (/site/account)
│ ├── api/                   # Console développeur (/site/api)
│ ├── changelog/             # Historique des versions (/site/changelog)
│ ├── docs/                  # Centre de documentation (/site/docs et sous-pages)
│ ├── downloads/             # Téléchargements clients Desktop / Mobile (/site/downloads)
│ ├── legal/                 # Mentions légales et CGU (/site/legal)
│ ├── models/                # Vitrine des modèles mAI (/site/models)
│ ├── news/                  # Actualités et blog (/site/news)
│ ├── pricing/               # Tarification et forfaits (/site/pricing)
│ ├── projects/              # Vitrine des projets mAI (/site/projects)
│ └── support/               # Assistance et contact (/site/support)
└── api/site/                # Routes API dédiées (modèles, newsletter, assistance...)
components/site/             # Composants UI, navigation, CommandMenu, Header, Footer
├── globals.source.css       # Feuille CSS source (compilée vers site.css)
└── styles/utilities.css     # Utilitaires importés par globals.source.css
lib/content/site/            # Actualités, changelogs et fiches modèles
lib/content/documentation/   # Documentation technique du Site
lib/site/                    # Logique métier, données de catalogue, adaptateur e-mail
public/site/                 # Ressources statiques (logos, icônes, illustrations, PDF)
scripts/
└── build-site-css.mjs       # Script PostCSS ré-ancrant les styles sous .site-root
```

---

## 3. Pipeline de compilation CSS

Le script [`scripts/build-site-css.mjs`](../../scripts/build-site-css.mjs) prend en entrée `components/site/globals.source.css` (et `components/site/styles/utilities.css`) et génère [`components/site/site.css`](../../components/site/site.css) :
- Les règles `@layer`, variables de thème et classes utilitaires sont encapsulées sous `.site-root`.
- Les sélecteurs globaux (`body`, `html`) sont réécrits en `.site-root`.
- Les `@keyframes` sont préservées pour les animations de l'interface.
- Le script est exécuté automatiquement lors du build global (`pnpm build`).

---

## 4. Routage et adaptateurs

Le fichier `components/site/router.tsx` assure la compatibilité transparente :
- `toSitePath(href)` : transforme tout chemin relatif (ex. `/models`) en chemin préfixé `/site/models`.
- `stripSiteBasePath(pathname)` : retire `/site` pour faciliter les vérifications d'état actif.
- `<Link href="...">` : remplace le composant `next/link` natif pour réécrire automatiquement les liens internes.
- `useSiteRouter()` et `useSitePathname()` : hooks adaptés au routage du site officiel.

---

## 5. Authentification et SSO

Dans `app/(chat)/site/layout.tsx` :
- La session active de l'utilisateur est récupérée côté serveur via `getMaiUser()`.
- La session est transmise à `components/site/auth-provider.tsx` via `initialToken` et `initialUser`.
- `AuthProvider` initialise son état client immédiatement sans requête réseau bloquante ni déconnexion.
- Les routes protégées comme `/site/account` utilisent cette session ; les routes publiques (`/site/models`, etc.) sont accessibles sans redirection dans `proxy.ts`.

---

## 6. Intégration continue

Le dépôt ne possède qu'**un** workflow de construction, `.github/workflows/build.yml`. Le Site est vérifié et compilé avec le reste de l'application :
- **La feuille de style** est régénérée par `node scripts/build-site-css.mjs` lors du script `build` racine.
- **Le code intégré** (`components/site/`, `lib/site/`, `app/(chat)/site/`, `app/(chat)/api/site/`) est inclus dans `tsconfig.json`, analysé par `biome.jsonc` (hors CSS source/généré) et couvert par les tests unitaires `tests/unit/site-*.test.ts`.
- **Les données éditoriales** (`lib/content/site/` et `lib/content/documentation/`) sont validées avant build par `node scripts/validate-site-news.mjs` et incluses dans le traçage de `next.config.ts`.
