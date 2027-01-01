# Agents du Code Mode

Dans `execute`, `agent` et `llm` permettent à un script d'exécuter de nombreux
appels de modèle :

| Appel                     | Ce qu'il fait                                                                                                           | Coût                                 |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| `agent(prompt, options?)` | Lance un sous-agent dans sa propre session enfant, avec des outils, attend son résultat puis le ferme                   | Une exécution complète de sous-agent |
| `agent.start(options?)`   | Lance une poignée de travailleur réutilisable pour des appels `ask()` multi-tours dans un script, avec fermeture propre | Une exécution complète de sous-agent |
| `llm(prompt, options?)`   | Un appel de modèle : sans outils, sans historique de conversation                                                       | Une requête                          |

Utilisez `agent()` quand une étape a besoin d'outils ou de sa propre session
enfant, `agent.start()` quand un enfant doit garder son historique entre les
tours, et `llm()` quand le script possède déjà le texte.

## agent()

```js
const text = await agent("Résume le fonctionnement de l'authentification dans src/auth. Cite les fichiers.")
const review = await agent(`Relis ${file} à la recherche de bogues`, { schema: Findings, label: `relecture ${file}` })
```

Options (toute autre clé est une erreur) :

- `schema` : renvoie une valeur vérifiée contre ce schéma au lieu d'un texte.
  Voyez Schémas.
- `agent` : le rôle du sous-agent, `"general"` par défaut. Utilisez `"explore"`
  pour une recherche en lecture seule.
- `model` : `"providerID/modelID"`, ou `"providerID/modelID#variant"` pour
  choisir une variante (par exemple `#low` pour des travailleurs mécaniques
  rapides). Consultez les identifiants et variantes avec `tools.mai.models`.
  Omettez-le pour utiliser le modèle de l'agent ou de la session.
- `label` : un titre court pour la session enfant et la ligne de progression,
  qui ne fait pas partie du prompt.
- `retries` : 0 à 3 tentatives supplémentaires après un échec qui n'est ni une
  limite d'utilisation ni une limite de débit. Par défaut 0.

L'enfant démarre sans contexte : mettez tout ce dont il a besoin dans le prompt
(chemins, ce qu'il faut chercher, ce qu'il faut renvoyer). Il reçoit lui-même
les fichiers d'instructions du projet. Son résultat va à votre script, pas à une
personne : demandez des données, pas de la prose.

Chaque enfant reste lisible dans l'historique et dans l'interface une fois
fermé, mais ne peut plus recevoir de prompt après sa fermeture. `agent()` échoue
quand l'enfant échoue, et l'arrêt ou la fin du script arrête ses enfants ainsi
que les tâches d'arrière-plan qu'ils ont laissées en cours.

## agent.start()

Utilisez `agent.start()` quand un travailleur doit garder son historique de
conversation sur plusieurs tours dans le même script (par exemple implémenter,
lancer les tests dans le script et demander au même travailleur de corriger les
échecs) :

```js
const worker = await agent.start({ agent: "general", label: "corriger auth" })
try {
  await worker.ask("Implémente la correction dans src/auth.ts")
  const check = await tools.shell({ command: "bun test test/auth.test.ts" })
  if (check.exitCode !== 0) {
    const verdict = await worker.ask(`Les tests ont échoué :\n${check.output}\nCorrige-les.`, {
      schema: {
        type: "object",
        properties: { fixed: { type: "boolean" }, summary: { type: "string" } },
        required: ["fixed", "summary"],
        additionalProperties: false,
      },
    })
    return verdict
  }
  return { fixed: true, summary: "Tests réussis du premier coup" }
} finally {
  await worker.close()
}
```

Options de démarrage (toute autre clé est une erreur) : `agent`, `model`,
`label`.

Propriétés et méthodes de la poignée :

