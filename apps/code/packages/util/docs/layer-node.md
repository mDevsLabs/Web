# Graphes de couches

`LayerNode` décrit un câblage remplaçable pour des couches (`Layer`) Effect ordinaires. Les déclarations et la compilation n'acquièrent aucune ressource. Effect gère toujours l'acquisition, la mémoïsation, les portées et la finalisation.

Trois valeurs se composent :

- Un **nœud** (`Node`) est une déclaration remplaçable avec un contrat fixe de sortie, d'erreur et d'étiquette. `make` fournit son implémentation par défaut ; `unbound` laisse à l'appelant le soin de la fournir.
- Un **graphe** (`Graph`) est un nœud ou un `group` ordonné de graphes. Le groupement expose les racines choisies, pas leurs dépendances transitives. Les groupes ne peuvent pas être remplacés.
- Un **remplacement** (`Replacement`) est une instruction vérifiée créée par `node.replace(...)` ou `node.mock(...)`. Les tableaux de remplacements peuvent être stockés et concaténés sans perdre leurs vérifications.

```ts
import { Context, Effect, Layer } from "effect"
import { LayerNode } from "@mdevs/mai-util/effect/layer-node"

class Database extends Context.Service<Database, { readonly name: string }>()("example/Database") {}
class Users extends Context.Service<Users, { readonly name: string }>()("example/Users") {}

const tags = LayerNode.tags({ global: [], location: ["global"] })
const global = tags.make("global")
const location = tags.make("location")

const database = global({
  service: Database,
  layer: Layer.succeed(Database, { name: "live" }),
  deps: [],
})
const users = location({
  service: Users,
  layer: Layer.effect(
    Users,
    Effect.map(Database, (db) => ({ name: db.name })),
  ),
  deps: [database],
})

const replacements: LayerNode.Replacements = [database.mock({ name: "test" })]

const layer = LayerNode.compile(LayerNode.group([database, users]), {
  replacements,
  shared: tags.values.global,
})
// Layer<Database | Users> : les deux racines choisies restent disponibles.
```

## Substitution

Les remplacements visent la déclaration exacte, pas son nom affiché ni sa clé de service. Deux nœuds déclarés indépendamment peuvent fournir le même service dans des branches différentes sans capter les surcharges l'un de l'autre.

Gardez la déclaration d'origine comme cible lorsque vous configurez une valeur par défaut :

```ts
const replacements = [Database.node.replace(Database.configured(options.database)), ...profile.replacements]
```

Le remplacement peut être une couche fermée ou un autre nœud. Il doit fournir toutes les sorties de la source, peut en fournir d'autres, ne doit pas introduire de nouvelles erreurs et doit conserver l'étiquette de la source. Une couche ouverte doit d'abord être câblée dans un nœud. Remplacer un nœud élague ses dépendances d'origine ; le remplacer par un autre nœud utilise les dépendances de ce dernier.

Les règles sont les suivantes :

- Le dernier remplacement d'une même source l'emporte, avant tout parcours.
- Les remplacements s'appliquent aussi dans les graphes de dépendances des remplacements et à travers les chaînes de remplacements.
- Remplacer un nœud par lui-même ne change rien.
- Les remplacements inatteignables n'acquièrent aucune ressource et leurs graphes ne sont pas parcourus.
- Les nœuds non liés et les cycles du graphe effectif font échouer la compilation.

Le contrat d'un nœud est invariant. On ne peut ni l'élargir ni le restreindre pour autoriser un remplacement qui violerait un autre usage de la déclaration d'origine. Un graphe peut oublier des sorties comme une couche ordinaire, mais ne peut pas servir de poignée de remplacement affaiblie.

Choix et composition diffèrent : `group([a, b])` fournit les deux racines, tandis que `group([condition ? a : b])` ne promet que les sorties communes aux deux options. La même règle vaut pour les couches d'implémentation conditionnelles. Utilisez des tuples pour les racines connues ; un tableau dynamique peut être vide et ne garantit donc aucune sortie de service. Chaque option d'un remplacement conditionnel doit respecter le contrat de la source.

