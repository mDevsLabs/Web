# Plugin navigateur

`@mdevs/mai-plugin-browser` expose le navigateur de bureau à travers le Code Mode. Le serveur possède les outils, la portée des invocations et les permissions ; le client de bureau possède les onglets, le CDP, le trafic capturé, les évaluations et les fichiers de capture. Core se contente d'enregistrer le plugin. Aucune des deux extrémités n'importe l'implémentation de l'autre.

```js
const tab = await tools.browser.tabs.open({ url: "https://example.com" })
return await tools.browser.snapshot({ tabID: tab.id })
```

Toutes les opérations sur une page exigent un `tabID` renvoyé par `browser.tabs.open/list`. La mise au premier plan sélectionne l'onglet visible dans la revue, elle ne désigne pas une cible implicite pour les commandes. Découvrez les signatures actuelles avec `search({ namespace: "browser" })`. Les captures d'écran, les clics et les survols fonctionnent quand l'onglet est masqué ; seule une capture de page entière exige que l'onglet soit affiché dans le volet de revue.

## Outils

- Onglets : `tabs.list`, `tabs.open`, `tabs.focus`, `tabs.close`.
- Navigation : `navigate`, `back`, `forward`, `reload`, `stop`, `frames`.
- Observation : `snapshot`, `find`, `evaluate`, `wait`, `screenshot`.
- Saisie : `click`, `hover`, `drag`, `fill`, `fill_form`, `select`, `check`, `press`, `scroll`, `dialog`.
- Fichiers : `files.upload`, `files.drop`, `files.list`, `files.get`.
- Diagnostic : `console`, `network.list`, `network.get`.
- Performance : `trace.start`, `trace.stop`, `trace.analyze`, `cpu.start`, `cpu.stop`, `cpu.analyze`.
- Mémoire : `heap.snapshot`, `heap.summary`, `heap.query`, `heap.object`, `heap.compare`.
- Audits : `lighthouse` (accessibilité, référencement, bonnes pratiques).

La source de vérité pour les entrées, les descriptions et les sorties est `Browser.Operations` dans `@mdevs/mai-plugin-browser/rpc`.

`tabs.open` et `navigate` prennent une adresse web dans `url` ou un fichier de l'espace de travail dans `path`, jamais les deux. Le serveur vérifie qu'un chemin désigne un fichier lisible dans l'espace de travail, puis envoie au client de bureau une action de fichier : `preview` pour `tabs.open` (les clients et serveurs plus anciens l'échangent déjà sous ce nom) et `navigate.path` pour `navigate`. Aucun outil ne porte l'un de ces deux noms. La vérification de permission d'un chemin nomme l'opération appelée et `preview` : une règle, une politique ou un hook qui refuse `browser: preview` la bloque donc toujours.

La compétence intégrée `browser` (`skill.ts`) enseigne la méthode de travail : identifiants d'onglets explicites, instantanés et références, présentation des résultats à l'utilisateur, recettes de débogage, de performance et de mémoire, et reprise après un échec. Elle liste toutes les opérations de `Browser.Operations`. Comme les outils, elle reste masquée tant qu'aucun navigateur de bureau n'est rattaché à la session. Une session rattachée les propose tous deux à chaque agent. Un agent dont les règles configurées refusent le navigateur, ou certaines de ses opérations, voit chacun de ces appels refusé ; une règle `ask` fait demander confirmation à chaque appel.

Le point d'entrée du plugin se contente de composer ses deux responsables : `connection.ts` gère les rattachements de clients de bureau et les requêtes RPC en attente ; `tools.ts` exécute le déroulement des outils. Les entrées-sorties de fichiers locales au serveur restent dans `files.ts`. Le point d'entrée public `rpc.ts` reste pur et ne charge aucun de ces modules d'exécution.

## Tests

Lancez `bun test` et `bun typecheck` depuis ce paquet pour vérifier ses contrats.

## RPC

Le contrat possédé par le plugin est `@mdevs/mai-plugin-browser/rpc`. Ce point d'entrée ne contient que des schémas et des descriptions ; il ne charge ni le plugin serveur ni le code du système de fichiers. Le client de bureau s'abonne aux événements de contrôle avant de lancer `attach` avec `version: 4`. L'appel de rattachement reste en attente pendant toute sa durée de vie. Un événement `attached` correspondant constitue la barrière de disponibilité.

- `state` publie l'inventaire des onglets qui fait autorité. Les recherches d'onglets ne lisent que cet inventaire : le client de bureau doit donc publier `state` et attendre son accusé de réception avant d'envoyer `result` pour `tabs.open` ou `tabs.close`.
- `control` annonce un identifiant de requête ou une annulation ; il ne diffuse jamais d'arguments, de code de script, d'octets de fichier ni de résultats du navigateur sur le flux d'événements commun au serveur.
- `command` récupère la requête en attente par RPC authentifié.
- `result` la termine. Le plugin valide la sortie de l'opération sélectionnée.
- Les commandes d'inspection ne renvoient que des métadonnées de cible et de source. L'exécution vérifie que la cible approuvée n'a pas changé pendant que la permission était en attente.
- `attach` renvoie `replaced` lorsqu'un autre client de bureau prend la main. Ce n'est pas une déconnexion à réessayer : l'ancien client ne doit pas reprendre la session automatiquement.

