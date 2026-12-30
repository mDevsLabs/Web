# Dépendances upstream assumées (`apps/code`)

`apps/code` est un fork interne maintenu sous licence MIT. Les dépendances
internes ci-dessous conservent leur nom de paquet npm d'origine afin de ne pas
casser la résolution, les binaires natifs ni le suivi de compatibilité amont :

| Paquet | Rôle | Pourquoi le nom est conservé |
| --- | --- | --- |
| `@opencode/pty` | PTY persistant CLI/serveur | Binaire natif publié sous ce scope |
| `@opentunnel/client` | Tunnel distant CLI | Client publié sous ce scope |
| `@opentui/core`, `@opentui/keymap`, `@opentui/solid` | Moteur TUI du terminal | Écosystème UI terminal amont |
| `@anomaly/tear` | Tests basés sur modèles | Dépendance de test interne |
| `@hona/strobe` | Instrumentation / outillage interne | Dépendance de dev interne |

## Règle de visibilité produit

Aucun de ces noms ne doit apparaître dans l'interface utilisateur, la
documentation publique (`/site/docs`, `lib/content/`) ni dans les champs
publics (`description`, `keywords`) des paquets `@mdevs/*`. Le job manuel
`upstream-sync-check` dans `.github/workflows/build.yml` reste conservé comme
outil de maintenance du fork.

## Dépendances bêta en production

Suivies dans `AGENTS.md` § 11.5 (`next-auth` `5.0.0-beta.32`, uniquement des
imports de type `Session` ; `react-data-grid` `7.0.0-beta.64`, utilisé par
`projects` et `sheet-editor`). Sortie : attendre une version stable compatible
ou planifier la migration dans un chantier dédié (Q8).
