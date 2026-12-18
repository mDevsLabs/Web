#!/usr/bin/env bash
# Nettoyage d'urgence du disque sur la VM Instabox (budget total 20 Go, marge >= 2 Go).
# Ne touche JAMAIS aux données des espaces utilisateurs (/var/lib/may-computer/workspaces/*),
# sauf nettoyage explicite de caches temporaires.
set -euo pipefail

echo "[cleanup-disk] Début du nettoyage à $(date -u +%Y-%m-%dT%H:%M:%SZ)"
df -h /

echo "[cleanup-disk] Suppression des conteneurs arrêtés et caches de build Docker..."
docker container prune -f || true
docker builder prune -af || true
docker volume prune -f || true
docker image prune -f || true

echo "[cleanup-disk] Nettoyage des caches système et temporaires (hors espaces utilisateurs)..."
rm -rf /tmp/may-* /var/tmp/may-* /var/cache/apt/archives/*.deb 2>/dev/null || true
journalctl --vacuum-size=50M 2>/dev/null || true

echo "[cleanup-disk] État disque après nettoyage :"
df -h /
echo "[cleanup-disk] Terminé."
