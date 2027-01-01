# Plans d'architecture et d'allègement (audit du 28 décembre 2026)

Ce document regroupe les plans chiffrés demandés sans suppression risquée ni
fusion massive : **NET-04**, **NET-07**, **NET-08**, **NET-09**, **NET-18**,
**NET-20** et **NET-21**.

---

## 1. NET-04 — Conversion des GIF animés vers WebM/MP4 (bloqué : `ffmpeg` absent)

- **Périmètre** : 10 GIF `public/quizzly/may-*-2.0.gif` (~31,7 Mio) + 5 GIF
  `public/may/may-*.gif` (~7,5 Mio) = ~39 Mio.
- **Blocage constaté** : `ffmpeg`, `ffprobe` et `cwebp` ne sont pas installés
  dans l'environnement courant ; aucune conversion fictive n'a été effectuée.
- **Plan de réalisation (poste ou CI avec `ffmpeg`)** :
  1. Convertir chaque GIF en WebM VP9 (`-c:v libvpx-vp9 -crf 32 -b:v 0 -an`)
     et MP4 H.264 de secours (`-movflags faststart -pix_fmt yuv420p -an`).
     Gain attendu : **−28 à −34 Mio** (~80–85 %).
  2. Adapter `lib/quizzly/quizzy-media.ts` et les avatars May pour rendre
     `<video autoPlay muted loop playsInline poster="/may/avatar-192.webp">`
     avec respect de `prefers-reduced-motion` et du mode économie (`economy`).
  3. Ajouter des redirections 301 (Q1) ou conserver un repli selon la décision
     de Mathias.

---

## 2. NET-07 / CFG-15 — Retirer `packages/{icons,ui}/{dist,catalog}/` du Git

- **Constat chiffré** :
  - `packages/icons/dist/` : **7 953 fichiers / 5,55 Mio**
  - `packages/ui/dist/` : **4 629 fichiers / 3,98 Mio**
  - `packages/icons/catalog/` : **50 fichiers / 2,19 Mio**
  - `packages/ui/catalog/` : **1 450 fichiers / 11,32 Mio**
  - Total visé : **14 082 à 17 032 fichiers / ~23 Mio** selon périmètre exact
    (`dist/` + `catalog/`).
- **Blocage technique vérifié** :
  1. `package.json` `scripts.build` ne reconstruit **ni** `packages/icons`
     **ni** `packages/ui` avant `node scripts/build-next.mjs`.
  2. `.github/workflows/build.yml` (`quality`, `deploy-vercel`) n'appelle
     `scripts/build-mdevs-packages.mjs` que dans `publish-npm` (lignes ~1190+).
  3. `vercel.json` laisse le build par défaut (`pnpm run build`), donc `next build`
     consomme directement `./dist/*` via `exports` de `@mdevs/icons` et `@mdevs/ui`.
  4. Le build complet local `next build` depuis un état sans `dist/` est interdit
     par `AGENTS.md` (§ Interdits) et n'a donc pas été exécuté.
- **Plan étagé (décision Q2)** :
  1. Ajouter `pnpm run build:packages` (`node scripts/build-mdevs-packages.mjs packages/icons && node scripts/build-mdevs-packages.mjs packages/ui`) en tête de `scripts.build`, de `quality` (avant `pnpm --dir apps/vibe run build`) et de `publish-npm`.
  2. Vérifier en CI (PR dédiée) qu'un build vierge sans `dist/`/`catalog/` réussit (Next + Vibe + Desktop + `pnpm pack --dry-run` sur `@mdevs/icons` et `@mdevs/ui`).
  3. Ajouter `packages/*/dist/` et `packages/*/catalog/` à `.gitignore`, puis `git rm -r --cached` dans un commit unique facilement revertable.
  4. Gain attendu : **−14 082 fichiers suivis, −23,04 Mio**, zéro diff généré parasite.

---

## 3. NET-08 — Curriculum Quizzly et manifests générés

- **Constat réel** :
  - `lib/quizzly/curriculum/` : **720 fichiers JSON, 70,27 Mio, 0 doublon exact (SHA-256)**.
  - `lib/quizzly/curriculum-manifest.generated.json` : **4,6 Mio**.
  - `lib/quizzly/syntheses-manifest.generated.json` : **1,3 Mio**.
  - Total fichiers `*generated*` hors `node_modules` : **13 fichiers / 6,03 Mio**.
  - Note : `lib/quizzly/load.ts` importe déjà `quizzlyCurriculumChapter` et `quizzlyCurriculumQuiz` (migration vers base PostgreSQL amorcée via `scripts/sync-quizzly-curriculum-db.ts` !).
- **Plan chiffré en 3 étapes** :
  1. **Étape 1 (faible risque, gain cold-start)** : compresser/minifier les JSON en `gzip` pour un stockage objet/CDN versionné (`curriculum/<hash>/...json.gz`, ~**−55 à −60 Mio** sur le transfert et le dépôt ; ratio JSON français ~80–85 %).
  2. **Étape 2 (déport hors bundle serveur)** : finaliser la bascule de `lib/quizzly/load.ts` sur la base PostgreSQL déjà synchronisable via `scripts/sync-quizzly-curriculum-db.ts` (ou CDN versionné + cache mémoire borné) et retirer `./lib/quizzly/curriculum/**` du `outputFileTracingIncludes` serveur.
  3. **Étape 3 (dépôt Git)** : sortir `lib/quizzly/curriculum/` du Git uniquement après sauvegarde immuable + script de fetch vérifié par checksum. Risque principal : perte du fonctionnement hors-ligne local sans seed/cache.

---

## 4. NET-09 — Surface publique de `packages/ui`

