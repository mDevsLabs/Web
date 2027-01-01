# Architecture des outils de Core

`src/tool.ts` possède le service d'outils à portée de Location, les enregistrements, la résolution effective, l'exécution et les résultats terminaux. Ce dossier contient ses modules d'exécution de soutien et les plugins intégrés.

## Représentations

- Les auteurs de plugins obtiennent, à la frontière `ToolEditor.add`, des types d'entrée dérivés des schémas grâce à `Tool`.
- Le registre hétérogène de Core ramène volontairement les définitions enregistrées à `Tool.Info`. Utilisez `any` à cette frontière interne ; ne le remplacez pas par `unknown`, une tuyauterie de valeurs JSON, des conversions de type ou des types enveloppes compilés dans le seul but de préserver la sûreté de typage après l'enregistrement.
- Les exécuteurs renvoient le contenu destiné au modèle et les métadonnées avec la sortie machine déclarée. Les outils intégrés et ceux des plugins ont la même forme à l'exécution après enregistrement.
- `src/tool.ts` stocke les enregistrements canoniques par Location, dérive les définitions pour le LLM, exécute les outils et normalise le contenu du modèle et les images.
- Les plugins d'outils intégrés se trouvent dans `tool/plugin`.

N'ajoutez pas de second type d'entrée exécutable, d'exécuteur possédé par le registre, de rappel d'autorisation, de rappel de chemin de sortie ni de chemin de normalisation hérité.

## Construction

Les schémas d'outils emploient les termes `input` et `output`. Chaque outil réunit dans un seul objet son nom, ses options, ses schémas et son comportement exécutable.

Les couches intégrées à portée de Location acquièrent `Permission.Service` et tous les autres services de Location nécessaires pendant leur construction. L'exécuteur capture ces services. Les demandes de permission tirent toujours les champs du demandeur du contexte d'invocation canonique, via `Permission.invocation` :

```ts
yield* permission.assert({
  action: "read",
  resources: [target.resource],
  save: ["*"],
  ...Permission.invocation(context),
})
```

Les outils terminaux maîtrisent l'ordre de la résolution, de la permission et des effets de bord. Ne traduisez en `ToolFailure` que les erreurs typées attendues ; n'utilisez pas `catchCause`, car les interruptions et les défauts doivent subsister. Les refus de l'utilisateur issus de `Permission.assert` et les questions écartées circulent comme des défauts sous les `mapError` globaux des outils et réapparaissent comme des échecs typés dans `SessionModelRequest.executeTool` ; les outils ne doivent jamais les intercepter ni les convertir. La frontière d'exécution convertit `Permission.BlockedError` et `Permission.CorrectedError` accompagnée d'un retour, y compris ceux attachés au `ToolFailure` d'un outil, en erreurs destinées au modèle, avec la raison de la règle ou le retour d'origine.

## Enregistrement

Les outils intégrés, les plugins et MCP installent les outils avec `Tool.Service.transform`, en ajoutant des objets d'outil complets à l'éditeur. Un outil peut fournir un espace de noms, qui aplatit les noms directs du modèle en `<namespace>_<tool>`, et il passe par défaut dans le CodeMode (`codemode` vaut vrai par défaut ; `codemode: false` garde l'outil dans la liste native du fournisseur).

Les descriptions d'espaces de noms s'enregistrent une seule fois avec `editor.namespace(...)`. Les options des outils continuent de désigner l'espace de noms par son nom ; un espace de noms non enregistré reste valide et n'a simplement pas de description.

Le service utilise le `State` partagé pour rejouer les transformations synchrones, dans l'ordre d'enregistrement, sur un éditeur neuf. `Tool.Service.reload()` reconstruit à partir des données sources capturées sans changer la priorité des enregistrements. Les enregistrements ont une portée et renvoient un véritable Effect `dispose` idempotent :

- Le dernier enregistrement actif et valide pour un même nom effectif l'emporte.
- `update` et `remove` visent les noms effectifs et ne font rien pour un outil absent. Les mises à jour préservent le nom et l'espace de noms ; une mise à jour invalide laisse la définition précédente intacte. La création d'un outil exige `add`.
- Libérer un enregistrement ou fermer sa portée retire uniquement sa transformation et reconstruit à partir des autres, ce qui fait réapparaître toute définition antérieure qu'il masquait.
- Chaque requête au modèle capture les définitions et exécuteurs effectifs qu'elle annonce ; les rechargements et libérations ultérieurs n'affectent que les instantanés suivants. Les exécuteurs capturés peuvent encore référencer un état mutable appartenant au producteur.

MCP possède une transformation d'outils stable qui lit ses derniers outils découverts. Les changements de liste mettent à jour cette source et rechargent l'état des outils, au lieu d'un réenregistrement en fin d'ordre. Le rafraîchissement MCP préserve ainsi la priorité des surcharges de plugins ultérieures.

La sûreté de typage s'arrête à l'enregistrement. Le registre valide à l'exécution l'entrée du modèle et la sortie déclarée, et ne doit pas transporter les génériques de schéma du producteur dans le stockage ou l'exécution.

`Tool.Service` a la portée d'une Location. Ne rendez pas le registre global au processus et ne construisez pas un service d'outils applicatifs distinct pour chaque Location.

## Permissions

Le registre ne dépend pas de `Permission.Service` et n'effectue aucune autorisation d'exécution. Les options d'enregistrement peuvent rattacher une action de permission uniquement pour préserver le filtrage des définitions d'outils entiers. La plupart des enregistrements prennent par défaut leur nom effectif ; `edit`, `write` et `patch` partagent l'action `edit`.

Le filtrage des outils règle leur visibilité dans le catalogue, pas l'autorisation d'exécution. Un appel qui atteint l'exécution applique tout de même la règle de l'outil capturé.

## Sortie

Les outils intégrés renvoient des réponses complètes. `Tool.Snapshot.execute` est la frontière d'exécution locale. La limitation générique de la taille des sorties est appliquée par le moteur de session après l'exécution.

La capture par les producteurs leur reste locale. Shell conserve la sortie combinée du processus dans son fichier de support et, en cas de troncature, renvoie une fin bornée avec le chemin de la sortie complète.

## Politique d'outils par modèle

`tool/model-policy.ts` (`modelTools`) décide, pour chaque modèle, quels outils sont masqués et quels outils compatibles avec le Code Mode restent directs. `Tool.snapshot`, dans `src/tool.ts`, l'applique : un outil n'est dans le Code Mode que si celui-ci est activé, que `defaultCodeMode` dans `tool/runtime.ts` l'autorise (`options.codemode !== false`) et que la politique ne le garde pas direct. Les enregistrements intégrés de `tool/plugin/` décident quels outils autorisent le Code Mode.

Le site de documentation de l'équipe reproduit cette logique dans une page interactive : https://anoma.ly/team/abattoir/projects/mai/model-tools (dépôt `anomalyco/abattoir`). Lorsque vous modifiez `modelTools`, la vérification de placement dans `Tool.snapshot`, `defaultCodeMode` ou l'option `codemode` d'un outil intégré, mettez la page à jour dans le même changement :

- `src/guides/oc-model-tools.ts` contient une copie manuelle de `modelTools` et du placement de l'instantané, ainsi que les listes d'exemples `MODELS` et `TOOLS`. Gardez cette copie identique au code présent ici.
- `content/projects/mai/model-tools.md` contient le texte de la page ; mettez-le à jour si une règle change.
- Ouvrez une demande de fusion vers la branche `dev` d'Abattoir.
