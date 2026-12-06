# @mdevs/ui

Bibliothèque React et TypeScript de composants d'interface Liquid Glass. Version **0.9.6** :
**132 primitives** et **1 080 composants métier** répartis en **108 domaines**,
chaque domaine exposant dix familles d'affichage et un modèle typé.

## Installation

```bash
pnpm add @mdevs/ui
# ou
npm install @mdevs/ui
```

```tsx
import { ThemeProvider, Button, GlassCard } from "@mdevs/ui";
import "@mdevs/ui/styles.css";

<ThemeProvider theme="system">
  <GlassCard title="Bienvenue">
    <Button>Continuer</Button>
  </GlassCard>
</ThemeProvider>
```

## Utiliser

React et React DOM 18.3 ou 19 sont des pair dependencies ; `radix-ui` est une
dépendance du paquet. Importer `@mdevs/ui/styles.css` **une seule fois**, au
niveau global. Aucune configuration Tailwind ni fournisseur CSS-in-JS n'est
nécessaire.

Encadrer les composants par un `ThemeProvider` : les jetons visuels restent sur
`.md-root` et ne modifient pas le thème de l'hôte. Sans provider, les tokens ne
sont pas définis. Les superpositions portalisées suivent le thème via
`PortalScope`, qui recopie thème, variante, accent, rayon, verre et les variables
`--*` passées à `ThemeProvider.style` — une variable définie seulement dans une
règle CSS sur le wrapper ne suit pas son portail.

Les composants ne transportent **ni validation, ni autorisation, ni réseau** :
valeurs, état métier, appels et persistance restent à la charge du projet hôte.
Un composant n'est pas une garde serveur.

## Référence

- [Manifeste des exports](catalog/manifest.json) · [Index de la documentation](catalog/docs/README.md)
- [Guides par domaine](catalog/) · [Règles d'intégration](AGENTS.md) · [Tokens et conventions](STYLE.md)
- Guides ciblés : formulaires (`catalog/docs/FORM_PATTERNS.md`), superpositions
  (`OVERLAYS.md`), accessibilité (`ACCESSIBILITY.md`), limites (`LIMITATIONS.md`)

Vérifier le manifeste et les déclarations `.d.ts` de `dist/` avant de supposer un
export ou un contrat de props. Les licences sont dans `LICENSE` et
`LICENSE-INTER.txt` (Inter variable 4.1, redistribuée avec son `metadata.json`).
