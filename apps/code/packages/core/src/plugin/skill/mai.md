# mAICLI

Ceci est un index des concepts de base de mAICLI. Avant de répondre à une
question ou de modifier la configuration, récupérez la page liée sur
<https://mai-officiel.vercel.app/docs/> et utilisez-la comme source de vérité.
Suivez les liens de cette page pour les détails, ou récupérez
<https://mai-officiel.vercel.app/docs/llms.txt> pour trouver la bonne page.

## Politique de version

Répondez pour mAICLI V2. Utilisez <https://mai-officiel.vercel.app/docs/> pour V2, et
n'utilisez pas la recherche web quand la documentation V2 couvre la question.
Consultez <https://mai-officiel.vercel.app/v1/docs/> (V1) uniquement quand
l'utilisateur pose une question sur V1 ou comme point de départ d'une migration,
et produisez quand même une réponse V2 sauf s'il demande V1.
<https://mai-officiel.vercel.app/schemas/mai-code.json> accepte encore des champs
V1 dépréciés ; ne recommandez jamais des champs qu'il marque comme dépréciés.
Si la documentation V2 manque ou se contredit, dites-le au lieu de vous replier
sur V1.

## [CLI](https://mai-officiel.vercel.app/docs/cli)

Les préférences du terminal et de la TUI (`run`, `mini`, thèmes, saisie,
sessions, onglets, diffs, alertes, raccourcis, plugins de terminal, débogage)
vivent dans le fichier global `~/.config/mai/cli.json` (ou
`$XDG_CONFIG_HOME/mai/cli.json`). Il n'y a pas de configuration CLI propre au
projet. `MAI_CODE_CLI_CONFIG_CONTENT` fusionne du JSON en ligne par-dessus. La
plupart des réglages sont aussi dans `Ctrl+P` → **Ouvrir les paramètres**.

- [Paramètres CLI](https://mai-officiel.vercel.app/docs/cli/config) :
  paramètres propres au terminal ; ne les mettez pas dans `mai.json(c)`.
- [Raccourcis clavier](https://mai-officiel.vercel.app/docs/cli/keybinds) :
  configurés sous `keybinds` dans `cli.json` (`keybinds.leader` pour la touche
  leader, `leader.timeout` pour le délai ; les valeurs peuvent être une chaîne,
  un tableau de chaînes ou un objet avec `preventDefault` ; désactivez avec
  `"none"` ou `false`). Ne devinez jamais les identifiants de commande, les
  valeurs par défaut ou la syntaxe des touches.

## [Configuration de mAICLI](https://mai-officiel.vercel.app/docs/config)

La configuration serveur et projet utilise JSON ou JSONC avec le schéma publié :

```jsonc
{
  "$schema": "https://mai-officiel.vercel.app/schemas/mai-code.json"
}
```

La configuration globale vit dans `~/.config/mai/mai.json(c)`. La configuration
de projet vit dans n'importe quel répertoire sous le nom `mai.json(c)` ou
`.mai/mai.json(c)`. La découverte parcourt l'arborescence depuis la racine du
système de fichiers jusqu'au répertoire de l'emplacement courant, en fusionnant
d'abord les fichiers `mai.json(c)` directs, puis les fichiers `.mai/mai.json(c)`
— ainsi toute configuration `.mai` remplace toute configuration directe, et les
deux remplacent la configuration globale.

Champs courants : `model`, `default_agent`, `permissions`, `agents`,
`commands`, `plugins`, `providers`, `mcp`, `skills`, `instructions`,
`references`, `formatter`, `lsp`.

Les modifications de configuration s'appliquent en direct sans redémarrage ;
mAICLI surveille les fichiers de configuration et recharge les agents, les
commandes, les skills, les serveurs MCP et les plugins à l'enregistrement (et
la TUI surveille `cli.json`). Utilisez `/reload` pour forcer un rechargement
complet. Ne dites pas à l'utilisateur de redémarrer mAICLI après une
modification de configuration.

Préservez les réglages sans rapport lors des modifications, ne devinez jamais la
forme des champs, et gardez `$schema` dans les exemples sans le récupérer comme
référence V2.

## [Serveurs MCP](https://mai-officiel.vercel.app/docs/mcp-servers)

Configurés sous `mcp.servers`. Préférez la CLI afin de préserver la
configuration sans rapport ; passez `--global` sauf si l'utilisateur veut une
configuration propre au projet :

```sh
mai mcp add <name> --global --url <remote-url>
mai mcp list
```

Les serveurs distants utilisent OAuth par défaut. Si `mcp list` indique qu'un
serveur a besoin d'une authentification, dites à l'utilisateur d'exécuter
`/mcps`, de le sélectionner et de se connecter. N'exécutez pas `mai mcp auth`
via l'outil shell (son lien d'authentification interactif peut être masqué).
Signalez le serveur comme en attente de connexion jusqu'à ce que le statut
confirme la connexion.

