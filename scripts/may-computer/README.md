# Maintenance de l'ordinateur cloud de May (`scripts/may-computer/`)

Ce dossier contient les scripts de diagnostic, de nettoyage et de mise à jour
de l'environnement d'exécution isolé de l'ordinateur cloud de May.

## Règles de sécurité

- **Aucun secret dans ce dossier** : les clés d'accès restent exclusivement
  configurées côté serveur mAI.
- **Aucune recréation automatique silencieuse** en cas d'incident : toute
  intervention suit la procédure manuelle décrite dans `RUNBOOK.md`.
- Les scripts de maintenance ne suppriment jamais les espaces de travail
  utilisateurs actifs, hormis la purge explicite des caches et des fichiers
  expirés.

## Fichiers

- `diag.sh` : diagnostic en lecture seule de l'état de l'environnement.
- `Dockerfile.base` : recette de l'image d'exécution isolée (Chromium, Python, Node.js, outils POSIX).
- `cleanup-disk.sh` : nettoyage d'urgence des caches et fichiers temporaires.
- `update-runtime.sh` : mise à jour de Chromium, Python et Node.js suivie des tests de fumée.
- `smoke-test.sh` : vérifications d'isolation et de fonctionnement après mise à jour.
- `RUNBOOK.md` : procédure pas à pas en cas d'incident ou de retour arrière.
