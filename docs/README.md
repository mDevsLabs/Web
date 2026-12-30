# Documentation mAI

Trois espaces, classés par partie du dépôt. Les règles transversales — forfaits,
migrations, conventions de code — sont dans [AGENTS.md](../AGENTS.md), à la
racine. **Une page documentaire qui diverge du code a tort** : vérifiez la
source avant d'appliquer une instruction.

| Espace | Ce qu'il couvre | Entrée |
| --- | --- | --- |
| `1-web` | Application Web, modes Chat/Agent/Plan/May, mAI Voice, mAI Tools, Agent, sécurité, intégrations | [mAI Web](1-web/README.md) |
| `2-vibe` | Source autonome de Vibe et son port sous `/vibe` | [Vibe](2-vibe/README.md) |
| `5-site` | Site officiel autonome et son port sous `/site` | [Site officiel](5-site/README.md) |

Chaque espace porte son propre `AGENTS.md` : ce sont les règles impératives du
domaine, à lire **avant** toute modification dans le dossier correspondant.

## Organisation des médias

- Les médias (captures, démonstrations) vivent à côté du guide qui les cite, pas
  dans un dépôt commun.
- La documentation technique publique et les fiches modèles affichées sur
  `/site/docs` vivent dans [`lib/content/documentation/`](../lib/content/documentation/).

## Précaution de lecture

Cette documentation décrit des périmètres qui ne se recouvrent pas : le build Next
racine, les applications de `apps/` (membres du workspace pnpm racine, mais
exclues du `tsconfig.json` et du Biome racine) et les paquets de `packages/`. Une
commande ou une règle prise dans le mauvais projet échoue silencieusement — ou
pire, s'applique au mauvais arbre. Vérifiez le chemin avant d'exécuter.

## Numérotation des espaces

Les dossiers `3-*` et `4-*` historiques ont été consolidés / retirés (voir
l'historique du dépôt) ; `4-code` sert désormais de point d'entrée vers
[`apps/code/docs/README.md`](../apps/code/docs/README.md).

## Conventions de casse des nouveaux fichiers

- Racine Web (`app/`, `components/`, `lib/`, `hooks/`) : **kebab-case** pour
  tous les nouveaux fichiers (les fichiers PascalCase de `components/vibe/`
  sont un héritage du port et ne sont pas renommés en masse).
- `apps/vibe/src/` : **PascalCase** pour les composants/pages, **camelCase**
  pour les services/hooks.
- `apps/code/packages/ui/` : **kebab-case** partout.
