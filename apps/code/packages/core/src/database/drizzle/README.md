# Adaptateur Effect Drizzle pour SQLite

Ce sous-dossier est un fork de Drizzle ORM, dérivé du projet amont et adapté pour exécuter les constructeurs de requêtes SQLite sur le `SqlClient` générique d'Effect. C'est du code source maintenu, pas une sortie générée.

## Provenance

L'implémentation est dérivée du pilote et de la session Effect SQLite de Drizzle ORM, des constructeurs de requêtes Effect pour SQLite et des utilitaires partagés de construction de requêtes. Les familles de sources amont correspondantes sont `drizzle-orm/src/effect-sqlite`, `drizzle-orm/src/sqlite-core` et `drizzle-orm/src/utils.ts`.

La révision amont exacte copiée à l'origine dans ce dépôt est inconnue. La version de `drizzle-orm` actuellement épinglée est une dépendance de compatibilité, pas la preuve de l'origine de la copie.

## Frontière locale

Le point d'entrée local pris en charge est `@mdevs/mai-core/database/drizzle`, exposé sous l'espace de noms `EffectDrizzleSqlite`. Le service de base de données de MaiCode utilise cette façade depuis `database/database.ts`.

Les principales adaptations locales comprennent :

- un pilote indépendant de l'environnement d'exécution, sur le `SqlClient` générique d'Effect ;
- des utilitaires locaux de correspondance et d'inspection à l'exécution ;
- la suppression du traçage des instructions sous la frontière des opérations de base de données ;
- des transactions et des points de sauvegarde SQLite explicites ;
- la délégation des transactions natives pour le SQLite des Durable Objects ;
- des annotations de variance volontaires sur les constructeurs de requêtes.

Préservez ces adaptations lorsque vous comparez ou synchronisez le code amont. Les tests de non-régression ciblés se trouvent dans `test/database-drizzle.test.ts` et `test/sqlite-workerd.test.ts`.
