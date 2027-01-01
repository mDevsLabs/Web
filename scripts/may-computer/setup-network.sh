#!/usr/bin/env bash
# ============================================================================
# R-09a — Frontière réseau réelle pour les conteneurs de l'ordinateur May
# ============================================================================
# Idempotent : sûr à relancer à tout moment et au démarrage de la VM via
# `may-computer-network.service`.
#
# Garanties appliquées au niveau noyau (iptables / ip6tables) + bridge Docker :
# 1. Bridge dédié `may-computer-public` (`br-may-pub`, 172.30.0.0/24) avec
#    isolation inter-conteneurs (`enable_icc=false`) et IPv6 désactivé.
# 2. Chaîne `MAY_COMPUTER_EGRESS` accrochée en tête de `DOCKER-USER` :
#    refuse tout trafic sortant vers plages privées RFC 1918, loopback,
#    CGNAT, link-local, métadonnées cloud (169.254.169.254), multicast,
#    plages réservées et IP locales de la VM hôte.
# 3. Chaîne `MAY_COMPUTER_HOST_INPUT` accrochée en tête de `INPUT` sur
#    `br-may-pub` : refuse tout accès direct depuis un conteneur vers la VM
#    hôte (passerelle 172.30.0.1, SSH, résolveur DNS local, services locaux).
# 4. DNS sortant restreint aux résolveurs publics explicites (1.1.1.1, 9.9.9.9)
#    pour empêcher toute fuite vers un DNS interne.
# 5. Règles IPv6 équivalentes (`ip6tables`) bloquant ::1, fc00::/7, fe80::/10,
#    fd00:ec2::254/128, ::ffff:0:0/96, 64:ff9b::/96, 2001::/32, 2002::/16, ff00::/8.

set -euo pipefail

NETWORK_NAME="${MAY_PUBLIC_DOCKER_NETWORK:-may-computer-public}"
BRIDGE_NAME="${MAY_PUBLIC_BRIDGE_NAME:-br-may-pub}"
SUBNET="${MAY_PUBLIC_SUBNET:-172.30.0.0/24}"
GATEWAY="${MAY_PUBLIC_GATEWAY:-172.30.0.1}"
ALLOWED_DNS_SERVERS=("1.1.1.1" "9.9.9.9")

if [ "$(id -u)" -ne 0 ]; then
  echo "[may-network] Ce script doit être exécuté en root (ou via sudo)." >&2
  exit 1
fi

if ! command -v docker >/dev/null 2>&1; then
  echo "[may-network] Docker introuvable." >&2
  exit 1
fi

if ! command -v iptables >/dev/null 2>&1; then
  echo "[may-network] iptables introuvable." >&2
  exit 1
fi

echo "[may-network] 1/4 — Vérification du réseau Docker ${NETWORK_NAME} (${BRIDGE_NAME}, ${SUBNET})..."
if ! docker network inspect "${NETWORK_NAME}" >/dev/null 2>&1; then
  docker network create \
    --driver bridge \
    --subnet "${SUBNET}" \
    --gateway "${GATEWAY}" \
    --opt "com.docker.network.bridge.name=${BRIDGE_NAME}" \
    --opt "com.docker.network.bridge.enable_icc=false" \
    --opt "com.docker.network.bridge.enable_ip_masquerade=true" \
    "${NETWORK_NAME}"
else
  ICC_VAL=$(docker network inspect "${NETWORK_NAME}" --format '{{index .Options "com.docker.network.bridge.enable_icc"}}' 2>/dev/null || true)
  CUR_BR=$(docker network inspect "${NETWORK_NAME}" --format '{{index .Options "com.docker.network.bridge.name"}}' 2>/dev/null || true)
  if [ "${ICC_VAL}" != "false" ] || [ "${CUR_BR}" != "${BRIDGE_NAME}" ]; then
    echo "[may-network] AVERTISSEMENT : ${NETWORK_NAME} existe sans enable_icc=false ou bridge=${BRIDGE_NAME} (actuel: icc='${ICC_VAL}', bridge='${CUR_BR}')." >&2
    echo "[may-network] Arrêtez les conteneurs May puis recréez le réseau si nécessaire : docker network rm ${NETWORK_NAME} && bash $0" >&2
  fi
fi

# 2/4 — Chaîne IPv4 sortante (DOCKER-USER -> MAY_COMPUTER_EGRESS)
echo "[may-network] 2/4 — Application des règles iptables IPv4 (MAY_COMPUTER_EGRESS + MAY_COMPUTER_HOST_INPUT)..."
iptables -N DOCKER-USER 2>/dev/null || true
iptables -N MAY_COMPUTER_EGRESS 2>/dev/null || true
iptables -F MAY_COMPUTER_EGRESS

# Retour des connexions déjà établies autorisé.
iptables -A MAY_COMPUTER_EGRESS -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT

# DNS sortant autorisé uniquement vers les résolveurs publics explicites ;
# toute autre destination TCP/UDP 53 (DNS interne/entreprise) est bloquée.
for dns_ip in "${ALLOWED_DNS_SERVERS[@]}"; do
  iptables -A MAY_COMPUTER_EGRESS -p udp --dport 53 -d "${dns_ip}/32" -j RETURN
  iptables -A MAY_COMPUTER_EGRESS -p tcp --dport 53 -d "${dns_ip}/32" -j RETURN
done
iptables -A MAY_COMPUTER_EGRESS -p udp --dport 53 -j DROP
iptables -A MAY_COMPUTER_EGRESS -p tcp --dport 53 -j DROP

