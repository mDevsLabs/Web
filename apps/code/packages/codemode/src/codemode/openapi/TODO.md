# Suites à donner pour OpenAPI

L'adaptateur initial ignore volontairement les opérations qu'il ne peut pas exécuter correctement. De futurs travaux pourront ajouter :

- les paramètres de cookie, l'authentification et la fusion des en-têtes de cookie ;
- la sérialisation matrix, label, délimitée par espaces ou par barres verticales, `allowReserved` et le `content` des paramètres ;
- les références externes et la prise en charge complète des `$defs` imbriqués ;
- la résolution des ressources `$anchor` et `$id` imbriquées dans la projection directionnelle (`readOnly`/`writeOnly`) ;
- le nettoyage au point d'utilisation des branches `allOf` qui référencent des schémas de composants partagés : les définitions de composants par direction étant projetées globalement, une annotation directionnelle déclarée à un seul point d'utilisation ne peut pas retirer la propriété de la définition d'un composant référencé ;
- le nettoyage des noms masqués dans `then`/`else`/`dependentSchemas`/`dependentRequired`, qui contraignent la même instance que `allOf` ; une propriété masquée peut rester nommée dans ces mots-clés ;
- la projection à l'intérieur de `not`/`if`/`contains`, dont la sémantique s'inverserait ou se décalerait si des contraintes étaient retirées ; ces sous-schémas restent inchangés, et un `$ref` partant d'un tel contexte vers un `$defs` ou une définition de composant projetés respecte toujours le masquage ;
- un parcours itératif pour les schémas à imbrication extrême : l'analyse directionnelle et la projection procèdent par récursion à chaque niveau et font déborder la pile vers dix mille niveaux, en deçà de la limite préexistante du convertisseur d'environ cinquante mille ; dans les deux cas, `fromSpec` lève une `RangeError` interceptable ;
- les URL de serveur relatives ou à modèle et les variables de serveur ;
- les URL de base contenant une chaîne de requête ou un fragment ;
- la validation des schémas de réponse à l'exécution et la négociation de contenu complète ;
- les valeurs de réponse binaires et des types de retour explicitement orientés octets ;
- SSE, WebSocket et les autres transports en flux ;
- la récupération des réponses rejetées par un `HttpClient` qui filtre les statuts ;
- des limites configurables pour la taille des requêtes et des réponses ;
- une politique de redirection imposée par l'adaptateur, indépendante du `HttpClient` fourni ;
- la validation stricte de l'UTF-8 et des corps vides pour les réponses JSON ;
- le rejet à la compilation des schémas de paramètres dont les valeurs imbriquées ne sont pas prises en charge par leur style de sérialisation ; l'exécution les rejette avant la résolution de l'authentification ;
- la validation complète des schémas de sécurité mal formés et une couverture plus large des combinaisons d'authentification.
