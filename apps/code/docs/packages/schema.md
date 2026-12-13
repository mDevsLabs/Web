# `schema` — `@mdevs/mai-schema`

Contrats wire et stockage, sûrs côté navigateur. Source unique des noms
d'entités et d'événements partagés par le protocole, le serveur, le moteur et
le SDK généré.

|                |                                                |
| -------------- | ---------------------------------------------- |
| Dossier        | `packages/schema`                              |
| Typecheck      | `bun run typecheck` (`bun check`)              |
| Tests          | `bun run test`                                 |
| Règles locales | [`AGENTS.md`](../../packages/schema/AGENTS.md) |

## Structure

Un module par domaine : `session.ts`, `session-message.ts`, `session-event.ts`,
`permission.ts`, `tool.ts`, `event.ts`, `model.ts`, `provider.ts`, `mcp.ts`,
`plugin.ts`, `location.ts`, `workspace.ts`, `worktree.ts`, `vcs.ts`,
`file-diff.ts`, `token-usage.ts`, `usage-limits.ts`, `money.ts`, `goal.ts`…
Plus `src/config/` (schéma de configuration) et `src/v1/` (contrats hérités).

## Points d'entrée

- `@mdevs/mai-schema` : le tonneau des contrats courants.
- `@mdevs/mai-schema/<domaine>` : import direct d'un contrat.
- `src/v1/` : contrats `V1`, conservés pour compatibilité ; le code courant ne
  doit pas en dépendre.

## Commandes

```bash
bun run build        # ../script/src/build-cli.ts (partagé)
bun run pack
bun run test
bun run typecheck
```

## Règles et pièges

- La direction des dépendances est `schema ← protocol ← server` : ne jamais
  importer un service ou un runtime depuis ce paquet.
- Les contrats sont **en lecture seule** par défaut ; pas de
  `Schema.mutable(...)` pour aller plus vite.
- Champs optionnels : utiliser l'aide `optional(...)` du paquet pour que les
  objets encodés omettent les clés `undefined`.
- Ne pas renommer un contrat public sans décision de compatibilité : les
  identifiants (`Model.Ref`, `Agent.Color`) sont stables et uniques.
- `Schema.Any` est proscrit dans les contrats courants ; `Schema.Json` ou
  `Schema.Unknown` selon le besoin.

## Voir aussi

- [`../PRODUIT.md`](../PRODUIT.md), [`protocol.md`](protocol.md),
  [`../ARBORESCENCE.md`](../ARBORESCENCE.md)
