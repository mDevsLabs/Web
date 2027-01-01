# Plan de mise en œuvre du système de plugins V2

## État

Ce document décrit la conception cible convenue pour le système de plugins V2. C'est un plan de mise en œuvre, pas la documentation de l'API actuelle.

## Objectifs

- Les plugins internes et externes utilisent la même API publique.
- Les plugins Effect importent `@mdevs/mai-plugin/effect`, pas `@mdevs/mai-core`.
- Les valeurs métier publiques utilisent les types générés de `@mdevs/mai-sdk`.
- Core peut conserver des identifiants marqués, des schémas Effect décodés et des types de services internes.
- Les plugins peuvent enregistrer de façon impérative, à l'initialisation, des transformations de domaine rejouables et des hooks d'exécution.
- Les enregistrements ont une portée, sont ordonnés, retirables et libérables indépendamment.
- Les sources dynamiques comme models.dev, les fichiers de configuration et les répertoires de compétences peuvent reconstruire un domaine sans recharger toute la Location.
- La première mise en œuvre couvre l'API Effect. Une API Promise sera conçue ensuite, comme enveloppe des mêmes capacités.

## Modèle d'écriture

L'effet d'initialisation d'un plugin reçoit `PluginHost` et enregistre de façon impérative des transformations et des hooks.

```ts
export const Plugin = define({
  id: "example",
  effect: (ctx) =>
    Effect.gen(function* () {
      yield* ctx.agent.transform(
        Effect.fn(function* (agent) {
          agent.update("reviewer", (item) => {
            item.description = "Reviews code for regressions"
            item.mode = "subagent"
          })
        }),
      )

      yield* ctx.tool.hook(
        "execute.before",
        Effect.fn(function* (event) {
          event.args.update(sanitizeArgs)
        }),
      )
    }),
})
```

L'initialisation d'un plugin ne renvoie pas de hooks.

## Nommage public

Noms arrêtés :

- Enregistrement de domaine rejouable : `transform`
- Relecture explicite d'un domaine : `rebuild`
- Enregistrement d'un rappel d'exécution : `hook`
- Nettoyage d'un enregistrement : `dispose`
- Domaine des événements : `event`, au singulier
- Les autres domaines sont au singulier : `agent`, `command`, `integration`, `reference`, `session`, `skill` et `tool` ; `catalog` reste `catalog`
- Les noms de hooks utilisent des noms de cycle de vie à points, comme `"execute.before"` et `"execute.after"`

## API de transformation

Chaque domaine transformable expose :

```ts
interface TransformDomain<Editor> {
  transform(callback: (editor: Editor) => Effect.Effect<void>): Effect.Effect<Registration, never, Scope.Scope>

  rebuild(): Effect.Effect<void>
}
```

Le rappel réel peut s'écrire dans le style `Effect.fn` habituel du projet.

```ts
const registration =
  yield *
  ctx.catalog.transform(
    Effect.fn(function* (catalog) {
      const integration = yield* ctx.integration.get("anthropic")
      if (!integration) return

      catalog.provider.update("anthropic", (provider) => {
 provider.name = "Anthropic"
      })
    }),
  )
```

Les transformations peuvent exécuter des Effects quelconques, dont des lectures d'autres services de PluginHost, des entrées-sorties de fichiers et des accès réseau. La lecture d'un autre domaine observe son dernier état validé.

Les transformations n'ont pas de canal d'erreur typé. Les échecs inattendus sont des défauts.

## Sémantique des transformations

- Chaque appel à `transform()` crée un enregistrement indépendant.
- Plusieurs transformations d'un même plugin et domaine sont autorisées.
- L'ordre des transformations suit l'ordre d'enregistrement des plugins, puis celui des transformations au sein du plugin.
- Une transformation est retirée automatiquement à la fermeture de la portée de son enregistrement.
- `Registration.dispose` la retire plus tôt et est idempotent.
- Enregistrer ou libérer une transformation reconstruit automatiquement son domaine.
- Pendant le démarrage groupé des plugins, les reconstructions automatiques sont différées et chaque domaine touché est reconstruit une fois après le lot.
- `rebuild()` attend la fin de la relecture et de la finalisation.
- `rebuild()` rejoue toujours toutes les transformations actives du domaine.
- Les reconstructions sont sérialisées et regroupées. Les appels reçus pendant une reconstruction n'en programment qu'une de plus au maximum.
- Une reconstruction capture sa liste d'enregistrements au début. Les changements concurrents touchent la suivante.
- Les transformations ne peuvent ni enregistrer ni libérer de transformations pendant la relecture. De tels changements sont rejetés ou différés par l'environnement d'exécution.
- Appeler `rebuild()` sur le domaine en cours de reconstruction depuis l'une de ses transformations est rejeté.
- La reconstruction d'un autre domaine depuis une transformation est différée jusqu'à la fin de la transformation courante.