## Décoration

Utilisez `mapLayer` pour décorer une implémentation par défaut sans dupliquer ni inspecter ses dépendances :

```ts
const observed = database.mapLayer((layer) => layer.pipe(Layer.tap(() => Effect.logDebug("database ready"))))
const replacements = [database.replace(observed)]
```

La fonction de rappel est paramétrique vis-à-vis des besoins de la couche : elle doit préserver le câblage déclaré et le contrat de service et d'erreur. `mapLayer` renvoie un nouveau nœud ; il ne modifie pas l'original et ne le surcharge pas automatiquement. Seuls les nœuds implémentés proposent cette opération, pas les emplacements non liés ni les groupes.

## Durées de vie

Sans `shared`, la compilation utilise partout la table de mémoïsation englobante d'Effect. Avec `shared: tag`, les nœuds correspondants et leurs sous-graphes de dépendances utilisent cette table ; le reste du câblage utilise une table neuve par construction. Les dépendances d'un service partagé doivent vivre au moins aussi longtemps que lui, y compris les utilitaires sans étiquette. Les éléments globaux de l'application restent ainsi partagés tandis que chaque Location est isolée, sans exposer de graphes incomplets ni perdre de sorties racines partagées.

La table englobante reste active pendant la construction : une `LayerMap` paresseuse capture donc l'ascendance partagée et non le cache privé d'une Location. Le choix du cache est une métadonnée interne, pas une sortie de service supplémentaire de chaque dépendance.

L'identité native des couches contrôle toujours l'acquisition dans chaque table. Utilisez une couche d'implémentation distincte pour des définitions câblées différemment ; la compilation rejette des câblages contradictoires d'une même couche dans le domaine de mémoïsation d'un graphe. Le câblage compilé est mémoïsé une fois par construction et par domaine : un graphe de dépendances partagé n'est donc pas développé en arbre à l'acquisition. Les identités d'origine des couches déterminent toujours le partage des services entre des constructions compilées séparément. Une implémentation explicitement neuve renouvelle son acquisition à la construction de son câblage.

Les groupes préservent l'ordre de démarrage des racines et s'associent de façon transparente. Les dépendances d'un nœud sont construites en parallèle par le `Layer.provide` natif. Les actions de démarrage nommées et les références de contexte sont prises en charge même lorsque leur type de service en sortie requis est `never`.

## Migration

| Ancienne API                                           | API actuelle                                    |
| ------------------------------------------------------ | ----------------------------------------------- |
| `[source, replacement]`                                | `source.replace(replacement)`                   |
| `compile(graph, replacements)`                         | `compile(graph, { replacements })`              |
| `hoist`, compiler les deux moitiés, `fresh`, `provide` | `compile(graph, { replacements, shared: tag })` |
| Copier un nœud et écraser `implementation`             | `node.mapLayer(transform)`                      |
| Paramètre générique racine `Node<A, E, any>`           | `Graph<A, E>`                                   |

Une application peut placer en tête une liaison par défaut et ajouter à la suite les surcharges de l'appelant, au lieu d'inspecter le graphe d'origine avec `hasUnbound`. Les valeurs par défaut inutilisées sont élaguées, et celles introduites comme dépendances par une surcharge sont trouvées naturellement.

Le code qui reconstruisait une source de remplacement par son nom doit conserver la déclaration d'origine. Les champs de représentation du compilateur ne sont plus publics.

`PersistentPty.configured(options)` renvoie désormais un nœud câblé, comme les autres fabriques de configuration de Core. `PersistentPty.layer` reste la couche brute par défaut.

## Vérification

Lancez `bun run typecheck:dist` dans `packages/util` pour construire le paquet et exécuter les mêmes tests de contrats positifs et négatifs sur les déclarations émises. Les consommateurs du paquet bénéficient ainsi de la même inférence et des mêmes vérifications de remplacement que les appelants qui importent les sources.
