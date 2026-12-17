# mAI Code

**mAI Code** est l'outil de développement assisté par agent de la plateforme mAI.
Ce dossier contient le moteur, le serveur local, la CLI et la TUI, l'interface
Web et l'application de bureau.

- **Version** : lue dynamiquement depuis [`package.json`](package.json).
- **Origine & licence** : environnement maintenu par **mDevsLabs**, distribué sous licence MIT. Voir [`LICENSE`](LICENSE) et [`NOTICE.md`](NOTICE.md).
- **Adaptation mAI** : un seul fournisseur d'IA (`mai`), une seule
  authentification (OTP mAI + jeton de session), un seul catalogue de modèles.
  Aucune clé fournisseur tierce.
- **Gestionnaire** : dépendances installées par le workspace pnpm racine (`apps/code/packages/*` en fait partie, sans lockfile propre) ; Bun 1.4.4 exécute les tests et les builds natifs. Orchestration Turbo.

## Démarrer

Depuis la racine du dépôt (`pnpm install` couvre aussi `apps/code/packages/*`) :

```bash
cd apps/code
bun run dev          # CLI + TUI depuis les sources
bun run dev:web      # interface Web (Vite)
bun run dev:desktop  # application Electron
```

Interface locale complète (deux processus) :

```bash
bun dev serve --port 4096                    # serveur d'arrière-plan
(cd packages/app && bun dev -- --port 4444)  # puis http://localhost:4444
```

Vérifications : `pnpm run check` (Biome), `pnpm run typecheck` et
`pnpm run typecheck:tsc` depuis `apps/code` — ou depuis la racine `pnpm check:code`
et `pnpm typecheck:code`. Bun 1.4.4 exécute les tests et les builds natifs ; les
tests se lancent **dans le paquet** (`cd packages/core && bun run test`) :
`bun run test` à cette racine échoue volontairement.

## Installation CLI (utilisateur final)

```bash
curl -fsSL https://mai-officiel.vercel.app/install.sh | bash
```

## Mode Dev & synchronisation amont

- **Application / Desktop** : route `/dev` (`Cmd/Ctrl + Shift + D`) avec diff 3-voies, commandes sauvegardées et lancement du prompt IA.
- **TUI** : commande slash `/dev`.
- **CLI** : `mai dev status`, `mai dev sync`, `mai dev commands`.

## Lire la suite

| Document                                                     | Contenu                                                                                              |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| [`AGENTS.md`](AGENTS.md)                                     | Règles impératives pour les agents : outils, fournisseur unique, auth, tests, génération, interdits. |
| [`docs/README.md`](docs/README.md)                           | Description du dépôt : architecture, commandes, paquets, auth, quotas.                               |
| [`docs/ARBORESCENCE.md`](docs/ARBORESCENCE.md)               | Carte dossier par dossier.                                                                           |
| [`docs/PRODUIT.md`](docs/PRODUIT.md)                         | Forfaits, quota hebdomadaire, routes `/api/code`, erreurs.                                           |
| [`docs/packages/`](docs/packages/README.md)                  | Une fiche par paquet.                                                                                |
| [`../../docs/4-code/README.md`](../../docs/4-code/README.md) | Vue produit, intégration à mAI Desktop, synchronisation amont.                                       |

## Licence

Licence MIT. Voir [`LICENSE`](LICENSE) et [`NOTICE.md`](NOTICE.md).