L'identifiant de connexion sert à la corrélation, ce n'est pas une authentification distincte du client. Les requêtes sont liées à leur rattachement et à leur onglet. La déconnexion, le remplacement, le déplacement de session et le déchargement font échouer les travaux en cours. Les appels ne sont pas rejoués automatiquement : une réponse perdue ne prouve pas qu'un clic ou une évaluation n'a pas eu lieu.

## Fichiers et serveurs distants

Les chemins d'envoi sont **locaux au serveur**. Les octets des fichiers transitent par RPC et le client de bureau écrit sa propre copie temporaire. Les captures et téléchargements reviennent sous forme d'octets bornés et sont enregistrés dans des fichiers temporaires du serveur. Les valeurs `files[].path` renvoyées désignent ce serveur ; les octets ne figurent pas dans la sortie structurée du modèle. Les images sont aussi jointes pour que le modèle puisse les examiner. Les exports temporaires ne sont pas supprimés au rechargement du plugin, un chemin renvoyé reste donc utilisable ; ils suivent la durée de vie des fichiers temporaires de l'hôte.

Chaque transfert est limité à 5 Mio au total. Il n'est supposé ni système de fichiers partagé, ni service de transfert avec reprise, ni stockage d'objets. La navigation utilise le réseau du serveur connecté : `localhost:8000` atteint le port 8000 de ce serveur, tandis que Chromium et le JavaScript des pages s'exécutent toujours sur le poste client. Les ports des serveurs de développement n'ont pas besoin d'être publics.

`tunnel.open/read/write/close` relaient des blocs TCP bornés par la route RPC authentifiée du plugin. Le point d'entrée `/proxy`, réservé au client de bureau, adapte à ces méthodes le trafic mandataire HTTP/CONNECT de Chromium, WebSockets compris. Les octets réseau ne passent jamais par le flux d'événements global. La fermeture du rattachement libère les sockets ; les écritures échouées ne sont pas rejouées et il n'existe aucun repli sur le réseau direct. Le tunnel relaie tout ce qu'une page chargée demande, sans filtrage par requête : le trafic des pages a la portée réseau de l'hôte du serveur, boucle locale et réseau local compris.

Les points distants peuvent utiliser HTTPS et les identifiants existants du serveur. Un serveur mandataire inverse doit autoriser les requêtes longues d'événements et de rattachement ; le RPC de rattachement reste ouvert au lieu d'envoyer des signaux de vie dans le corps de la réponse.

Les audits Lighthouse utilisent le mode instantané, sans changer l'émulation d'appareil ni intégrer de capture au rapport ; utilisez `browser.screenshot` pour les images. Les exports de trace contiennent le processus de rendu ciblé, pas toute l'application de bureau. Un changement de processus d'onglet ou une perte dans le tampon de trace est signalé comme une capture incomplète. Les résumés de tas indiquent la taille superficielle, pas la taille retenue calculée, et ne prouvent pas l'existence de fuites.

Toutes les données issues des pages sont non fiables, sorties structurées comprises. La validation par schéma ne transforme pas le texte d'une page en instruction et ne lui accorde aucune autorité.

## Reprise après erreur

Les erreurs nomment l'opération échouée et l'action suivante prise en charge. Actualisez les identifiants d'onglets avec `browser.tabs.list`, les références d'éléments avec `browser.snapshot` et les identifiants de cadres avec `browser.frames`. Les identifiants de requêtes de fichiers et de réseau doivent provenir de la liste actuelle du même onglet. Les fichiers de trace, de processeur et de tas ne sont pas interchangeables.

Un délai dépassé, une annulation ou une déconnexion ne prouve pas que l'action n'a jamais été exécutée. Inspectez l'onglet et les fichiers terminés avant de répéter des clics, des envois, des soumissions ou des évaluations. Ne contournez pas un refus de permission par un autre outil et n'affaiblissez pas la sécurité du navigateur pour éviter une erreur TLS ou d'opération non prise en charge.

Les erreurs de fichiers distinguent les chemins d'envoi locaux au serveur des fichiers de capture du client de bureau. Les téléchargements en attente ou échoués et les corps de réponse indisponibles ne sont pas des fichiers vides. Une sortie trop volumineuse demande une requête ou une capture plus petite, pas une nouvelle tentative à l'identique.

Les vérifications de permission par URL et par fichier serveur relèvent de la dernière couche de permissions (#46530). Cette couche de base du plugin n'applique volontairement pas ces règles.

Désactivez le plugin par la configuration habituelle :

```jsonc
{ "plugins": ["-mai.browser"] }
```
