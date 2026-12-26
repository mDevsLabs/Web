# Guide du paquet `plugin`

- Le SDK serveur existe en deux versions : Effect et Promise. `src/tui/` contient le SDK de la TUI.
- Dans la version Effect, chaque domaine doit étendre l'interface correspondante du client d'API Effect, issue de `@mdevs/mai-client/effect/api`.
- Ne redéfinissez pas les fonctions qui existent déjà sur l'interface du client d'API Effect.
- Les domaines de plugins n'ajoutent que les fonctions supplémentaires qui ont un sens dans le contexte d'un plugin.
- Les artefacts de création d'interface ne sont jamais chargés par le serveur ni par la TUI : `runtime-modules.ts` ignore `gui/` et `gui-experimental/` pour que le bundle de la CLI ne grossisse pas.
