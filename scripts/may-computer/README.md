# Exploitation de l'ordinateur cloud de May (`scripts/may-computer/`)

Ce dossier contient les scripts d'exploitation, de mise à jour et de diagnostic
de l'unique VM Instabox (20 Go partagés) utilisée par l'ordinateur de May.

## Règles non négociables

- **1 VM Instabox unique, 20 Go partagés** (système + outils + image de base + espaces actifs + marge de sécurité ≥ 2 Go libres).
- **Aucun secret dans ce dossier** : la clé API Instabox (`INSTABOX_API_KEY`, scopes `machines:read` et `machines:write`) reste uniquement côté serveur mAI.
- **Aucune recréation automatique silencieuse** en cas de panne ou suppression : toute intervention suit la procédure manuelle décrite dans `RUNBOOK.md`.
- Les scripts ne touchent jamais aux données des espaces utilisateurs (`/var/lib/may-computer/workspaces/*`), hormis le nettoyage explicite des caches et des fichiers expirés.

## Fichiers

- `diag.sh` : diagnostic en lecture seule (disque, RAM, CPU, conteneurs actifs, image de base).
- `Dockerfile.base` : image minimale unique partagée (`mai-may-computer:1.0.0`, Chromium + Python + Node.js + outils POSIX). *(Phase 2)*
- `cleanup-disk.sh` : nettoyage d'urgence du disque (caches, couches Docker orphelines). *(Phase 9)*
- `update-runtime.sh` : mise à jour en SSH de Chromium, Python et Node.js + tests de fumée. *(Phase 9)*
- `smoke-test.sh` : tests d'isolation et de fonctionnement après mise à jour. *(Phase 9)*
- `RUNBOOK.md` : procédure pas à pas en cas de panne, suppression VM ou retour arrière. *(Phase 9)*
