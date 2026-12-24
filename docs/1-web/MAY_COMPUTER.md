# Ordinateur cloud de May (`lib/may/computer/`)

Documentation fonctionnelle et applicative de l'ordinateur cloud de May dans mAI `1.0.0`.

## 1. Isolation et limites produit

- Chaque compte exécute ses tâches dans un environnement d'exécution isolé sans
  privilèges administrateur, avec système racine en lecture seule et répertoire
  de travail temporaire dédié (`/workspace`).
- **Espace temporaire** : plafond de **1 Go** par compte, expiration automatique
  après **7 jours** (avec avertissement préalable) et suppression immédiate lors
  d'un retour au forfait Free.
- **Sécurité** : aucun secret utilisateur n'est injecté dans l'environnement
  d'exécution ; les exécutables sont refusés et tous les fichiers entrants ou
  sortants sont contrôlés.

## 2. Modules (`lib/may/computer/`)

| Module | Rôle |
|---|---|
| `constants.ts` | Constantes partagées client/serveur (plafond 1 Go, rétention 7 j, délai 5 min) |
| `instabox-client.ts` | Adaptateur client REST typé vers l'environnement d'exécution isolé |
| `broker.ts` | Point d'entrée unique : gardes forfait/état/incident, audit, filtrage des erreurs |
| `health.ts` | Détection d'incident (`MayComputerIncident`) et notification utilisateur |
| `sessions.ts` | Gestion des sessions isolées à la demande et mise en veille après inactivité |
| `storage.ts` | Nettoyage périodique des caches et éviction des espaces inactifs |
| `workspace.ts` | Espaces de travail 1 Go, avertissements J-1, purge J+7, effacement immédiat au downgrade Free |
| `files.ts` | Validation MIME et signatures binaires (refus des exécutables), sauvegarde vers la Bibliothèque |
| `browser.ts` | Navigation headless sur profil vierge par tâche, blocage SSRF, authentification, paiement et CAPTCHA |
| `terminal.ts` | Commandes bornées (5 min max, sortie plafonnée), blocage des réseaux privés et détection d'abus |
| `queue.ts` | File d'attente équitable pondérée par usage récent et protection anti-abus |
| `journal.ts` | Journal 7 jours en lecture seule (étapes résumées et sites consultés, aucune commande brute) |
| `tools.ts` | 12 outils structurés exposés à May + outil lecture seule pour briefings et veilles |
| `live-control.ts` | Orchestration du contrôle interactif en direct (verrous, état de session, migration `0142_may_computer_live_control.sql`) |
| `live-daemon.ts` | Liaison de streaming d'écran et de saisie avec le navigateur isolé |
| `live-schemas.ts` | Schémas Zod de validation des événements souris, clavier, terminal et contrôle |

## 3. Routes API de contrôle en direct

- Côté May : `/api/may/computer/live`, `/api/may/computer/control`, `/api/may/computer/input`, `/api/may/computer/screen`.
- Côté Computer partagé : `/api/computer/live`, `/api/computer/control`, `/api/computer/input`, `/api/computer/screen`, `/api/computer/browser-data/export`, `/api/computer/browser-data/clear`.
- Composants UI : `components/computer/` (`computer-screen-viewer.tsx`, `computer-status-badge.tsx`, `computer-terminal-view.tsx`, `computer-workspace-panel.tsx`) et hook `hooks/use-computer-live.ts`.

## 4. Administration

- Commande d'administration : `bun admin may-computer` (et `bun admin may-computer resolve`).
- API d'administration : `GET`/`POST /api/admin/may-computer` (aucun contenu utilisateur ni commande brute exposé).
