# Ordinateur cloud de May (`lib/may/computer/`)

Documentation technique et opérationnelle de l'ordinateur cloud de May dans mAI `1.0.0`.

## 1. Contrainte matérielle et isolation

- **1 VM Instabox unique**, **20 Go de stockage total partagés** entre système/outils (6–8 Go cible), image Docker de base unique `mai-may-computer:1.0.0` (2–3 Go cible), caches agressivement nettoyés et espaces utilisateurs actifs.
- **Marge de sécurité obligatoire** : au moins **2 Go libres** en permanence. À l'approche du seuil (`17 Go` utilisés), `storage.ts` déclenche le nettoyage des caches puis l'éviction LRU des espaces inactifs les plus anciens.
- Chaque utilisateur s'exécute dans un conteneur Docker isolé (`may-u-<sha256_prefix>`) : non-root (`1000:1000`), racine en lecture seule, seul `/workspace` modifiable (plafond **1 Go**, non réservé), `--cap-drop=ALL`, `no-new-privileges`, limites CPU/RAM/PIDs, aucun socket Docker, aucun montage hôte, aucun secret dans la VM.

## 2. Modules (`lib/may/computer/`)

| Module | Rôle |
|---|---|
| `constants.ts` | Constantes partagées client/serveur (20 Go, 2 Go marge, 1 Go espace, 7 j, 5 min) |
| `instabox-client.ts` | Client REST typé `https://api.instabox.sh` (`X-API-Key`, `Idempotency-Key` sur `suspend`/`resume`, jamais sur `exec`) |
| `broker.ts` | Point d'entrée unique : gardes forfait/état/incident, audit, filtrage erreurs |
| `health.ts` | Télémétrie VM, détection panne/suppression (`MayComputerIncident`), notification utilisateurs, aucune recréation auto |
| `sessions.ts` | Conteneurs isolés, démarrage à la demande, réveil VM, arrêt après inactivité |
| `storage.ts` | Budget 20 Go, nettoyage caches, éviction LRU, réserve 2 Go |
| `workspace.ts` | Espaces 1 Go, avertissements J-1 et purge J+7, effacement, suppression immédiate au downgrade Free |
| `files.ts` | Validation MIME/magic-bytes (refus exécutables), scan AV optionnel, sauvegarde Bibliothèque S3 |
| `browser.ts` | Chromium headless profil vierge par tâche, blocage SSRF/auth/paiement/CAPTCHA |
| `terminal.ts` | Commandes libres bornées (5 min, sortie bornée), protection réseau privé, détection abus |
| `queue.ts` | Concurrence dynamique, file équitable corrigée par usage récent, ralentissement anti-abus |
| `journal.ts` | Journal 7 jours lecture seule (étapes résumées + sites visités, aucune commande brute) |
| `tools.ts` | 12 outils structurés exposés au modèle May + outil lecture seule pour briefings/veilles |
| `live-control.ts` | Orchestration du contrôle interactif en direct (verrous de prise de contrôle, état session, migration `0142_may_computer_live_control.sql`) |
| `live-daemon.ts` | Liaison avec le daemon navigateur (`scripts/may-computer/browser-daemon.mjs`) pour streaming d'écran et saisie |
| `live-schemas.ts` | Schémas Zod de validation des événements souris/clavier/terminal/contrôle |

## 3. Routes API de contrôle en direct

- Côté May : `/api/may/computer/live`, `/api/may/computer/control`, `/api/may/computer/input`, `/api/may/computer/screen`.
- Côté Computer partagé : `/api/computer/live`, `/api/computer/control`, `/api/computer/input`, `/api/computer/screen`, `/api/computer/browser-data/export`, `/api/computer/browser-data/clear`.
- Composants UI : `components/computer/` (`computer-screen-viewer.tsx`, `computer-status-badge.tsx`, `computer-terminal-view.tsx`, `computer-workspace-panel.tsx`) et hook `hooks/use-computer-live.ts`.

## 4. Exploitation et administration

- CLI d'administration : `bun admin may-computer` (et `bun admin may-computer resolve`).
- Scripts SSH VM : `scripts/may-computer/` (`diag.sh`, `cleanup-disk.sh`, `update-runtime.sh`, `smoke-test.sh`, `RUNBOOK.md`).
- API d'administration : `GET`/`POST /api/admin/may-computer` (aucun contenu utilisateur ni commande brute exposé).