## API d'enregistrement

Les transformations et les hooks d'exécution renvoient le même type d'enregistrement Effect.

```ts
interface Registration {
  readonly dispose: Effect.Effect<void>
}
```

Comportement d'un enregistrement :

- Rattaché automatiquement à la `Scope.Scope` courante
- Libérable explicitement avant la fermeture de la portée
- La libération touche les relectures ou invocations futures
- Une reconstruction ou un hook en cours utilise l'instantané des enregistrements capturé à son démarrage et peut se terminer

## API des hooks d'exécution

Les domaines exposent l'interception à l'exécution avec `hook()`.

```ts
const registration =
  yield *
  ctx.tool.hook(
    "execute.before",
    Effect.fn(function* (event) {
      event.args.update(sanitizeArgs)
    }),
  )
```

Comportement des hooks d'exécution :

- Plusieurs enregistrements d'un même hook sont autorisés.
- Les hooks s'exécutent l'un après l'autre, dans l'ordre des plugins et des enregistrements.
- Les hooks suivants voient les modifications des précédents.
- Leur enregistrement appartient à une portée et se libère indépendamment.
- La libération touche les invocations futures ; une invocation en cours se termine avec son instantané.
- Les hooks d'exécution ne sont pas rejoués lors des reconstructions de domaine.
- Leurs rappels n'ont pas de canal d'erreur typé.

## Contextes des hooks

Chaque hook reçoit un objet de contexte dédié plutôt que des paramètres d'entrée et de sortie séparés.

```ts
ctx.tool.hook("execute.before", (event) => {
  event.args.update((args) => ({
    ...args,
    timeout: 30,
  }))
})
```

Les objets de contexte peuvent contenir :

- des données d'opération en lecture seule, typées par le SDK ;
- des méthodes dédiées aux modifications autorisées ;
- des méthodes de capacité quand l'opération exige plus qu'une affectation de champ.

Ils ne doivent exposer ni les éditeurs de Core ni des objets internes sans restriction.

## Transformations de domaine et hooks d'exécution

Les deux utilisent le même registre de bas niveau à portée, mais les consommateurs les invoquent différemment.

```ts
ctx.tool.transform(...) // rejoué pour construire l'état effectif du registre d'outils
ctx.tool.hook(...)     // invoqué à la frontière d'une opération d'outil en cours
```

La mécanique commune gère l'ordre d'enregistrement, le nettoyage des portées, la libération et les instantanés. Chaque domaine décide du moment où ses transformations ou ses hooks s'exécutent.

## API des événements

L'API Effect expose le système d'événements existant sous forme de flux typés, avec les discriminants d'événements générés du SDK.

```ts
ctx.event.subscribe("catalog.updated")
// Stream.Stream<EventCatalogUpdated>
```

Exemple :

```ts
yield *
  ctx.event.subscribe("catalog.updated").pipe(
    Stream.runForEach(() => ctx.agent.rebuild()),
    Effect.forkScoped,
  )
```

Le paquet de plugins dérive les types des charges utiles à partir de l'union `Event` générée par le SDK :

```ts
type EventMap = {
  [Item in Event as Item["type"]]: Item
}
```

Core fait correspondre la chaîne publique du type d'événement à sa définition interne et délègue à `Event.Service.subscribe`.

## Modèle d'état des domaines

Chaque service transformable de Core continue de posséder :

- l'état de base ;
- l'état effectif validé ;
- la création de l'éditeur ;
- les enregistrements ordonnés de transformations du domaine ;
- la sérialisation et le regroupement des reconstructions ;
- la finalisation de Core ;
- la validation et les événements qui la suivent.

La première mise en œuvre doit faire évoluer l'utilitaire générique `State` existant plutôt que créer un gestionnaire d'état central commun aux domaines.

```text
état de base
→ relecture ordonnée des transformations actives
→ finalisation du domaine par Core
→ validation de l'état effectif
→ publication de l'événement de mise à jour
```

Aucune API de transformation ni de transaction entre domaines n'est prévue.

## Finalisation

Chaque domaine a une phase de transformation par les plugins, suivie de la finalisation de Core.

La finalisation de Core sert aux invariants et à la matérialisation, pas à l'extension par les plugins.

Exemples :

- filtrage et validation des politiques du catalogue ;
- matérialisation des dépôts de référence ;
- projection des connexions d'intégration ;
- construction d'index ;
- événements de mise à jour après validation.

