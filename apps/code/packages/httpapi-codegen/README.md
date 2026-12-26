# @mdevs/mai-httpapi-codegen

Génération de code au moment du build pour des API Promise et Effect organisées par domaine, dérivées directement des contrats `HttpApi` et Effect Schema.

Le paquet reste privé tant que son API est à l'étude. Ses tests constituent la spécification exécutable du générateur. Il doit rester indépendant de mAI Code Core et utiliser des `HttpApi` de test synthétiques.

## Règles arrêtées

- Traduire une `HttpApi` faisant autorité en un contrat partagé avec `compile(Api)`.
- Produire les clients indépendamment avec `emitPromise(contract)` et `emitEffect(contract)`.
- Donner à chaque émetteur sa propre projection de types publics ; la source commune est le contrat partagé, pas un paquet de types généré.
- Générer un client Effect complet, avec des valeurs Effect natives décodées, des schémas à l'exécution, des transformations préservées et `HttpApiClient`.
- Générer un client Promise sans Effect, avec des valeurs structurelles proches du format de transport, des appels `fetch` directs et une analyse syntaxique sans validation structurelle à l'exécution.
- Garder une surface Promise organisée par domaine plutôt que compatible avec Hey API : les méthodes renvoient des valeurs déballées et rejettent avec les erreurs déclarées étiquetées ou `ClientError`.
- Renvoyer les flux Promise sous forme d'`AsyncIterable` paresseux et les flux Effect sous forme de `Stream`. Aucun des deux ne se reconnecte automatiquement.

- Regrouper les champs de chemin, de requête, d'en-tête et de corps structuré dans un seul objet d'entrée.
- Représenter tout corps non structuré (unions, tableaux, primitives et enregistrements à signature d'index compris) par un unique champ d'entrée `payload` obligatoire, et envoyer directement cette valeur comme corps de requête.
- Rejeter un champ `payload` opaque dont le nom entre en collision avec un champ de chemin, de requête ou d'en-tête.
- Rejeter les noms de champs en double entre les canaux d'entrée.
- N'émettre aucun argument de méthode s'il n'y a aucun champ, un objet facultatif si tous les champs sont facultatifs, et un objet obligatoire si au moins un champ est obligatoire.
- Déballer les enveloppes de succès de la forme exacte `{ data: A }`.
- Faire correspondre un succès sans contenu à `void`.
- Conserver les autres valeurs de succès uniques.
- Rejeter les contrats ambigus à succès multiples.
- Exposer un succès en flux comme `Stream`, et non `Effect<Stream>`.
- Rejeter les schémas dont la transformation entre transport et domaine ne peut pas être générée exactement.
- Faire correspondre les échecs de transport, de statut inattendu et de décodage de réponse à une seule `ClientError` générée et stable.
- Versionner le code généré pour la relecture ; la CI le régénère et échoue si l'arbre de travail change.
- Suivre les fichiers générés dans `.httpapi-codegen.json`, pour qu'une régénération ne supprime que les fichiers obsolètes qui appartenaient au générateur.

## Frontière

Ce paquet génère uniquement des API clientes dérivées de `HttpApi`. Il ne génère pas les capacités réservées au mode embarqué. Les versions réseau et embarquée de mAI Code utilisent le même client Effect généré, respectivement avec un transport `HttpClient` réseau et en mémoire ; l'hôte embarqué étend structurellement ce client avec des capacités internes au processus.

Le générateur produit tous les points d'accès de la `HttpApi` qu'il reçoit. mAI Code porte la décision produit en composant l'API distante exacte avant d'appeler le générateur ; le paquet générique n'a aucune politique de filtrage des points d'accès.

L'opération publique existante `generate(Api, { directory })` écrit la sortie Effect complète et reste un Effect qui requiert `FileSystem`. L'API par étapes utilise les phases pures `compile(Api)`, `emitEffect(contract)` et `emitPromise(contract)` avant `write(output, directory)`. Les tests du compilateur inspectent directement les fichiers virtuels ; les tests d'écriture utilisent `FileSystem.makeNoop`.

La génération formate le TypeScript avec Prettier avant l'écriture. Les chemins de sortie sont plats, uniques et contrôlés contre la traversée de répertoires, les noms de manifeste réservés et les liens symboliques existants.

La sortie Effect portable utilise un module autonome par `HttpApiGroup`, plus un client racine et un module d'index. La sortie Promise utilise des modules partagés pour les types et le client, tandis que la sortie Effect importée garde ses adaptateurs dans le module client racine. Les dépendances de schémas peuvent être dupliquées entre les modules de groupe Effect portables. Le découpage des schémas entre groupes est reporté jusqu'à ce que la taille mesurée de la sortie ou du bundle l'exige.

Le générateur préserve en interne les identifiants de transport. `compile` peut faire correspondre explicitement les noms de groupes exposés aux consommateurs, et les identifiants d'opération des points d'accès sont réduits à leur dernier segment délimité par un point. Le générateur n'effectue aucun autre renommage implicite propre au produit ni aucune correspondance d'annotations de noms publics.
