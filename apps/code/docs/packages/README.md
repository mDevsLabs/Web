# Fiches par paquet

Une fiche par paquet de `apps/code/packages`, groupées par famille : socle,
interfaces, rendu, outillage. La carte structurelle est dans
[`../ARBORESCENCE.md`](../ARBORESCENCE.md).

| Paquet            | Rôle                                                   | Fiche                                      |
| ----------------- | ------------------------------------------------------ | ------------------------------------------ |
| `schema`          | Contrats wire et stockage, sûrs côté navigateur        | [`schema.md`](schema.md)                   |
| `protocol`        | Surface HTTP en `Effect HttpApi`, source d'OpenAPI     | [`protocol.md`](protocol.md)               |
| `server`          | Serveur local `mai serve`, SSE, routes mAI             | [`server.md`](server.md)                   |
| `core`            | Moteur : sessions, outils, permissions, MCP, SQLite    | [`core.md`](core.md)                       |
| `ai`              | Protocoles de modèle et fournisseur `mai`              | [`ai.md`](ai.md)                           |
| `auth`            | OTP mAI, jeton de session, base d'API, nettoyage d'env | [`auth.md`](auth.md)                       |
| `client`          | Client du serveur (Promise, Effect, Solid)             | [`client.md`](client.md)                   |
| `sdk`             | SDK public et exécution isolée                         | [`sdk.md`](sdk.md)                         |
| `plugin`          | SDK de greffons (serveur, TUI, fenêtre)                | [`plugin.md`](plugin.md)                   |
| `plugin-browser`  | Navigateur intégré : proxy, tunnel, sortie             | [`plugin-browser.md`](plugin-browser.md)   |
| `codemode`        | Exécution de code confinée sur outils décrits          | [`codemode.md`](codemode.md)               |
| `util`            | Utilitaires partagés (uuid, chemins, verrous)          | [`util.md`](util.md)                       |
| `http-recorder`   | Cassettes HTTP/WebSocket déterministes                 | [`http-recorder.md`](http-recorder.md)     |
| `httpapi-codegen` | Génération de code depuis `HttpApi`                    | [`httpapi-codegen.md`](httpapi-codegen.md) |
| `script`          | Assistants de build partagés (pack, surlignage)        | [`script.md`](script.md)                   |
| `simulation`      | Scénarios reproductibles et serveur de contrôle        | [`simulation.md`](simulation.md)           |
| `app`             | Interface Web et de bureau (SolidJS + Vite)            | [`app.md`](app.md)                         |
| `session-ui`      | Composants de session : timeline, markdown, outils     | [`session-ui.md`](session-ui.md)           |
| `ui`              | Design system : composants, styles, mouvement, i18n    | [`ui.md`](ui.md)                           |
| `tui`             | Interface terminal (OpenTUI + Solid)                   | [`tui.md`](tui.md)                         |
| `cli`             | Binaire `mai` : commandes, services, mise à jour       | [`cli.md`](cli.md)                         |
| `desktop`         | Enveloppe Electron                                     | [`desktop.md`](desktop.md)                 |
| `gui-plugins`     | Greffons d'interface intégrés                          | [`gui-plugins.md`](gui-plugins.md)         |
| `latex`           | Rendu LaTeX en terminal                                | [`latex.md`](latex.md)                     |
| `merman`          | Rendu de diagrammes Mermaid                            | [`merman.md`](merman.md)                   |
| `patchmark`       | Markdown en flux, réparé au vol                        | [`patchmark.md`](patchmark.md)             |
| `locale`          | Locales, négociation, cookie, RTL                      | [`locale.md`](locale.md)                   |
| `nav-menus`       | Menus de navigation : marque et styles                 | [`nav-menus.md`](nav-menus.md)             |
| `theme`           | Thèmes du terminal                                     | [`theme.md`](theme.md)                     |

## Lire une fiche

Les fiches suivent un plan commun : rôle, structure de `src/`, commandes du
`package.json` telles quelles, puis règles et pièges. Les sous-chemins
`exports` ne figurent que sur les fiches des paquets qui en déclarent.

Une fiche ne remplace pas le `AGENTS.md` du paquet quand il existe : celui-ci
fait autorité pour sa zone.
