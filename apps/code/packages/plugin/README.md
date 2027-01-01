# `@mdevs/mai-plugin`

Interfaces d’extension et chargeur d'exécution pour les plugins **mAI Code** V2 :

- `@mdevs/mai-plugin` : [API Promise des plugins](./src/README.md)
- `@mdevs/mai-plugin/effect` : [API Effect des plugins](./src/effect/README.md)
- `@mdevs/mai-plugin/rpc` : définitions portables des contrats RPC
- `@mdevs/mai-plugin/tui` : API des plugins d'interface terminal

## Empaquetage et `effect` à l'exécution

Lorsque la CLI mAI Code charge des plugins serveur ou TUI, elle résout les imports d'`effect`, des sous-chemins exportés `effect/*` et des points d'entrée `@mdevs/mai-plugin` (y compris les imports provenant de dépendances situées dans le `node_modules` d'un plugin) vers les instances de modules de l'hôte, afin que les fibres, les journaux et les analyseurs `Schema` partagent une seule copie.

- Déclarez `"effect": "^4.0.0"` en `peerDependency` (et en `devDependency` pour la vérification de types et les tests en local) plutôt qu'en dépendance d'exécution embarquée.
- N'intégrez pas `effect` aux fichiers publiés du plugin ; si vous utilisez un bundler, laissez `effect` et `effect/*` en dépendances externes. Deux copies d'`effect` ne partagent pas les mécanismes internes des fibres, des journaux ni de `Schema`.
- Les plugins et leurs dépendances `node_modules` reçoivent toujours l'instance `effect` hôte de mAI Code. Utilisez des API et des chemins de modules `effect` compatibles avec la version de mAI Code visée ; les dépendances construites sur une autre version majeure d'`effect` (comme Effect 3) ne sont pas prises en charge.
- Seuls les sous-chemins publics d'`effect` sont fournis. Un plugin qui importe l'un des modules privés `internal` d'Effect échoue au chargement, avec une erreur qui nomme le chemin.
- Le binaire compilé de mAI Code n'inclut pas les ressources Scalar et Swagger UI utilisées par les pages de documentation d'API HTTP d'Effect ; servir ces pages depuis un plugin affiche un avis à la place.
