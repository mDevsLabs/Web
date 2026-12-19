#!/usr/bin/env bash
# Mise à jour idempotente de Chromium, Python et Node.js dans l'image de base
# de l'ordinateur de May (exécutable en SSH par un opérateur sur la VM Instabox).
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
IMAGE="mai-may-computer:1.0.0"
ROLLBACK_IMAGE="mai-may-computer:rollback"

DISK_TARGET="/data"
[ -d "${DISK_TARGET}" ] || DISK_TARGET="/"

echo "[update-runtime] Début mise à jour à $(date -u +%Y-%m-%dT%H:%M:%SZ)"
df -h "${DISK_TARGET}"

# Vérifie qu'au moins 3 Go sont libres avant rebuild (marge 2 Go + couche temporaire)
FREE_KB=$(df --output=avail "${DISK_TARGET}" | tail -n 1 | tr -d ' ')
if [ "${FREE_KB}" -lt 3145728 ]; then
  echo "[update-runtime] Espace insuffisant (< 3 Go), nettoyage préalable des caches..."
  bash "${SCRIPT_DIR}/cleanup-disk.sh"
fi

# Sauvegarde du tag précédent pour retour arrière immédiat
if docker image inspect "${IMAGE}" >/dev/null 2>&1; then
  echo "[update-runtime] Sauvegarde de l'image actuelle vers ${ROLLBACK_IMAGE}..."
  docker tag "${IMAGE}" "${ROLLBACK_IMAGE}"
fi

echo "[update-runtime] Reconstruction de ${IMAGE} sans cache..."
docker build --no-cache -f "${SCRIPT_DIR}/Dockerfile.base" -t "${IMAGE}" "${SCRIPT_DIR}"

echo "[update-runtime] Exécution des tests de fumée..."
if ! bash "${SCRIPT_DIR}/smoke-test.sh" "${IMAGE}"; then
  echo "[update-runtime] Échec smoke-test : retour arrière vers ${ROLLBACK_IMAGE}..." >&2
  if docker image inspect "${ROLLBACK_IMAGE}" >/dev/null 2>&1; then
    docker tag "${ROLLBACK_IMAGE}" "${IMAGE}"
  fi
  exit 1
fi

echo "[update-runtime] Nettoyage du cache de build Docker..."
docker builder prune -af || true
df -h "${DISK_TARGET}"
echo "[update-runtime] Mise à jour réussie."
