# Vibe — source autonome

Vibe est l'application sociale de mAI : fil d'actualité (Pour Vous, Abonnements,
Tendances), publications et commentaires, exploration, profils, messagerie privée
et de groupe, notifications, Stories, livres collaboratifs, statistiques et le
studio IA. Ce dossier contient la **version autonome** (SPA React/Vite) ainsi
que la feuille de style CSS et les migrations SQL historiques.

Elle est portée dans mAI Web sous `/vibe`. Ce dossier n'est **pas** compilé
par `pnpm build` à la racine — et une modification ici n'actualise pas le port :
le port est **généré** depuis certaines de ces sources (voir plus bas).

## Démarrer

`apps/vibe` est membre du workspace pnpm racine (`pnpm-workspace.yaml` :
`packages/*`, `apps/*`, `apps/code/packages/*`) et partage le lockfile unique
`pnpm-lock.yaml` à la racine du dépôt (Node.js `^24.22.3` via le `.nvmrc`
racine, pnpm `10.34.10`). La CI lance `pnpm install --frozen-lockfile` à la
racine puis compile Vibe (`pnpm --dir apps/vibe run build`).

```sh
# Depuis la racine du dépôt
pnpm install
pnpm --dir apps/vibe run dev
```

Le serveur Vite écoute sur le port **3000** en `strictPort` et mandate `/api`,
`/v1` et `/vibe` vers `VITE_DEV_PROXY_TARGET` (`http://127.0.0.1:3001` par défaut).

## Commandes

| Commande | Action |
| --- | --- |
| `pnpm dev` / `preview` | SPA Vite |
| `pnpm build` | `tsc -b` puis `vite build` |
| `pnpm lint` | oxlint (ce dossier est exclu de Biome) |
| `pnpm migrate` | Migrations SQL via `node scripts/migrate.js` |

## Organisation

```
src/        App.tsx (routeur et coque), pages/, components/, context/, hooks/,
            services/, algorithms/, data/, types/, index.css
lib/db/     migrations/ (SQL)
lib/tools/  les modules d'outils IA de mAI dans Vibe
public/     PWA (sw.js, manifeste)
```

## Backend et données

Le backend de Vibe vit côté Next.js dans `lib/vibe/server/api/backend/`, monté par
`lib/vibe/server/api/local-app.ts` et exposé sous `/api/vibe/**` sur **Neon Postgres uniquement**.

## Le port, côté hôte

| Sortie générée — ne jamais éditer | Source | Script |
| --- | --- | --- |
| `components/vibe/vibe.css` | `src/index.css` | `node scripts/build-vibe-css.mjs` |
| `app/(chat)/vibe/**/page.tsx` | table `ROUTES` du script | `node scripts/build-vibe-routes.mjs` |

Guides : [docs/2-vibe/](../../docs/2-vibe/README.md) et
[le contrat du port](../../components/vibe/README.md).
