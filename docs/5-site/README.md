# Site officiel mAI

Cette section documente le Site officiel intégré **directement** dans
l'application hôte, sous `/site` : vitrine des modèles et des produits,
documentation, actualités, tarifs et support. L'ancien dossier autonome
`apps/site/` (ainsi que le doublon `apps/site/public/`) a été supprimé : le
contenu vit dans `lib/content/site/` et `lib/content/documentation/`, et les
assets dans `public/site/`.

## Guides

- [INTEGRATION.md](INTEGRATION.md) — architecture du site, montage des pages, SSO,
  routes d'API
- [AGENTS.md](AGENTS.md) — les onze règles impératives du site

## Contraintes

| Contrainte | Conséquence |
| --- | --- |
| `components/site/site.css` est **généré** par `node scripts/build-site-css.mjs` | Corriger `components/site/globals.source.css`, jamais la sortie |
| Le contenu (news, changelogs, fiches modèles) vit dans `lib/content/site/` et la documentation dans `lib/content/documentation/` | Tracé par `outputFileTracingIncludes` dans `next.config.ts` |
| Tout le site vit sous `.site-root` | Aucune règle ne déborde sur le thème achromatique du chat |
| Les liens passent par `components/site/router.tsx` | Un chemin écrit à la main sort de `/site` |
| Les API vivent sous `/api/site/**` | Un composant portant `/api/**` de l'ancienne source fait un 404 |
| SSO par `AuthProvider` | Une session mAI ouverte l'est aussi sur `/site`, sans reconnexion |

Ne jamais poser `export const runtime = "nodejs"` ni
`dynamic = "force-dynamic"`, que `cacheComponents` refuse.