- `worker.id` : l'identifiant de la session enfant.
- `await worker.ask(message, { schema?, retries? })` : exécute un tour sur la
  transcription du travailleur et renvoie sa réponse (ou une valeur vérifiée
  contre `schema`, limitée à ce tour uniquement). Plusieurs appels `ask()` sur
  la même poignée s'exécutent un à la fois dans l'ordre FIFO.
- `await worker.jobs()` : renvoie les tâches d'arrière-plan `shell` et
  `codemode` en cours appartenant au travailleur
  (`{ id, kind, title, command?, status: "running", startedAt }`).
- `await worker.stop()` : annule le tour `ask()` actif du travailleur et tout
  appel `ask()` en attente sans fermer la poignée, pour pouvoir rappeler
  `worker.ask()` ensuite.
- `await worker.close()` : ferme la poignée de façon idempotente, annule les
  tâches d'arrière-plan et les sessions enfants qu'elle a lancées, et laisse sa
  transcription lisible dans l'historique et l'interface, sans possibilité de
  nouveau prompt.

Les poignées se ferment automatiquement à la fin du script qui les a lancées,
y compris en cas d'exception ou d'interruption. Un script passé en arrière-plan
continue avec ses travailleurs jusqu'à sa fin. Placez les appels `worker.ask()`
multi-tours dans ce script ; un travailleur fermé reste lisible dans
l'historique et l'interface, mais ne peut plus recevoir de prompt.

## llm()

```js
const label = await llm(`Est-ce un rapport de bogue ou une demande de fonctionnalité ?\n\n${issue.body}`, {
  schema: {
    type: "object",
    properties: {
      kind: { enum: ["bug", "feature"] },
      confidence: { type: "number" },
    },
    required: ["kind", "confidence"],
    additionalProperties: false,
  },
})
```

Options : `schema`, `system`, `model`, `label`, `retries` ; `label` titre
l'appel, pas le prompt. Sans `#variant`, il utilise la variante `low` du modèle
quand il en a une ; passez `model: "providerID/modelID#high"` pour les étapes
plus difficiles. Il ne voit que `system` et `prompt`, incluez donc le texte sur
lequel travailler. Utilisez-le pour classifier, extraire, résumer, dédupliquer
ou juger un texte que le script possède déjà. Si l'étape doit lire des fichiers
ou exécuter des commandes, utilisez `agent()` ou `agent.start()`.

## Schémas

Avec `schema`, le modèle doit renvoyer une valeur qui correspond ; `agent()`,
`worker.ask()` et `llm()` la vérifient et donnent au modèle les problèmes exacts
à corriger, pour que le script reçoive une valeur utilisable sans analyse. La
réparation est bornée : `agent()` et `worker.ask()` accordent un rappel par
tentative, et `retries` (0–3) ajoute une autre tentative ; `llm()` fait jusqu'à
trois tentatives de schéma à chaque exécution.

```js
const Findings = {
  type: "object",
  properties: {
    findings: {
      type: "array",
      items: {
        type: "object",
        properties: {
          file: { type: "string" },
          line: { type: "integer", minimum: 1 },
          severity: { enum: ["low", "medium", "high"] },
          summary: { type: "string", description: "Une phrase" },
        },
        required: ["file", "severity", "summary"],
        additionalProperties: false,
      },
    },
  },
  required: ["findings"],
  additionalProperties: false,
}
```

- Passez un schéma JSON standard (Draft 2020-12).
- `pattern` est montré au modèle comme indication mais n'est pas appliqué lors
  de la validation ; vérifiez les expressions régulières dans le script si elles
  comptent.
- Une racine qui n'est pas un objet fonctionne :
  `{ type: "array", items: { type: "string" } }` renvoie directement un tableau.

Décrivez les champs dont le sens n'est pas évident d'après le nom : le modèle
lit les descriptions.

## Exécuter des appels ensemble

Les appels s'exécutent en parallèle quand vous les lancez avant de les attendre :

