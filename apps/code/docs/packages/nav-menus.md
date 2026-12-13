# `nav-menus` — `@mdevs/mai-nav-menus`

Menus de navigation : marque et styles partagés.

|             |                         |
| ----------- | ----------------------- |
| Dossier     | `packages/nav-menus`    |
| Typecheck   | `bun run typecheck`     |
| Tests       | `bun run test`          |
| Publication | privé (`private: true`) |

## Structure

- `src/brand.ts` : marque et libellés.
- `src/index.ts` : entrée du paquet.
- `src/nav-menus.css` : styles des menus.
- `script/brand.ts` : génération ou vérification de la marque
  (`bun run brand`).

## Commandes

```bash
bun run test
bun run typecheck
bun run brand
```

## Règles et pièges

- Les styles vivent dans le fichier CSS du paquet : ne pas les recopier dans un
  composant.
- `bun run brand` est la source de la marque : une modification à la main peut
  être écrasée à la prochaine exécution.
- Le paquet est privé : il ne fait pas partie du SDK.

## Voir aussi

- [`ui.md`](ui.md), [`../ARBORESCENCE.md`](../ARBORESCENCE.md)
