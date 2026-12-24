# Architecture du pont unique CLI ↔ mAI Web

Cette note répond à l'exigence **P0-1 / P0-2 / P0-3** : cartographie des flux réels entre mAI Web, le relais distant chiffré et l'appareil local, inventaire de suppression des interfaces locales du fork `apps/code` et gouvernance des feature flags.

> Cette architecture remplace officiellement la décision antérieure du 14 décembre (« Desktop Option 2 : UI SolidJS embarquée dans le shell »). **mAI Web** est l'unique interface graphique ; le **CLI `mai`** (session ligne, commandes françaises, service headless et protocole ACP) est l'unique pont côté appareil.

---

## 1. Flux de données et autorité

```
mAI Web / Desktop Web
   │  Cookie session (≤ 7 j) / SSE proxy / REST
   ▼
Serveur applicatif mAI (Next.js App Router)
   ├── Stockage persistant : Chat, Message_v2, AgentRun, CliDevice, CliDeviceRoot,
   │                         CliDeviceSession (30 j), SyncedRunArtifact (90 j),
   │                         CliSyncTombstone, CliRemoteAudit
   ├── Gateway Cloud MCP (/api/code/mcp/*) : exécution des outils Plugins/Apps OAuth
   │   (jetons OAuth chiffrés côté serveur, jamais transmis à l'appareil)
   └── Relais distant signé (/api/code/remote/*)
         │  URL de relais chiffrée côté serveur (jamais envoyée au navigateur)
         │  Signature HMAC/Ed25519 + nonce + fenêtre ±60 s
         ▼
      Tunnel distant chiffré (route aléatoire par appareil)
         │  Boucle locale authentifiée
         ▼
      Service local (`mai serve --service` ou session CLI active)
         ├── Moteur Agent/Plan (mode Plan lecture seule verrouillé)
         ├── Confinement fichiers : racines autorisées canonicalisées,
         │   denylist sensible (.ssh, .gnupg, profils…), .gitignore, .env masqué
         └── Outils locaux (fichiers, shell, git, checkpoint pré-run)
```

### Où vit chaque donnée ?

| Donnée | Source de vérité | Rétention & bornes |
|---|---|---|
| Historique des messages (Chat, Agent, Plan, May) | Stockage persistant (`Chat`, `Message_v2`), répliqué de manière idempotente depuis/vers le CLI | Permanent jusqu'à suppression (tombstone propagée, fichiers locaux intacts) |
| Fil May | Singleton `Chat(mode='may')` cloud uniquement | Aucune copie locale, aucun accès disque hors pièce jointe explicite |
| Étapes, diffs et sorties de commandes synchronisés | Stockage persistant (`SyncedRunArtifact`) | 90 jours puis purge (UI affiche « Diff expiré ») ; caps 256 Ko diff / 64 Ko sortie |
| Fichiers du projet | Disque de l'appareil uniquement | **Jamais** copiés dans le Cloud (sauf livrable Plan `~/.mai/plan/*.md` et pièces jointes explicites) |
| Checkpoints pré-run Agent | Appareil local uniquement | Annulation du dernier run entier avec détection de conflit avant restauration |
| Tokens OAuth Plugins / Applications | Coffre serveur (`MCP_ENCRYPTION_KEY`) | Ne descendent jamais sur l'appareil |
| Clé privée d'appareil (Ed25519) | Appareil local (`0600`) | Jamais exportée ; seule la clé publique et son empreinte sont enregistrées |
| URL du tunnel & secret de relais | Stockage serveur chiffré (`MCP_ENCRYPTION_KEY`) | Jamais exposés au navigateur, aux logs publics ni à l'audit utilisateur |

---

## 2. Sécurité workspace-trust (prérequis SEC-1 à SEC-4)

- **Workspace-trust** : aucun serveur MCP ni plugin déclaré dans un dossier projet n'est auto-exécuté à l'ouverture ; aucune config projet ne peut élargir les permissions ni contourner le mode Plan lecture seule ni rediriger `providers.mai.settings.baseURL`.
- **Environnement des sous-processus** : le JWT de session mAI reste en mémoire et est systématiquement purgé de l'environnement de tout sous-processus shell/PTY/outil.
- **Confinement fichiers** : canonicalisation `realpath`, denylist dure multi-OS, respect de `.gitignore` et fichiers cachés en distant, contenu des `.env` jamais lu (noms de variables uniquement).
- **Invariants non négociables** : `--auto`/`--yolo` sont activables uniquement sur l'appareil (jamais depuis le Web), visibles en permanence et journalisés, et ne lèvent jamais l'approbation pour suppression/destructif/sensible, paiement, envoi externe ou changement de permissions/sécurité.

---

## 3. Inventaire des packages `apps/code/packages/` (P0-2)

Aucun module de mAI Web (`app/`, `components/`, `lib/`, `hooks/`, `apps/desktop/`) n'importe `@mdevs/mai-*`.

- **Packages UI locaux retirés en Phase 8** : `app`, `gui-plugins`, `session-ui`, `patchmark`, `tui`, `ui`, `latex`, `merman`, `locale`, `nav-menus`, `theme` (ainsi que `mini`, `web-ui.ts`, `app-assets.ts`, `app-archive.ts` dans `cli`, et `src/gui/` + `src/tui/` dans `plugin`, et `local-runtime-view.ts` dans `apps/desktop`).
- **Packages headless conservés** : `cli`, `server`, `core`, `ai`, `auth`, `client`, `codemode`, `protocol`, `schema`, `sdk`, `plugin` (headless), `plugin-browser` (utilisé par `core`), `util`, `script`, `http-recorder`, `httpapi-codegen`, `simulation`.
- **Conservés hors `apps/code`** : `apps/desktop` (enveloppe mAI Web + terminal CLI), mAI Pulse, protocole **ACP headless** (`apps/code/packages/cli/src/acp/`).

---

## 4. Systèmes pris en charge (CLI-D42)

Les 12 cibles vérifiées dans `apps/code/packages/cli/script/build.ts` sont conservées sans retrait ni ajout silencieux :
- **Linux (glibc)** : `arm64`, `x64`, `x64-baseline`
- **Linux (musl)** : `arm64`, `x64`, `x64-baseline`
- **macOS (`darwin`)** : `arm64`, `x64`, `x64-baseline`
- **Windows (`win32`)** : `arm64`, `x64`, `x64-baseline`

---

## 5. Feature flags (P0-3)

Déclarés dans `lib/features/cli-bridge-flags.ts` (désactivables par variable d'environnement ou `MAI_FEATURE_FLAGS` sans migration) :

| Flag | Variable d'environnement | Défaut |
|---|---|---|
| `cli.may` | `FEATURE_CLI_MAY` | `true` |
| `cli.plugins` | `FEATURE_CLI_PLUGINS` | `true` |
| `cli.devices` | `FEATURE_CLI_DEVICES` | `true` |
| `cli.remoteControl` | `FEATURE_CLI_REMOTE_CONTROL` | `false` |
| `cli.remoteLiveView` | `FEATURE_CLI_REMOTE_LIVE_VIEW` | `false` |