- **Inventaire exact mesuré** :
  - `packages/ui/src/components/` : **108 dossiers domaine** (**0 importé par la racine**, **0 importé par `apps/`**).
  - `packages/ui/src/primitives/` : **133 fichiers**.
  - Imports racine (`@mdevs/ui`) : **18 sous-chemins** (`(root)` ×20, `button` ×15, `input` ×8, `badge` ×7, `alert` ×6, `dialog` ×5, `select` ×4, `textarea`/`theme-provider`/`toast-provider`/`switch` ×3, `icon-button`/`drawer`/`empty-state`/`checkbox`/`separator`/`spinner`/`confirm-dialog` ×1).
  - Imports `apps/` : **6 sous-chemins** (`dialog` ×2, `toast-provider`/`button`/`confirm-dialog`/`input`/`theme-provider` ×1).
  - Imports `@mdevs/icons` racine : **453 imports**.
- **Plan selon décision Q3** :
  - **Option A (défaut, publication npm maintenue)** : conserver les 108 composants domaine comme API publique documentée et appliquer d'abord NET-07 (retrait `dist/`/`catalog/` : **−15 Mio**).
  - **Option B (pas d'objectif npm)** : archiver/supprimer les 108 composants domaine en 3 lots revertables (commerce/ERP, RH/finance, dev/ops), puis régénérer `exports` dans `packages/ui/package.json`. Gain estimé : **−1 400 fichiers source**.

---

## 5. NET-18 — Découpage des gros fichiers & allègement d'`AGENTS.md`

- **Convention de casse** ajoutée dans [`docs/README.md`](../README.md).
- **`components/agent/agent-shell.tsx`** : déjà réduit à **984 lignes** (contre
  1 999 dans l'audit) ; plan de découpage complémentaire en 4 modules (barre de
  titre/actions, état/hooks de run, zone de messages, panneau latéral/tiroir)
  dans une PR dédiée couverte par tests Playwright. Aucun renommage en masse
  effectué.
- **`AGENTS.md`** (**867 lignes**) : déplacer les sections de référence détaillées (§ 7.1 notifications, § 7.2 mAI Search, § 8.1–8.6 intégrations, § 10–11 opérations) vers des fichiers liés dans `docs/1-web/` pour ramener le contexte permanent sous ~250 lignes sans perte d'instructions.

---

## 6. NET-20 — Unification Vibe hôte vs standalone

- **Mesure réelle** : **113 paires** de fichiers de même nom de base entre `components/vibe` + `lib/vibe` et `apps/vibe/src/`, similarité moyenne `quick_ratio` = **0,870** (contre 0,62–0,65 dans l'audit).
- **Extractions sans risque effectuées dans ce lot** :
  1. `apps/vibe/src/algorithms/format.ts` → réexporte désormais `lib/vibe/algorithms/format.ts` (100 % pur, identique).
  2. `apps/vibe/src/algorithms/feedFilter.ts` → réexporte désormais `lib/vibe/algorithms/feedFilter.ts` (100 % pur, identique).
  - Restent **111 paires** à traiter (gain immédiat : −2 doublons de logique, couvert par `tests/unit/vibe-shared-algorithms.test.ts`).
- **Plan chiffré en 4 phases (décision Q9)** :
  1. **Phase 1 (logique pure, ~20 fichiers)** : `algorithms/*`, types et validateurs vers `packages/vibe-shared/` (ou réexports directs depuis `lib/vibe/`). Risque faible.
  2. **Phase 2 (hooks autonomes, ~15 fichiers)** : `useNetworkStatus`, `useSpeechRecognition`, `usePostViewTracking`, `draftCookie`, `draftSync` en injectant le routeur et le client API par contexte.
  3. **Phase 3 (composants UI, ~55 fichiers)** : injection de `<Link>` / `toPath` / `theme` via un `VibePlatformProvider` commun (élimine la divergence `router.tsx`).
  4. **Phase 4 (pages, ~23 fichiers)** : unification ou retrait de la SPA standalone `apps/vibe` si elle ne sert plus qu'à générer `vibe.css` / Capacitor. Gain maintenance : **−1,8 Mo de duplication** et 1 seul correctif par bug.

---

## 7. NET-21 — Convergence des 3 design systems

- **Mesure réelle** :
  - `components/ui/` (Radix, hôte Web React) : **30 fichiers**.
  - `packages/ui/src/primitives/` (React `@mdevs/ui` publié) : **133 fichiers**.
  - `apps/code/packages/ui/src/` (SolidJS `@mdevs/mai-ui`) : **1 641 fichiers**.
- **Références par surface** :
  - Web React (`app/`, `components/`) : `app/globals.css` (tokens CSS v4) + `components/ui/` + sous-ensemble de `@mdevs/ui/primitives/*` (18 sous-chemins).
  - Paquet publié React : `packages/ui/` (`@mdevs/ui`).
  - CLI/GUI SolidJS : `apps/code/packages/ui/` (`@mdevs/mai-ui`) — ne peut pas partager de code JSX/runtime avec React.
- **Ce qui peut être partagé (et coût)** :
  1. **Tokens (source unique CSS/JSON)** : extraire les 4 accents sémantiques (`--success`, `--warning`, `--info`, `--destructive`) et les échelles d'espacement/rayon vers un `tokens.css` partagé (coût : 0,5 j, zéro régression visuelle si généré par diff).
  2. **Icônes** : `@mdevs/icons` est déjà utilisé 453 fois à la racine ; terminer la migration des icônes mortes/doublons de `components/chat/icons.tsx` (coût : 0,5 j).
  3. **Implémentations React vs Solid** : **ne pas fusionner** ; aligner uniquement la spécification (variantes, tailles, a11y).
