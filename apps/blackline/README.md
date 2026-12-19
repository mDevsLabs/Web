# BlackWorld & Blackline

Deux expériences, un seul moteur TypeScript + Three.js (WebGL2, géométries et
textures procédurales, post-traitement HDR / bloom) :

- **BlackWorld** (`src/blackworld/`) : monde ouvert métropolitain de Blackowl
  (1 700 × 1 700 m, 10 secteurs/biomes, transit tram/métro/bus/camions, PNJ,
  maison, téléphone OWL-OS, quêtes et Pass mensuel).
- **Blackline Classique** : FPS solo tactique (4 modes — match à mort,
  domination, point à tenir, survie — sur 4 arènes, 8 familles d'armes).

## Local vs serveur hôte

| Donnée | Autorité |
| --- | --- |
| Progression, inventaire local, quêtes, succès | Stockage local sur l'appareil (`localStorage` + export/import JSON dans le Guide) |
| Confirmation d'âge PEGI 16 | Stockage local de l'appareil uniquement (jamais sur le compte ni en cookie) |
| Réglages (`BlacklineSettings`) | Partagés par compte sur l'hôte mAI (`/api/blackline/settings`) |
| Catalogue boutique / BlackWorld Pass | Synchronisés avec l'hôte mAI (`/api/blackline/shop`, `/api/blackline/pass`) |

Les anciens handlers autonomes `api/*.js` répondent tous **410** depuis le
retrait de la synchronisation en ligne (`lib/server/retired-service.js`).
Le code backend mort (`lib/db/`, comptes/sessions/validation serveur, script
`db:migrate`, dépendance `@neondatabase/serverless`) a été supprimé.

## Deux formes, un seul moteur

| Forme | Comment il tourne |
| --- | --- |
| Autonome | Build Vite servant `index.html`, dans `dist/` ou sur un hébergement statique |
| Intégré à mAI | Artefact statique monté par l'hôte sous `/blackline` |

Le point de montage unique est `src/entry.ts` (`mountBlackline`), exposé sur
`window.blackline` (`mount`, `unmount`). **Contrat d'instance unique** : une
seule instance active à la fois ; un second `mount()` démonte proprement la
précédente. Hors mode autonome (`data-blackline-standalone="true"`), les
options `container` et `root` sont obligatoires.

Le moteur reste **paresseux** : `import('./game.ts')` est dynamique et
`scripts/check-bundle.mjs` échoue si le moteur, React, les quêtes ou les
données ville sont préchargés avec l'interface.

## Démarrer (workspace pnpm racine)

`apps/blackline` est membre du workspace pnpm racine (`pnpm-workspace.yaml`
inclut `apps/*`) et dépend de `@mdevs/ui` (`workspace:*`). Il n'y a pas de
`pnpm-lock.yaml` propre dans `apps/blackline`. Node.js **24** et pnpm
(via Corepack).

```sh
# Depuis la racine du dépôt mDevsLabs/Web
pnpm install --frozen-lockfile
pnpm --dir apps/blackline dev
```

## Commandes

| Commande (depuis la racine avec `--dir apps/blackline`) | Action |
| --- | --- |
| `pnpm dev` / `preview` | Serveur Vite sur `0.0.0.0` |
| `pnpm build` | Build Vite **puis** contrôle `scripts/check-bundle.mjs` |
| `pnpm typecheck` | `tsc --noEmit` (strict, `src/`) |
| `pnpm test` | Tests Node (`tests/*.test.ts` et `tests/*.test.mjs`, sans GPU) |
| `pnpm check:bundle` | Budgets bruts/gzip, frontières de lazy-loading, contrat `window.blackline` |
| `pnpm export` | Archive ZIP du projet |

## Intégration dans mAI Web

- **Artéfact non versionné** : `public/blackline/` est ignoré par Git. Utiliser
  `pnpm run build:blackline` à la racine (build + `check-bundle` + ré-ancrage CSS).
- **`.blackline-root`** : `scripts/build-blackline-css.mjs` ré-ancre la feuille
  et génère `components/blackline/blackline.css` (ne jamais éditer à la main).
- **Le jeu ne touche jamais `<html>`** : classes d'état et variables CSS passent
  par `src/root.ts`.
- **Démontage obligatoire** : `window.blackline.unmount()` vide la sauvegarde
  en attente, démonte la racine React du téléphone et les overlays, arrête la
  boucle et relâche le contexte WebGL (`forceContextLoss`).
- **Écouteurs permanents volontaires** : `pagehide`, `visibilitychange` et
  `storage` dans `src/storage.ts` sont posés une seule fois pour toute la page
  hôte afin de garantir le vidage de la sauvegarde et la détection multi-onglets.

Contrats et règles détaillés : [`docs/6-blackline/`](../../docs/6-blackline/README.md)
et les tests hôte `tests/unit/blackline-*.test.ts`.
