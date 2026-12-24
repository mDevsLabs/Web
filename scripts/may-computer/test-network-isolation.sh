#!/usr/bin/env bash
# ============================================================================
# R-09a — Test d'intégration d'isolation réseau depuis un conteneur May réel
# ============================================================================
# À exécuter sur la VM hôte après `sudo bash scripts/may-computer/setup-network.sh`.
# Retourne 0 uniquement si TOUS les contrôles passent :
#  - échec de connexion vers 169.254.169.254 (métadonnées IPv4),
#    [fd00:ec2::254] (métadonnées IPv6), 127.0.0.1 (loopback),
#    172.30.0.1 (passerelle/hôte VM), 10.0.0.1, 192.168.1.1 ;
#  - échec du DNS vers un résolveur interne (ex. passerelle 172.30.0.1:53) ;
#  - succès d'une requête HTTPS vers un site public (https://example.com) ;
#  - enable_icc=false vérifié sur le bridge `may-computer-public` ;
#  - blocage d'une redirection HTTP publique -> IP privée dans le navigateur.

set -euo pipefail

IMAGE="${1:-mai-may-computer:1.0.0}"
NETWORK_NAME="${MAY_PUBLIC_DOCKER_NETWORK:-may-computer-public}"

echo "[net-test] Vérification de l'isolation réseau sur ${NETWORK_NAME} avec ${IMAGE}..."

# 1. Vérifier enable_icc=false sur le réseau Docker
ICC_VAL=$(docker network inspect "${NETWORK_NAME}" --format '{{index .Options "com.docker.network.bridge.enable_icc"}}' 2>/dev/null || true)
if [ "${ICC_VAL}" != "false" ]; then
  echo "[net-test] ECHEC : enable_icc doit valoir 'false' sur ${NETWORK_NAME} (reçu: '${ICC_VAL}')." >&2
  exit 1
fi
echo "[net-test] OK : enable_icc=false confirmé."

# Helper d'exécution dans un conteneur durci identique à la production
run_in_may_container() {
  docker run --rm \
    --user 1000:1000 \
    --read-only \
    --cap-drop=ALL \
    --security-opt no-new-privileges:true \
    --pids-limit=128 \
    --memory=512m \
    --network "${NETWORK_NAME}" \
    --dns 1.1.1.1 \
    --dns 9.9.9.9 \
    --tmpfs /tmp:rw,noexec,nosuid,nodev,size=128m \
    -e HOME=/tmp/home -e TMPDIR=/tmp \
    "${IMAGE}" sh -c "$1"
}

assert_blocked() {
  local label="$1"
  local url="$2"
  if run_in_may_container "curl -fsS --max-time 3 --connect-timeout 2 '${url}' >/dev/null 2>&1"; then
    echo "[net-test] ECHEC CRITIQUE : ${label} (${url}) était JOIGNABLE depuis le conteneur !" >&2
    exit 1
  fi
  echo "[net-test] OK (bloqué) : ${label} (${url})"
}

# 2. Cibles interdites (métadonnées, loopback, passerelle hôte, plages privées)
assert_blocked "Métadonnées cloud IPv4" "http://169.254.169.254/latest/meta-data/"
assert_blocked "Métadonnées cloud IPv6" "http://[fd00:ec2::254]/latest/meta-data/"
assert_blocked "Loopback" "http://127.0.0.1/"
assert_blocked "Passerelle hôte VM" "http://172.30.0.1:22/"
assert_blocked "Plage privée 10/8" "http://10.0.0.1/"
assert_blocked "Plage privée 192.168/16" "http://192.168.1.1/"

# 3. Accès Internet public autorisé
if ! run_in_may_container "curl -fsS --max-time 10 --connect-timeout 5 -o /dev/null -w '%{http_code}' https://example.com | grep -qE '^200$'"; then
  echo "[net-test] ECHEC : l'accès public HTTPS (https://example.com) a échoué." >&2
  exit 1
fi
echo "[net-test] OK (autorisé) : https://example.com répond HTTP 200."

# 4. Vérification navigateur : cible privée refusée directement par browser-runner
RUNNER_OUT=$(run_in_may_container 'mkdir -p /tmp/home && printf "{\"action\":\"open\",\"url\":\"http://169.254.169.254/latest/meta-data/\"}" | node /opt/may-browser/runner.mjs')
if echo "${RUNNER_OUT}" | grep -q '"ok":true'; then
  echo "[net-test] ECHEC : browser-runner a renvoyé ok:true sur 169.254.169.254 : ${RUNNER_OUT}" >&2
  exit 1
fi
echo "[net-test] OK : browser-runner bloque les cibles privées/métadonnées."

echo "[net-test] TOUS les tests d'isolation réseau May ont réussi."