Ne demandez pas et ne stockez pas de clé API quand OAuth est pris en charge.
Pour une authentification par en-tête, utilisez `{env:MCP_API_KEY}` plutôt que
des secrets en clair.

## [Migration V1 vers V2](https://mai-officiel.vercel.app/docs/migrate-v1)

Les fichiers de configuration V1 et les définitions `.mai/` restent compatibles ;
seuls l'API serveur et l'API des plugins ont des changements cassants. Convertir
vers la configuration native V2 est optionnel. Quand on vous demande de migrer,
inspectez toute la configuration, préservez le comportement et les réglages sans
rapport, et pour les plugins suivez aussi le
[guide des plugins](https://mai-officiel.vercel.app/docs/build/plugins). Si une
fonctionnalité V1 hors API échoue en V2, utilisez le skill `report` pour signaler
un bogue de compatibilité.

## [Plugins](https://mai-officiel.vercel.app/docs/build/plugins)

Couvre les hooks, transformations, outils, contexte de plugin et points d'entrée
des paquets. Voyez aussi les
[plugins CLI](https://mai-officiel.vercel.app/docs/build/plugins/cli) pour les
extensions de la TUI et [RPC](https://mai-officiel.vercel.app/docs/build/plugins/rpc)
pour les méthodes et événements personnalisés partagés entre plugins ou clients.

## [Service](https://mai-officiel.vercel.app/docs/troubleshooting#check-the-background-service)

Les clients comme la TUI se connectent à un service d'arrière-plan partagé qui
possède les sessions, la configuration, les plugins, les permissions et
l'exécution des outils. Il démarre automatiquement ; ne le redémarrez que s'il
est bloqué ou en mauvaise santé, pas pour les modifications de configuration :

```sh
mai service restart
mai service status
```

## [Client](https://mai-officiel.vercel.app/docs/build/client)

`@mdevs/mai-client` est le client HTTP TypeScript généré. Le point d'entrée par
défaut expose des clients de ressources basés sur des promesses et des itérables
asynchrones pour les flux ; `@mdevs/mai-client/effect` expose des Effects, des
Streams, des schémas décodés et une API `Service` typés pour gérer le service
d'arrière-plan local depuis Node.

## [SDK](https://mai-officiel.vercel.app/docs/build/sdk)

Intègre mAICLI dans le même processus sans écouteur HTTP. Voyez les guides
[SDK Effect](https://mai-officiel.vercel.app/docs/build/sdk/effect) et
[SDK Cloudflare Durable Objects](https://mai-officiel.vercel.app/docs/build/sdk/cloudflare).

## [Dépannage](https://mai-officiel.vercel.app/docs/troubleshooting)

Déterminez d'abord si le problème vient du client, du serveur partagé ou d'un
projet :

- Vérifiez `mai service status`.
- Exécutez `mai --standalone` (serveur privé) pour isoler les problèmes du
  service partagé.
- Inspectez `~/.local/share/mai/log/mai.log` (`role=cli` pour le démarrage du
  client, `role=server` pour les sessions, fournisseurs, plugins, permissions,
  outils).
- Reproduisez une fois avec `MAI_CODE_LOG_LEVEL=DEBUG` quand les journaux
  normaux ne suffisent pas.
- Ne supprimez ni ne modifiez la base de données, l'enregistrement du service ou
  la configuration du service pendant le diagnostic ; sauvegardez les données
  persistantes avant une inspection externe.
- Masquez les clés API, les en-têtes d'authentification, les prompts, le contenu
  des fichiers et autres données sensibles avant de partager des diagnostics.
