#!/usr/bin/env bash
# Diagnostic en lecture seule de la VM Instabox pour l'ordinateur de May.
# Ne modifie aucun fichier et ne lit aucun contenu d'espace utilisateur.
set -euo pipefail

echo "=== Diagnostic VM Ordinateur May ($(date -u +%Y-%m-%dT%H:%M:%SZ)) ==="

echo "--- Droits & utilisateur courant ---"
id
if [ "$(id -u)" != "0" ] && command -v sudo >/dev/null 2>&1; then
  sudo -n true 2>/dev/null && echo "sudo NOPASSWD: OK" || echo "sudo NOPASSWD: ABSENT"
fi
ls -ld /data /data/may-computer /data/may-computer/workspaces 2>/dev/null || true

DISK_TARGET="/data"
[ -d "${DISK_TARGET}" ] || DISK_TARGET="/"
echo "--- Disque (/data 20 Go, marge >= 2 Go) ---"
df -h "${DISK_TARGET}" /

echo "--- Mémoire & CPU ---"
free -h
echo "CPU cores: $(nproc 2>/dev/null || echo 1)"
cat /proc/loadavg 2>/dev/null || true

echo "--- Docker & Image de base ---"
if command -v docker >/dev/null 2>&1; then
  docker system df || true
  echo "Conteneurs May actifs : $(docker ps -q --filter 'name=may-u-' | wc -l)"
  docker ps --filter 'name=may-u-' --format 'table {{.Names}}\t{{.Status}}\t{{.RunningFor}}' || true
else
  echo "Docker non installé ou inaccessible."
fi

echo "--- Versions outils dans l'image de base ---"
if command -v docker >/dev/null 2>&1 && docker image inspect mai-may-computer:1.0.0 >/dev/null 2>&1; then
  docker run --rm --read-only --network=none --user 1000:1000 mai-may-computer:1.0.0 \
    sh -c 'echo "node=$(node -v 2>/dev/null || echo n/a) python=$(python3 --version 2>/dev/null || echo n/a) chromium=$(chromium --version 2>/dev/null || chromium-browser --version 2>/dev/null || echo n/a) daemon=$(test -f /opt/may-browser/daemon.mjs && echo ok || echo absent) playwright=$(test -d /opt/may-browser/node_modules/playwright-core && echo ok || echo absent)"' || true
else
  echo "Image mai-may-computer:1.0.0 absente."
fi

echo "--- Réseau & Politique pare-feu May ---"
if command -v docker >/dev/null 2>&1; then
  docker network inspect may-computer-public --format 'network={{.Name}} subnet={{(index .IPAM.Config 0).Subnet}} icc={{index .Options "com.docker.network.bridge.enable_icc"}} bridge={{index .Options "com.docker.network.bridge.name"}}' 2>/dev/null || echo "Réseau may-computer-public absent."
fi
if command -v iptables >/dev/null 2>&1; then
  iptables -L MAY_COMPUTER_EGRESS -n --line-numbers 2>/dev/null | head -n 25 || echo "Chaîne MAY_COMPUTER_EGRESS absente (exécuter setup-network.sh)."
  iptables -L MAY_COMPUTER_HOST_INPUT -n --line-numbers 2>/dev/null || echo "Chaîne MAY_COMPUTER_HOST_INPUT absente."
fi

echo "=== Fin du diagnostic ==="
