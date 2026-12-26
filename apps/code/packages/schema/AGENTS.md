# Guide du paquet `schema`

`@mdevs/mai-schema` contient les contrats de transport et de stockage, utilisables dans un navigateur, partagés par le protocole, le serveur, Core et les SDK générés. Gardez le comportement d'exécution, les couches de services, les effets de bord et les détails propres à l'hôte dans le paquet métier qui les possède.

## Frontière du paquet

- Préservez le sens des dépendances : `@mdevs/mai-schema <- @mdevs/mai-protocol <- @mdevs/mai-server`.
- Les valeurs de schéma doivent être des définitions de contrats sérialisables, pas des implémentations de services ni des registres d'exécution.
- Un domaine peut garder ici un contrat de transport public minimal quand la génération du SDK l'exige, mais ne déplacez pas tout le modèle d'exécution dans Schema au seul motif qu'un événement est public. `plugin.updated` en est l'exemple actuel : Schema peut posséder la charge utile minimale utilisable dans un navigateur, tandis que le comportement du plugin reste en dehors.
- Le point d'export racine expose les contrats métier canoniques actuels. Les modules d'événements spécialisés, les manifestes, les modules d'infrastructure et les contrats V1 passent par des points d'entrée directs au lieu de devenir des exports racine de premier plan.

## Contrats actuels et V1

- Les contrats actuels ne portent pas de version : utilisez des noms comme `Session`, `Permission`, `Question` et des identifiants comme `Permission.Request`.
- Les contrats historiques conservés pour la compatibilité, la persistance ou la migration portent explicitement `V1` : `SessionV1`, `PermissionV1` et des identifiants comme `PermissionV1.Request`.
- Ne gardez pas `V2` comme nom permanent de l'architecture de remplacement. Retirez `V2` des espaces de noms, marques et identifiants actuels à mesure que les contrats sont normalisés.
- Les contrats V1 conservés se trouvent dans `src/v1/`. Le code nouveau ou actuel ne doit pas dépendre de ce sous-dossier.
- La coexistence avec V1 est temporaire. Ne conservez des points d'entrée de compatibilité que là où la migration l'exige, et supprimez le sous-dossier V1 quand l'ancien environnement d'exécution sera retiré.
- `@mdevs/mai-protocol` et `@mdevs/mai-sdk` exposent les surfaces `/api/...` actuelles.

## Événements

- Classez chaque définition d'événement selon son rôle dans le protocole avant de l'ajouter à un manifeste public : `current`, `shared transitional` ou `V1-only`.
- Qu'un événement soit émis par V1 ne suffit pas pour l'inclure dans Protocol ou dans le SDK.
- Gardez les événements clairement propres à V1, comme `message.updated` et `message.part.*`, hors de la surface d'événements actuelle de Protocol et du SDK, sauf besoin documenté d'un client actuel.
- Ne laissez les événements de compatibilité accessibles qu'à la surface de compatibilité existante de l'application, de la TUI et de la CLI, tant qu'ils restent nécessaires.
- Préservez une seule définition canonique par événement. Ne dupliquez pas de définitions pour faciliter la génération.

## Forme des modules

- Utilisez une seule valeur exportée canonique par contrat. Évitez les alias de passerelle comme `PluginID`, `PluginEvent`, `PtyInfo` et `PtyEvent`.
- Préférez importer l'espace de noms du module de schéma et lire ses membres canoniques, par exemple `Plugin.ID` ou `Question.Info`.
- Core peut combiner les contrats de Schema avec un comportement d'exécution dans une façade métier volontaire, mais celle-ci doit réexporter exactement la valeur canonique de Schema. Ne créez pas de seconde identité de schéma.
- Utilisez des exports de premier niveau à plat et le motif de projection par espace de noms du paquet, par exemple `export * as SessionMessage from "./session-message"`.
- Ne gardez des modules d'identifiants autonomes que s'ils évitent de vrais cycles ou des dépendances lourdes. En l'absence de cycle, intégrez les identifiants à usage unique au module du contrat qui les possède.

## Réexports publics

