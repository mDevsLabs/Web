# `plugin-browser` — `@mdevs/mai-plugin-browser`

Navigateur intégré : proxy, tunnel, politique de sortie, prévisualisation de
fichiers et outils exposés à l'agent.

|             |                                      |
| ----------- | ------------------------------------ |
| Dossier     | `packages/plugin-browser`            |
| Typecheck   | `bun run typecheck` (projet de test) |
| Tests       | `bun run test`                       |
| Publication | `publishConfig.access: public`       |

## Structure

| Fichier                                                           | Rôle                                                       |
| ----------------------------------------------------------------- | ---------------------------------------------------------- |
| `proxy.ts`, `proxy-machine.ts`                                    | Proxy HTTP et son cycle de vie.                            |
| `tunnel.ts`, `tunnel-machine.ts`, `tunnel-host.ts`                | Tunnel et hôte du tunnel.                                  |
| `egress-policy.ts`                                                | Destinations autorisées.                                   |
| `machine.ts`                                                      | États de la connexion.                                     |
| `files.ts`, `preview-path.ts`, `wildcard.ts`                      | Fichiers servis, chemins de prévisualisation, jokers.      |
| `stream.ts`, `stream-mux.ts`, `stream-wire.ts`                    | Multiplexage des flux.                                     |
| `rpc.ts`, `workspace.ts`, `connection.ts`, `skill.ts`, `tools.ts` | Pont RPC, espace de travail, compétence et outils exposés. |

## Commandes

```bash
bun run test
bun run typecheck
bun run build
bun run pack
```

## Règles et pièges

- La politique de sortie est la barrière de sécurité : une destination hors
  politique est refusée, pas seulement filtrée à l'affichage.
- Un tunnel expose le serveur : il demande une confirmation explicite côté CLI.
- Les flux sont multiplexés et bornés ; ne pas ouvrir un flux par requête sans
  passer par `stream-mux`.

## Voir aussi

- [`gui-plugins.md`](gui-plugins.md), [`plugin.md`](plugin.md)
