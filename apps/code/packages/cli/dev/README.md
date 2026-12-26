# Point d'entrée Vite de la TUI

Depuis la racine du dépôt :

```sh
bun run dev:vite:live /path/to/project
```

Cette commande utilise la CLI normale et sa vraie TUI à travers Vite et `solid-refresh`. Pour un serveur explicite ou un backend privé, utilisez `dev:vite` avec respectivement `--server URL` ou `--standalone`. `dev:vite` seul s'appuie sur la découverte de service habituelle de la CLI ; `dev:vite:live` se connecte explicitement au serveur installé sans le remplacer.

- Les modifications de composants sont rechargées à chaud par le mécanisme Solid refresh existant.
- Les rechargements complets attendent le nettoyage de la TUI et restaurent la route courante : la session sélectionnée, l'espace de travail de l'accueil ou la page de plugin. Ils ne conservent ni les brouillons du composeur ni les autres états locaux aux composants, et ne rejouent pas les prompts de lancement, les prompts de route, `--continue` ni `--fork`.
- Corriger une erreur de syntaxe relance un rechargement échoué. Le backend reste actif.
- Les composants rechargeables disposent de barrières d'erreur locales. Un échec de rendu pendant une mise à jour à chaud déclenche un unique rechargement complet de l'interface. Si le nouveau rendu échoue aussi, l'erreur s'affiche dans la boîte de dialogue partagée, au thème courant, au lieu de provoquer une boucle de rechargement. Seule la dernière erreur est affichée. Échap la ferme ; un enregistrement réessaie les composants en échec. L'état des composants remontés peut tout de même être réinitialisé, surtout lorsque plusieurs composants partagent un fichier modifié.
- Les changements de lanceur, de configuration ou de dépendances imposent de redémarrer le client de développement.

`vite.ts` enregistre un module d'exécution Bun qui fournit le lanceur Vite à l'import statique existant `@mdevs/mai-tui` de la CLI. Cet enregistrement n'a lieu que dans le lanceur de développement ; les gestionnaires de production et leur graphe d'importation restent inchangés. `tui.ts` gère Vite et le cycle de vie de la TUI. `entry.ts` charge le vrai code source de l'application à travers Vite. `host.js` garde la gestion du cycle de vie hors du cache de modules rechargeable de Vite. Aucune modification des gestionnaires de la CLI, des composants de la TUI ni des routes de production n'est nécessaire.

`refresh.ts` confie le remplacement des composants au `solid-refresh` standard, en entourant chaque proxy de composant renvoyé de l'ErrorBoundary standard de Solid. Il préserve l'identité des contextes enregistrés pendant l'évaluation des modules : le lanceur natif de Vite peut réévaluer des dépendances cycliques sans appeler leurs fonctions d'acceptation HMR, ce qui est trop tard pour la correction des contextes standard. `refresh-runtime.d.ts` fournit les types de l'export profond d'exécution existant du paquet.

Vite redirige les imports du contexte de route de la TUI vers `route.tsx`, une enveloppe du véritable fournisseur réservée au développement. Elle enregistre des instantanés simples des routes dans le `host.js` externe, y compris l'emplacement imbriqué de l'accueil et les données des pages de plugins. Le code des routes de production reste inchangé. La récupération n'est armée que pour une mise à jour à chaud, consommée avant de demander un rechargement complet, puis désarmée quand la mise à jour se stabilise ou que le rechargement complet commence.

Le point d'entrée initialise l'affichage des erreurs après le chargement du graphe de l'application, car les modules partagés de dialogue et de thème utilisent eux-mêmes le mécanisme de rechargement.

Testé sous Linux avec Bun : rendu de l'application complète, HMR des messages et de la palette, conservation des brouillons, rechargement complet et récupération après erreur dans un terminal natif. Les plugins externes chargés nativement restent expérimentaux lors des rechargements complets, car leurs correspondances d'exécution, valables pour la durée du processus, peuvent conserver une ancienne génération de Solid.
