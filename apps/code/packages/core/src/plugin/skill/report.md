<!--
  Skill intégré. Le nom et la description sont enregistrés dans le code, dans
  packages/core/src/plugin/skill.ts. Le corps ci-dessous devient le contenu
  du skill.
-->

# Signaler un problème mAICLI

Utilisez ce skill quand l'utilisateur veut signaler un problème ou un bogue
mAICLI. Votre travail consiste à transformer le problème de l'utilisateur en
une issue GitHub utile, avec les diagnostics standard et le contexte nécessaire
pour le reproduire et le résoudre.

## Déroulement

1. Vérifiez qu'il s'agit bien d'un bogue. Lisez la page de documentation du
   domaine concerné sur <https://mai-officiel.vercel.app/docs/>. Si mAICLI
   fonctionne comme documenté, dites-le à l'utilisateur au lieu d'ouvrir une
   issue.
2. Cherchez une issue existante avec
   `gh issue list --repo anomalyco/mai --state all --search "<keywords>"`.
   Si une issue correspond, donnez son URL à l'utilisateur et proposez
   d'ajouter ses détails là-bas au lieu d'en ouvrir une nouvelle.
3. Collectez les diagnostics standard ci-dessous. Comparez la version de mai
   avec la dernière version publiée
   (`gh release view --repo anomalyco/mai --json tagName`). Si l'utilisateur est
   en retard, demandez-lui de mettre à jour et vérifiez si le problème persiste.
4. Demandez uniquement les détails manquants nécessaires pour reproduire le
   problème ou comprendre son impact.
5. Rédigez l'issue au format standard ci-dessous.
6. Publiez-la avec GitHub CLI après confirmation du titre et du corps par
   l'utilisateur.

Ne publiez pas d'issue sans confirmation de l'utilisateur. Si GitHub CLI n'est
pas installé ou pas authentifié, expliquez le blocage et fournissez le titre et
le corps exacts de l'issue pour que l'utilisateur puisse l'envoyer depuis une
machine authentifiée ou un navigateur.

## Diagnostics standard

L'instantané des diagnostics d'exécution à la fin de ce skill contient déjà la
plupart de ces valeurs. Utilisez-le, et n'exécutez des commandes que pour les
valeurs qu'il marque comme indisponibles ou que l'utilisateur dit différentes,
par exemple quand le bogue concerne une autre installation.

Collectez ces valeurs quand c'est possible :

- version de mai : exécutez `mai --version`.
- Client : la TUI, l'application de bureau, `mai run`, l'application web ou un
  serveur démarré avec `mai serve`.
- Modèle et fournisseur : le fournisseur et l'identifiant de modèle utilisés au
  moment du problème, si le problème concerne un modèle.
- Système d'exploitation : exécutez `uname -a` sur les systèmes de type Unix, ou
  `ver` sous Windows.
- Terminal : inspectez `$TERM`, `$TERM_PROGRAM`, `$COLORTERM` et tout contexte
  d'application de terminal évident fourni par l'utilisateur.
- Shell : inspectez `$SHELL` sur les systèmes de type Unix, ou
  `%COMSPEC%`/`$ComSpec` sous Windows si c'est pertinent.
- Contexte d'installation/canal : indiquez s'il s'agit d'une version locale,
  dev, bêta ou publiée, si la sortie de version ou l'environnement le révèle.
- Plugins actifs : l'instantané liste uniquement les plugins de la configuration
  mai. Vérifiez aussi `plugins` dans `~/.config/mai/cli.json` pour les plugins de
  terminal, et les fichiers de plugins locaux sous `.mai/plugin/` ou
  `.mai/plugins/`. Notez les noms et versions des plugins, et indiquez si leur
  état n'a pas pu être déterminé.

Si une commande de diagnostic échoue, indiquez `Indisponible` avec la raison au
lieu de deviner.

## Journaux

mAICLI écrit ses journaux dans `mai.log` dans le répertoire de journaux indiqué
dans l'instantané, ou `mai-<channel>.log` pour les versions lancées depuis les
sources. Trouvez les lignes autour de l'échec, comme l'erreur et les quelques
lignes précédentes, et n'incluez que celles-ci, environ 40 lignes au maximum.
Ne joignez jamais un fichier de journal complet.

## Contexte propre à l'utilisateur

Recueillez les détails qui rendent l'issue exploitable :

- Ce que l'utilisateur essayait de faire.
- Ce qui s'est produit.
- Ce que l'utilisateur attendait.
- Les étapes de reproduction, idéalement minimales et numérotées.
- Les journaux, traces de pile, captures d'écran, sorties de terminal ou
  extraits de configuration pertinents.
- Si le problème se reproduit systématiquement, par intermittence ou une seule
  fois.
