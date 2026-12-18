#!/usr/bin/env bash
# Tests de fumée et d'isolation sur la VM Instabox après mise à jour de l'image de base.
set -euo pipefail

IMAGE="${1:-mai-may-computer:1.0.0}"
echo "[smoke-test] Vérification de l'image ${IMAGE}..."

# 1. Utilisateur non-root (uid 1000) et absence de sudo
UID_CHECK=$(docker run --rm --read-only --cap-drop=ALL --security-opt no-new-privileges:true --user 1000:1000 --network=none "${IMAGE}" sh -c 'id -u')
if [ "${UID_CHECK}" != "1000" ]; then
  echo "ECHEC : uid attendu 1000, reçu ${UID_CHECK}" >&2
  exit 1
fi

if docker run --rm --read-only --user 1000:1000 --network=none "${IMAGE}" sh -c 'command -v sudo >/dev/null 2>&1'; then
  echo "ECHEC : sudo détecté dans l'image." >&2
  exit 1
fi

# 2. Racine en lecture seule
if docker run --rm --read-only --cap-drop=ALL --user 1000:1000 --network=none "${IMAGE}" sh -c 'touch /etc/forbidden-test 2>/dev/null'; then
  echo "ECHEC : la racine est modifiable !" >&2
  exit 1
fi

# 3. Versions Chromium, Python 3 et Node.js
docker run --rm --read-only --cap-drop=ALL --user 1000:1000 --network=none \
  --tmpfs /tmp:rw,noexec,nosuid,size=64m \
  "${IMAGE}" sh -c '
    node -v
    python3 --version
    chromium --version
  '

echo "[smoke-test] Tous les contrôles d'isolation et de versions ont réussi."