# Plages privées, loopback, link-local, métadonnées cloud, CGNAT, multicast, réservées.
BLOCKED_IPV4_CIDRS=(
  "0.0.0.0/8"
  "10.0.0.0/8"
  "100.64.0.0/10"
  "127.0.0.0/8"
  "169.254.0.0/16"
  "172.16.0.0/12"
  "192.0.0.0/24"
  "192.0.2.0/24"
  "192.168.0.0/16"
  "198.18.0.0/15"
  "198.51.100.0/24"
  "203.0.113.0/24"
  "224.0.0.0/4"
  "240.0.0.0/4"
)
for cidr in "${BLOCKED_IPV4_CIDRS[@]}"; do
  iptables -A MAY_COMPUTER_EGRESS -d "${cidr}" -j DROP
done

# Bloquer explicitement toute adresse IP portée par la VM hôte elle-même
# (y compris son IP publique ou une IP configurée via MAY_COMPUTER_VM_HOST_IP).
HOST_IPS=()
if [ -n "${MAY_COMPUTER_VM_HOST_IP:-}" ]; then
  HOST_IPS+=("${MAY_COMPUTER_VM_HOST_IP}")
fi
if command -v hostname >/dev/null 2>&1; then
  for ip in $(hostname -I 2>/dev/null || true); do
    if [[ "${ip}" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
      HOST_IPS+=("${ip}")
    fi
  done
fi
for host_ip in "${HOST_IPS[@]}"; do
  iptables -C MAY_COMPUTER_EGRESS -d "${host_ip}/32" -j DROP 2>/dev/null || \
    iptables -A MAY_COMPUTER_EGRESS -d "${host_ip}/32" -j DROP
done

# Trafic public restant autorisé.
iptables -A MAY_COMPUTER_EGRESS -j RETURN

# Accrochage en tête de DOCKER-USER (par interface bridge et par sous-réseau).
iptables -C DOCKER-USER -i "${BRIDGE_NAME}" -j MAY_COMPUTER_EGRESS 2>/dev/null || \
  iptables -I DOCKER-USER 1 -i "${BRIDGE_NAME}" -j MAY_COMPUTER_EGRESS
iptables -C DOCKER-USER -s "${SUBNET}" -j MAY_COMPUTER_EGRESS 2>/dev/null || \
  iptables -I DOCKER-USER 1 -s "${SUBNET}" -j MAY_COMPUTER_EGRESS

# 3/4 — Protection stricte de l'hôte VM (INPUT depuis br-may-pub / 172.30.0.0/24)
iptables -N MAY_COMPUTER_HOST_INPUT 2>/dev/null || true
iptables -F MAY_COMPUTER_HOST_INPUT
iptables -A MAY_COMPUTER_HOST_INPUT -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT
iptables -A MAY_COMPUTER_HOST_INPUT -j DROP

iptables -C INPUT -i "${BRIDGE_NAME}" -j MAY_COMPUTER_HOST_INPUT 2>/dev/null || \
  iptables -I INPUT 1 -i "${BRIDGE_NAME}" -j MAY_COMPUTER_HOST_INPUT
iptables -C INPUT -s "${SUBNET}" -j MAY_COMPUTER_HOST_INPUT 2>/dev/null || \
  iptables -I INPUT 1 -s "${SUBNET}" -j MAY_COMPUTER_HOST_INPUT

# 4/4 — Règles IPv6 équivalentes (si ip6tables est disponible sur la VM)
echo "[may-network] 4/4 — Application des règles ip6tables IPv6 (défense en profondeur)..."
if command -v ip6tables >/dev/null 2>&1; then
  ip6tables -N DOCKER-USER 2>/dev/null || true
  ip6tables -N MAY_COMPUTER_EGRESS6 2>/dev/null || true
  ip6tables -F MAY_COMPUTER_EGRESS6
  ip6tables -A MAY_COMPUTER_EGRESS6 -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT

  BLOCKED_IPV6_CIDRS=(
    "::/128"
    "::1/128"
    "::ffff:0:0/96"
    "64:ff9b::/96"
    "100::/64"
    "2001::/32"
    "2001:db8::/32"
    "2002::/16"
    "fc00::/7"
    "fe80::/10"
    "fd00:ec2::254/128"
    "ff00::/8"
  )
  for cidr6 in "${BLOCKED_IPV6_CIDRS[@]}"; do
    ip6tables -A MAY_COMPUTER_EGRESS6 -d "${cidr6}" -j DROP
  done
  ip6tables -A MAY_COMPUTER_EGRESS6 -j RETURN

  ip6tables -C DOCKER-USER -i "${BRIDGE_NAME}" -j MAY_COMPUTER_EGRESS6 2>/dev/null || \
    ip6tables -I DOCKER-USER 1 -i "${BRIDGE_NAME}" -j MAY_COMPUTER_EGRESS6

  ip6tables -N MAY_COMPUTER_HOST_INPUT6 2>/dev/null || true
  ip6tables -F MAY_COMPUTER_HOST_INPUT6
  ip6tables -A MAY_COMPUTER_HOST_INPUT6 -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT
  ip6tables -A MAY_COMPUTER_HOST_INPUT6 -j DROP

  ip6tables -C INPUT -i "${BRIDGE_NAME}" -j MAY_COMPUTER_HOST_INPUT6 2>/dev/null || \
    ip6tables -I INPUT 1 -i "${BRIDGE_NAME}" -j MAY_COMPUTER_HOST_INPUT6
else
  echo "[may-network] ip6tables absent sur cette VM (IPv6 non actif)."
fi

echo "[may-network] Politique réseau May appliquée avec succès."