Les finaliseurs doivent distinguer le travail antérieur à la validation de la notification postérieure. Les événements de mise à jour sont publiés une fois le nouvel état visible.

## Ordre des plugins

La distribution par défaut utilise un ordre interne arrêté :

```text
1. Agents, commandes et compétences intégrés
2. Sources de données de base comme models.dev
3. Projections de la configuration
4. Normalisation et authentification propres aux fournisseurs
5. Plugins externes de l'utilisateur
6. Finalisation des domaines par Core
```

Pour les transformations du catalogue :

```text
models.dev
→ surcharges de fournisseurs issues de la configuration
→ normalisation intégrée des fournisseurs
→ transformations du catalogue par l'utilisateur
→ finalisation du catalogue
```

Cela remplace la distinction actuelle entre les transformations d'état installées à l'initialisation et les hooks de catalogue invoqués par le finaliseur.

Remplacer un plugin de même identifiant conserve sa position. L'ancien plugin est désactivé avant le début de l'initialisation du remplaçant.

## Regroupement au démarrage

Le démarrage des plugins s'exécute dans un lot d'enregistrement interne.

```text
début du lot
→ initialisation successive des plugins
→ enregistrement des transformations et des hooks
→ collecte des domaines touchés
→ une reconstruction par domaine touché
→ fin du lot
```

L'enregistrement n'est pas mis en attente plugin par plugin. Si l'initialisation échoue, la fermeture de la portée enfant du plugin retire tous les enregistrements antérieurs à l'échec. Un remplacement réessaie alors la définition précédente ; si son initialisation échoue aussi, le plugin reste inactif.

Hors d'un lot, l'enregistrement et la libération d'une transformation reconstruisent immédiatement.

## Exemple avec models.dev

Models.dev lit ses données par des effets directement depuis ses transformations et reconstruit les domaines touchés après un rafraîchissement.

```ts
export const ModelsDevPlugin = define({
  id: "models-dev",
  effect: (ctx) =>
    Effect.gen(function* () {
      const modelsDev = yield* ModelsDev.Service
      const event = yield* Event.Service

      yield* ctx.integration.transform(
        Effect.fn(function* (integration) {
          const data = yield* modelsDev.get()
          applyIntegrations(data, integration)
        }),
      )

      yield* ctx.catalog.transform(
        Effect.fn(function* (catalog) {
          const data = yield* modelsDev.get()
          applyCatalog(data, catalog)
        }),
      )

      yield* event.subscribe(ModelsDev.Event.Refreshed).pipe(
        Stream.runForEach(
          Effect.fn(function* () {
            yield* ctx.integration.rebuild()
            yield* ctx.catalog.rebuild()
          }),
        ),
        Effect.forkScoped({ startImmediately: true }),
      )
    }),
})
```

Les deux domaines sont reconstruits l'un après l'autre. Ce plan n'ajoute pas de transaction atomique entre domaines.

## Exemple avec un observateur de configuration

```ts
export const ConfigPlugin = define({
  id: "config",
  effect: (ctx) =>
    Effect.gen(function* () {
      const config = yield* ConfigSource.Service

      yield* ctx.agent.transform(
        Effect.fn(function* (agent) {
          applyAgentConfig(yield* config.get(), agent)
        }),
      )

      yield* ctx.command.transform(
        Effect.fn(function* (command) {
          applyCommandConfig(yield* config.get(), command)
        }),
      )

      yield* config.changes.pipe(
        Stream.runForEach(
          Effect.fn(function* () {
            yield* ctx.agent.rebuild()
            yield* ctx.command.rebuild()
          }),
        ),
        Effect.forkScoped,
      )
    }),
})
```

## Exemple de lecture entre domaines

Une transformation peut lire un autre service validé. Elle doit tout de même faire reconstruire son propre domaine quand cette dépendance change.

```ts
export const AnthropicAgentPlugin = define({
  id: "anthropic-agent",
  effect: (ctx) =>
    Effect.gen(function* () {
      yield* ctx.agent.transform(
        Effect.fn(function* (agent) {
          const providers = yield* ctx.catalog.provider.list()
          if (!providers.some((provider) => provider.id === "anthropic")) return

          agent.update("anthropic-reviewer", (item) => {
            item.description = "Reviews code using Anthropic"
            item.mode = "subagent"
            item.model = {
              providerID: "anthropic",
              id: "claude-sonnet",
            }
          })
        }),
      )

      yield* ctx.event.subscribe("catalog.updated").pipe(
        Stream.runForEach(() => ctx.agent.rebuild()),
        Effect.forkScoped,
      )
    }),
})
```