- Les changements récents éventuellement liés, comme une mise à jour de mai, une
  modification de configuration, l'installation d'un plugin, un changement de
  terminal ou d'espace de travail.
- Les contournements essayés et s'ils ont aidé.

N'incluez que ce qui aide à reproduire ou corriger le bogue. Les issues sont
publiques. Masquez les jetons, clés API, en-têtes d'autorisation, URL privées,
noms d'utilisateur dans les chemins et données confidentielles propres au
projet sauf si l'utilisateur dit explicitement que leur publication est sûre.
N'incluez pas de prompts, de texte de conversation ni de contenu de fichiers
sauf s'ils sont nécessaires pour reproduire le bogue et que l'utilisateur est
d'accord.

## Format de l'issue

Utilisez exactement cette structure sauf si le modèle d'issue du dépôt exige
autre chose :

```markdown
## Résumé

<!-- Une ou deux phrases décrivant le bogue et son impact. -->

## Environnement

- version de mai : <!-- valeur ou Indisponible : raison -->
- Client : <!-- TUI, bureau, run, web ou serve -->
- Modèle et fournisseur : <!-- fournisseur/modèle, ou Non concerné -->
- OS : <!-- valeur ou Indisponible : raison -->
- Terminal : <!-- valeur ou Indisponible : raison -->
- Shell : <!-- valeur ou Indisponible : raison -->
- Installation/canal : <!-- valeur ou Indisponible : raison -->
- Plugins actifs : <!-- liste, aucun trouvé ou Indisponible : raison -->

## Reproduction

1. <!-- étape -->
2. <!-- étape -->
3. <!-- étape -->

## Comportement attendu

<!-- Ce qui aurait dû se produire. -->

## Comportement réel

<!-- Ce qui s'est produit à la place. Incluez les erreurs exactes si disponibles. -->

## Contexte supplémentaire

<!-- Extrait de journal, extraits de configuration, captures d'écran, fréquence, contournements, issues liées. -->
```

Gardez le titre court et facile à rechercher. Préférez la forme :

```text
<domaine>: <échec ou symptôme précis>
```

Exemples : `tui: le dialogue des skills plante hors du fournisseur d'emplacement`,
`cli: la configuration locale du service écrit le nom de fichier de la version publiée`.

## Publication avec GitHub CLI

Utilisez GitHub CLI depuis le dépôt extrait quand c'est possible :

```sh
gh issue create --title "<title>" --body-file <file>
```

Écrivez d'abord le corps dans un fichier Markdown temporaire afin de préserver
les guillemets, les retours à la ligne, les journaux et les blocs de code. Si
l'issue appartient à un dépôt précis, utilisez `--repo owner/name`. Si les
étiquettes sont évidentes et que le dépôt les accepte, ajoutez `--label bug` ;
sinon, omettez les étiquettes plutôt que de deviner.

Après la publication, donnez à l'utilisateur l'URL de l'issue créée et
mentionnez les diagnostics qui étaient indisponibles.

### Hôtes sans interface et SSH

Si `gh` n'est pas authentifié sur un hôte sans interface ou en SSH, fournissez
quand même le titre et le corps exacts préparés pour que l'utilisateur puisse
l'envoyer depuis une machine authentifiée ou un navigateur sans configurer
d'identifiants sur l'hôte distant.

Si l'utilisateur veut authentifier `gh` sur cet hôte, faites-lui exécuter l'une
de ces commandes dans son propre terminal — n'exécutez jamais `gh auth login` à
sa place et ne lui demandez pas de coller un jeton dans le chat :

- **Flux d'appareil web (sans navigateur local requis) :**
  `gh auth login --web` (ou `GH_BROWSER=echo gh auth login --web` pour afficher
  l'URL au lieu de lancer un navigateur distant ou de terminal).
  `gh auth login` utilise le flux d'appareil de GitHub et n'a pas d'option
  `--port` : après l'affichage d'un code à usage unique, appuyer sur Entrée
  lance l'attente pour que l'utilisateur termine la connexion sur
  <https://github.com/login/device> dans un navigateur sur un autre appareil.
- **Jeton via une variable d'environnement (envoi manuel) :** si `GH_TOKEN` est
  déjà défini dans un shell, l'utilisateur peut envoyer lui-même l'issue
  confirmée avec `gh issue create` dans ce shell. Un service d'arrière-plan
  mAI Code en cours d'exécution n'héritera pas des variables définies plus tard
  dans le shell de l'utilisateur (`gh` recommande `GH_TOKEN` pour un usage sans
  interface et des jetons d'accès personnels à portée limitée ; voyez
  `gh help environment`).
- **Jeton PAT classique stocké via l'entrée standard :**
  `gh auth login --with-token < <token-file>` (PAT classique avec les portées
  minimales `repo`, `read:org` et `gist`).
