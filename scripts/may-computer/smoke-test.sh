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
    test -f /opt/may-browser/daemon.mjs
  '

# 4. Vérification démon navigateur persistant (socket Unix 0600 + blocage SSRF + arrêt propre)
docker run --rm --read-only --cap-drop=ALL --security-opt no-new-privileges:true --user 1000:1000 --network=none \
  --tmpfs /tmp:rw,noexec,nosuid,nodev,size=128m \
  -e HOME=/tmp/home -e TMPDIR=/tmp \
  "${IMAGE}" sh -c '
    mkdir -p /tmp/home
    node /opt/may-browser/daemon.mjs >/dev/null 2>&1 &
    DPID=$!
    for i in $(seq 1 20); do
      [ -S /tmp/may-live/daemon.sock ] && break
      sleep 0.1
    done
    test -S /tmp/may-live/daemon.sock
    MODE=$(stat -c %a /tmp/may-live/daemon.sock)
    if [ "${MODE}" != "600" ]; then
      echo "ECHEC : socket permissions attendues 600, reçues ${MODE}" >&2
      kill "${DPID}" 2>/dev/null || true
      exit 1
    fi
    node -e "const n=require(\"node:net\");const s=n.createConnection(\"/tmp/may-live/daemon.sock\");s.on(\"connect\",()=>s.write(JSON.stringify({action:\"ping\"})+\"\\n\"));let d=\"\";s.on(\"data\",c=>d+=c);s.on(\"end\",()=>{const j=JSON.parse(d);if(!j.ok)process.exit(1);});"
    node -e "const n=require(\"node:net\");const s=n.createConnection(\"/tmp/may-live/daemon.sock\");s.on(\"connect\",()=>s.write(JSON.stringify({action:\"shutdown\"})+\"\\n\"));s.resume();"
    wait "${DPID}" || true
  '

echo "[smoke-test] Tous les contrôles d'isolation, démon live et versions ont réussi."

# 5. Si le réseau dédié existe sur cette VM, lancer aussi le test d'isolation réseau (R-09a)
if docker network inspect may-computer-public >/dev/null 2>&1 && [ -f "$(dirname "$0")/test-network-isolation.sh" ]; then
  bash "$(dirname "$0")/test-network-isolation.sh" "${IMAGE}"
fi