- Les paquets publics terminaux réexportent les espaces de noms métier canoniques utilisés par leurs API, pour que les consommateurs n'installent et ne versionnent qu'un paquet. Limitez la liste à ce qui est atteignable par l'API publique au lieu de reproduire la racine de Schema.
- Réexportez directement depuis `@mdevs/mai-schema/<domain>` et préservez exactement les valeurs et types canoniques. N'enveloppez pas les schémas, ne dupliquez pas les définitions et ne faites pas transiter les exports par un autre paquet de façade.
- Les paquets internes importent les contrats directement depuis leur propriétaire canonique dans Schema. N'importez une façade métier de Core que si son comportement d'exécution est nécessaire.
- Résolvez les collisions de noms en gardant l'espace de noms métier et en qualifiant ses membres, comme `Session.Info` et `Agent.Info`. N'introduisez pas d'alias tels que `SessionSchema`, `AgentSchema` ou `ModelSchema`.

## Nommage

- Les valeurs de schéma exportées et les objets d'espace de noms utilisent `PascalCase`.
- Les fonctions et combinateurs de construction de schémas utilisent `camelCase`.
- Le combinateur de méthodes statiques du paquet est `statics(...)`.
- Gardez des noms de valeurs de schéma descriptifs, comme `PositiveInt`, `NonNegativeInt`, `AbsolutePath`, `RelativePath` et `DateTimeUtcFromMillis`.

## Champs facultatifs et valeurs par défaut

- Utilisez l'utilitaire `optional(...)` du paquet pour les propriétés d'objet facultatives, y compris dans les structures imbriquées et les charges utiles d'événements, afin que les objets encodés omettent les clés `undefined`.
- N'utilisez `Schema.optional(...)` brut que si la conservation d'`undefined` comme propriété explicitement encodée est volontaire et documentée.
- Les valeurs par défaut de confort pour l'extérieur ne s'appliquent normalement qu'au décodage, avec `Schema.withDecodingDefault(...)`.
- N'ajoutez des valeurs par défaut de constructeur que si la valeur métier elle-même exige une normalisation à la construction.

## Types publics

- Les enregistrements publics `Schema.Struct` utilisent des interfaces de même nom :

  ```ts
  export interface Info extends Schema.Schema.Type<typeof Info> {}
  export const Info = Schema.Struct({ ... })
  ```

- Utilisez des alias de types pour les unions, les scalaires, les tableaux, les scalaires marqués et les types utilitaires de charges utiles d'événements.
- Les ensembles fermés et documentés de chaînes utilisent `Schema.Literals(...)`. Si n'importe quelle chaîne est valide, documentez le champ comme libre au lieu de lister un ensemble fermé.

## Mutabilité

- Les contrats publics de Schema sont en lecture seule par défaut.
- N'utilisez pas `Schema.mutable(...)` dans les contrats publics par commodité d'exécution.
- Le code d'exécution qui doit modifier une valeur le déclare à la frontière avec `Types.DeepMutable`, un type de brouillon dédié ou une autre API explicitement mutable.

## Valeurs inconnues

- Les contrats publics actuels évitent `Schema.Any`.
- Utilisez `Schema.Json` pour les valeurs qui doivent être sérialisables en JSON.
- Utilisez `Schema.Unknown` pour les valeurs réellement opaques que le consommateur doit affiner.
- Ne gardez `Schema.Any` qu'à une frontière de compatibilité explicitement non sûre, avec une raison documentée.

## Identifiants

- Les constructeurs d'identifiants actuels exposent `create()`.
- Les constructeurs orientés comme `ascending()` ou `descending()` ne subsistent que si l'ordre fait partie du contrat public ou si la compatibilité exige l'ancienne méthode.
- Les nouveaux schémas d'identifiants générés doivent valider exactement le préfixe qu'ils émettent, tiret bas compris.
- Ne durcissez pas les anciens validateurs d'identifiants permissifs sans décision explicite de compatibilité et de migration ; des appelants et des tests peuvent dépendre d'identifiants non canoniques acceptés.
- Les schémas publics exportés et réutilisables reçoivent des identifiants stables et qualifiés par domaine, comme `Model.Ref` ou `Agent.Color`.
- Les identifiants et marques de schémas publics doivent être uniques et stables. Les schémas imbriqués privés à usage unique peuvent rester anonymes.

## Tests des changements de contrats

- Ajoutez des tests ciblés quand vous changez le comportement d'un contrat ou la surface générée.
- Vérifiez que les propriétés facultatives omettent `undefined`, qu'aucun `Schema.Any` ne s'est glissé dans un contrat actuel, que les identifiants publics sont stables et uniques, que façade et schéma ont exactement la même identité, et que les manifestes actuels de Protocol excluent les événements propres à V1.