```js
const results = await Promise.all(files.map((file) => agent(`Relis ${file}`, { schema: Findings })))
```

- `Promise.all` échoue au premier échec. Utilisez `Promise.allSettled` quand
  certains peuvent échouer et que les autres restent utiles, et rattachez les
  résultats par index pour que chaque échec reste lié à son élément. Ignorez le
  travail dépendant de cet élément et renvoyez la valeur d'échec demandée ou
  propagez-la ; ne remplacez jamais par une réponse antérieure une étape
  ultérieure requise qui a échoué.
- Après qu'un appel a atteint une limite d'utilisation ou de débit, aucun autre
  appel ne démarre : ils échoueraient de la même manière.

Enchaînez les étapes de chaque élément dans une même fonction asynchrone, pour
qu'un élément avance dès que sa propre étape se termine au lieu d'attendre
l'élément le plus lent :

```js
const verified = await Promise.all(
  files.map(async (file) => {
    const review = await agent(`Relis ${file} à la recherche de bogues`, { schema: Findings })
    return Promise.all(
      review.findings.map(async (finding) => ({
        ...finding,
        verdict: await agent(
          `Essaie de réfuter ce constat. Par défaut, si tu doutes : real = false.\n${JSON.stringify(finding)}`,
          {
            schema: Verdict,
          },
        ),
      })),
    )
  }),
)
```

N'attendez d'abord tous les résultats que si l'étape suivante a besoin de tous,
par exemple pour dédupliquer entre tous les constats ou s'arrêter tôt quand il
n'y en a aucun.

## Modèles d'usage

- **Diffuser, puis vérifier.** Les chercheurs renvoient des candidats ; des
  agents indépendants essaient de réfuter chacun ; gardez ceux qui survivent.
  Les vérificateurs qui essaient de réfuter trouvent plus que ceux qui
  confirment.
- **Points de vue différents.** Pour une affirmation, demandez à quelques
  agents de la vérifier sous différents angles (correction, sécurité,
  reproduction) et prenez la majorité.
- **Plusieurs tentatives, puis jugement.** Faites résoudre le même problème de
  plusieurs façons par quelques agents, puis évaluez-les avec `llm()` ou un
  agent et gardez le meilleur.
- **Boucle de travailleur itérative.** Démarrez un travailleur avec
  `agent.start()`, faites-lui faire une modification, lancez les tests dans le
  script, puis `ask()` au même travailleur de corriger les échecs avant
  `close()`.
- **Boucler jusqu'à ce qu'il n'y ait plus de nouveau.** Répétez un tour de
  constats jusqu'à deux tours consécutifs sans rien de nouveau. Dédupliquez
  contre tout ce qui a été vu, y compris les éléments rejetés, sinon la boucle ne
  s'arrête jamais.
- **Étapes économiques avec llm().** Utilisez `llm()` pour trier, dédupliquer ou
  fusionner les résultats d'agents au lieu d'un autre agent.

## Règles pratiques

- Un script peut explorer, traiter les éléments en pipeline, exécuter des
  boucles `worker.ask()` multi-tours et écrire les fichiers finaux en une seule
  exécution ; les résultats intermédiaires n'ont pas besoin de revenir à la
  session principale entre les tours.
- Gardez la tâche de chaque agent petite et précise, avec un résultat clair. Un
  agent par fichier ou par constat vaut mieux qu'un seul agent pour tout.
- Des agents qui modifient les fichiers en même temps peuvent s'écraser. Donnez-
  leur des fichiers distincts, ou faites-leur renvoyer les modifications et
  appliquez-les vous-même.
- Renvoyez depuis le script le résumé dont l'utilisateur a besoin, pas chaque
  résultat brut : la valeur de retour du script est ce que vous lisez ensuite.
- Les scripts sont en JavaScript, pas en TypeScript, et n'ont pas de minuteurs.
  Les lignes `console.log` reviennent avec le résultat.
