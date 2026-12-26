# Modèle du cache de prompts

La stabilité du cache de prompts est essentielle. Un fournisseur met en cache le préfixe de chaque requête, et le moindre octet modifié dans ce préfixe fait repayer tout le prompt à la requête suivante. `prompt-cache.tear.ts` encode le contrat que le système d'instructions respecte vis-à-vis du cache, et il devrait rarement changer. Assouplir un invariant ou ajouter une reconstruction autorisée demande une décision délibérée et la preuve que le changement est inévitable.

## Ce que le test pilote

`harness.ts` exécute le vrai moteur de session, les vraies sources d'instructions et leur état sur une seule base de données, avec un faux fournisseur qui enregistre chaque requête et la compile dans le corps qui serait envoyé. Le test choisit des séquences, issues d'une graine, comprenant :

- des étapes, dont un tour où un appel d'outil modifie `AGENTS.md` entre deux appels au modèle ;
- l'ajout, le retrait, l'épinglage, le désépinglage et la redescription d'outils du Code Mode, au premier niveau ou dans un espace de noms ;
- le rattachement et le détachement de serveurs MCP, la modification de leurs instructions et la coupure intermittente d'un serveur entre deux étapes ;
- des changements d'`AGENTS.md`, des changements d'agent (build, Plan, un agent avec ses propres instructions), le passage à une nouvelle date et l'écoulement des heures ;
- la désactivation et la réactivation du Code Mode, le compactage, les bifurcations et les retours en arrière ;
- des redémarrages du processus (état rechargé depuis la base) et des changements d'ordre de chargement des plugins.

## Invariants

Vérifiés sur les octets de la requête au fournisseur après chaque étape :

1. **prefix-stable** : chaque requête renvoie à l'octet près les messages de la précédente, puis ajoute à la suite. Un texte ajouté au dernier message déjà envoyé compte comme un ajout, puisque les fournisseurs mettent en cache un préfixe de jetons. Un retour en arrière conserve le préfixe jusqu'au prompt concerné, et la première requête d'une bifurcation conserve celui de son parent jusqu'au point de bifurcation.
2. **view-equals-truth** : la base de référence de la requête, complétée dans l'ordre par les avis de mise à jour qu'elle contient, est égale à une lecture neuve de chaque source d'instructions. Une différence que la source n'afficherait pas ne compte pas.
3. **no-op-silence** : un avis ne nomme que les sources qu'une action a pu changer. Une coupure terminée avant l'étape suivante et un réordonnancement de plugins n'envoient rien.
4. Aucune contradiction après un retour en arrière ou une bifurcation : la session bifurquée et la session revenue en arrière respectent les points 2 et 3 comme les autres.
5. **restart-determinism** : après un redémarrage, les points 1 et 3 restent vrais comme si de rien n'était.

## Reconstructions autorisées

Comptées comme des événements `allowed-rebuild`, jamais comme des échecs :

- **compactage** : l'historique antérieur devient un résumé et la base d'instructions est recalculée ;
- **définitions d'outils** : l'ensemble des outils appelables directement a changé (Code Mode désactivé ou activé, ou permissions d'un agent modifiant les outils directs quand le Code Mode est désactivé). Les définitions d'outils précèdent tout le reste dans une requête et le prompt système nomme les outils directs : le cache ne peut donc pas être conservé. La conversation qui suit le prompt système reste vérifiée.

Un déploiement qui change le rendu des instructions, ainsi que le décodage d'un catalogue stocké dans l'ancien format, reconstruisent aussi la base une fois. Ces cas ne sont pas modélisés ici.

## Exécution

Depuis `packages/core` :

```sh
bun run test:tear  # le budget à graines fixes exécuté par la CI
bun run test:tear:long    # dix minutes de graines
bunx tear test test/instructions/cache/prompt-cache.tear.ts --replay <token>
```
