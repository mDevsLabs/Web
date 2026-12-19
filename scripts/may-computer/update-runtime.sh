#!/usr/bin/env bash
# Mise à jour idempotente de Chromium, Python et Node.js dans l'image de base
# de l'ordinateur de May (exécutable en SSH par un opérateur sur la VM Instabox).
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
IMAGE="mai-may-computer:1.0.0"
CANDIDATE_TAG="mai-may-computer:build-$(date -u +%Y%m%dT%H%M%SZ)"
ROLLBACK_IMAGE="mai-may-computer:rollback"
BUILD_ARGS=()
if [ -n "${NODE_BASE_IMAGE:-}" ]; then
  BUILD_ARGS+=(--build-arg "NODE_BASE_IMAGE=${NODE_BASE_IMAGE}")
fi
if [ -n "${PLAYWRIGHT_CORE_VERSION:-}" ]; then
  BUILD_ARGS+=(--build-arg "PLAYWRIGHT_CORE_VERSION=${PLAYWRIGHT_CORE_VERSION}")
fi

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

echo "[update-runtime] Reconstruction immuable de ${CANDIDATE_TAG}..."
docker build "${BUILD_ARGS[@]}" -f "${SCRIPT_DIR}/Dockerfile.base" -t "${CANDIDATE_TAG}" "${SCRIPT_DIR}"
IMAGE_DIGEST="$(docker image inspect --format='{{.Id}}' "${CANDIDATE_TAG}")"
echo "[update-runtime] Image candidate construite : ${CANDIDATE_TAG} (${IMAGE_DIGEST})"

echo "[update-runtime] Exécution des tests de fumée sur ${CANDIDATE_TAG}..."
if ! bash "${SCRIPT_DIR}/smoke-test.sh" "${CANDIDATE_TAG}"; then
  echo "[update-runtime] Échec smoke-test : conservation de ${IMAGE} inchangée." >&2
  exit 1
fi

echo "[update-runtime] Promotion atomique de ${IMAGE_DIGEST} vers ${IMAGE}..."
docker tag "${CANDIDATE_TAG}" "${IMAGE}"

echo "[update-runtime] Nettoyage du cache de build Docker..."
docker builder prune -af || true
df -h "${DISK_TARGET}"
echo "[update-runtime] Mise à jour réussie."
