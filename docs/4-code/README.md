# mAI Code et mAI CLI (`apps/code`)

Point d'entrée racine vers la documentation de **mAI Code** et du binaire
**`mai`** (mAI CLI). La documentation technique de référence vit directement
dans [`apps/code/docs/README.md`](../../apps/code/docs/README.md).

## Emplacement

| Composant | Chemin |
| --- | --- |
| Code source et paquets (`@mdevs/mai-*`, `@mdevs/cli`) | `apps/code/packages/` |
| Documentation détaillée du moteur et des paquets | `apps/code/docs/` |
| Règles impératives pour agents | `apps/code/AGENTS.md` |
| Inventaire des dépendances upstream assumées | [docs/1-web/DEPENDANCES_UPSTREAM.md](../1-web/DEPENDANCES_UPSTREAM.md) |

## Commandes depuis la racine

Les paquets `apps/code/packages/*` sont membres du workspace pnpm racine :
l'installation se fait uniquement à la racine (`pnpm install`).

```sh
pnpm dev:code          # Lance la CLI/TUI depuis les sources
pnpm check:code        # Biome (apps/code/biome.jsonc)
pnpm typecheck:code    # Vérification TypeScript de tous les paquets
pnpm build:code        # Compile le binaire CLI `mai` (nécessite Bun)
```