L'environnement d'exécution ne déduit pas les dépendances entre domaines.

## Compatibilité avec une API d'intégration

Le modèle d'enregistrement impératif se transpose naturellement à une future API d'intégration pour les applications :

```ts
const registration = oc.agent.transform((agent) => {
  agent.update("reviewer", configureReviewer)
})

registration.dispose()
```

Un enregistrement d'application est conservé comme enregistrement de plugin au niveau de l'application. Il se rattache à chaque Location actuelle et s'installe au démarrage des futures. La libération retire tous les rattachements actuels et empêche les suivants.

L'implémentation Effect reste l'environnement d'exécution canonique. Les enveloppes Promise et d'intégration sont reportées jusqu'à la stabilisation de l'API Effect.

## Plan de migration

### 1. Définir les contrats publics

- Définir les capacités de domaine de `PluginHost` dans `@mdevs/mai-plugin/effect`.
- Définir des éditeurs typés par le SDK pour agent, catalog, command, integration, reference, skill et tool.
- Définir les tables typées de hooks d'exécution par domaine.
- Définir `Registration`.
- Définir `event.subscribe(type)` typé.

### 2. Généraliser la mécanique d'enregistrement

- Ajouter un registre de bas niveau à portée, commun aux transformations et aux hooks d'exécution.
- Préserver l'ordre des plugins et des enregistrements.
- Prendre en charge la libération idempotente et les instantanés d'enregistrements.
- Conserver la position d'un plugin lors d'un remplacement de même identifiant.

### 3. Faire évoluer State

- Remplacer l'actuel outil de mise à jour renvoyé par un enregistrement direct `transform(callback)`.
- Prendre en charge les rappels avec effets.
- Ajouter un `rebuild()` public.
- Ajouter la sérialisation et le regroupement des reconstructions.
- Ajouter le regroupement au démarrage, qui diffère les reconstructions automatiques.
- Publier l'événement de mise à jour après la validation.

### 4. Étendre les transformations de domaine

- Agent
- Catalog
- Command
- Integration
- Reference
- Skill
- Tool

### 5. Migrer les plugins existants

- Transformation des agents intégrés
- Transformation des commandes intégrées
- Transformation des compétences intégrées
- Transformations du catalogue et des intégrations de models.dev
- Transformations de la configuration
- Transformation de l'intégration OpenAI
- Transformations du catalogue des fournisseurs

### 6. Migrer les hooks d'exécution

- Résolution de l'AI SDK
- Résolution des modèles de langage
- Hooks d'exécution des outils
- Hooks de prompt et de contexte de session selon les besoins

### 7. Retirer les hooks renvoyés

- Retirer `HookFunctions` comme valeur de retour de l'initialisation.
- Retirer le chemin particulier des hooks de catalogue déclenchés par le finaliseur.
- Retirer le traitement de mutation du catalogue sur `plugin.added`.
- Faire reposer l'ajout, le retrait et le remplacement sur les enregistrements à portée et les reconstructions de domaine.

### 8. Ajouter l'adaptateur d'événements

- Construire la table des discriminants d'événements du SDK.
- Faire correspondre les chaînes de types publics aux définitions internes d'événements.
- Renvoyer des flux Effect typés.

### 9. Vérification

- L'ordre des transformations est déterministe.
- Plusieurs transformations par plugin et domaine se composent.
- Hors lot de démarrage, l'enregistrement et la libération reconstruisent automatiquement.
- Le démarrage effectue une reconstruction par domaine touché.
- Un échec d'initialisation retire les enregistrements antérieurs.
- Un remplacement de même identifiant conserve l'ordre et désactive d'abord l'ancien plugin.
- Les reconstructions sont sérialisées et regroupées.
- Les changements d'enregistrement pendant une relecture touchent la reconstruction suivante.
- La reconstruction récursive du même domaine est rejetée.
- Les demandes de reconstruction d'un autre domaine depuis une transformation sont différées.
- L'exécution des hooks est successive et fondée sur des instantanés.
- Le rafraîchissement de models.dev rejoue les transformations de configuration et de fournisseurs.
- Les rafraîchissements de la configuration et des compétences retirent les entrées obsolètes.
- Le retrait d'un plugin restaure l'état effectif antérieur.
- Les événements observent l'état nouvellement validé.

## Décisions reportées

- Forme de l'API Promise
- Modèle d'erreurs typées
- Délais maximaux des transformations
- Reconstructions atomiques entre domaines
- Suivi automatique des dépendances
- Rechargement d'une Location entière par génération
- Éditeurs et hooks d'exécution exacts non exigés par les plugins actuels
