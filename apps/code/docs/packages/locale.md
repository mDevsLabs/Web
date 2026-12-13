# `locale` — `@mdevs/mai-locale`

Utilitaires de locale : liste des langues, négociation `Accept-Language`,
cookie, sens d'écriture.

|             |                         |
| ----------- | ----------------------- |
| Dossier     | `packages/locale`       |
| Typecheck   | `bun run typecheck`     |
| Tests       | `bun run test`          |
| Publication | privé (`private: true`) |

## Structure

- `src/index.ts` : tout le module.
  - `LOCALES` : dix-huit codes (`en`, `zh`, `zht`, `ko`, `de`, `es`, `fr`,
    `it`, `da`, `ja`, `pl`, `ru`, `uk`, `ar`, `no`, `br`, `th`, `tr`), avec
    libellé et balise BCP 47.
  - `detectFromLanguages`, `detectFromAcceptLanguage` : négociation.
  - `localeFromCookieHeader`, `cookie`, `clearCookie` : cookie `oc_locale`.
  - `label`, `tag`, `dir` : affichage et direction (`ar` en RTL).
  - `strip`, `fromPathname`, `fix` : préfixe de langue dans un chemin.

## Commandes

```bash
bun run test
bun run typecheck
```

## Règles et pièges

- Ce paquet n'est **pas** le catalogue de traduction de mAI Code : l'interface
  de `packages/app` ne déclare que `fr` (`LOCALES = ["fr"]`).
- `LOCALE_COOKIE` vaut `oc_locale` et `LOCALE_HEADER` `x-mai-locale` : ce sont
  des noms hérités, conservés pour compatibilité. Ne pas les renommer sans
  migration.
- Une langue inconnue retombe sur `en` : jamais sur une locale choisie au
  hasard.

## Voir aussi

- [`app.md`](app.md), [`../ARBORESCENCE.md`](../ARBORESCENCE.md)
