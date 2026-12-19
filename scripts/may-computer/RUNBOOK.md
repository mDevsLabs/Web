# Runbook d'exploitation — Machine virtuelle cloud mAI (VM Instabox `may`, `/data` 20 Go)

## 1. Architecture rappel

- **1 VM Instabox unique (`may`)**, volume **`/data` de 20 Go** (`/dev/vdb`) + système **`/` de 16 Go** :
  - Stockage Docker (`data-root: /data/docker`) : 2–3 Go cible.
  - Image de base unique (`mai-may-computer:1.0.0`) : 2–3 Go cible.
  - Espaces actifs utilisateurs partagés May/Agent/Plan (`/data/may-computer/workspaces/<hash>`, max 1 Go chacun, non réservés).
  - **Marge de sécurité obligatoire : ≥ 2 Go toujours libres.**
- **Aucune recréation automatique silencieuse** en cas de panne ou de suppression de la VM.

---

## 2. Provisionnement initial (une fois sur la VM `may`)

```bash
sudo mkdir -p /data/may-computer/workspaces /data/docker
sudo chmod 700 /data/may-computer/workspaces
# Remarque : si l'utilisateur `exec` Instabox n'est pas root, lui accorder
# `sudo` sans mot de passe (NOPASSWD) pour mkdir/chown/chmod/rm/docker ou
# l'ajouter au groupe `docker` + lui donner les droits d'écriture sur
# `/data/may-computer/workspaces`.
command -v docker || curl -fsSL https://get.docker.com | sudo sh
echo '{"data-root":"/data/docker","log-driver":"json-file","log-opts":{"max-size":"10m","max-file":"3"}}' | sudo tee /etc/docker/daemon.json
sudo systemctl restart docker
```

Créer le bridge Docker dédié bloquant l'accès aux adresses privées, locales, métadonnées cloud (`169.254.169.254`) et à l'hôte VM lui-même :

```bash
sudo docker network inspect may-computer-public >/dev/null 2>&1 || \
  sudo docker network create --driver bridge --subnet 172.30.0.0/24 may-computer-public
for cidr in 10.0.0.0/8 172.16.0.0/12 192.168.0.0/16 169.254.0.0/16 127.0.0.0/8 100.64.0.0/10; do
  sudo iptables -C DOCKER-USER -s 172.30.0.0/24 -d "$cidr" -j DROP 2>/dev/null || \
    sudo iptables -I DOCKER-USER 1 -s 172.30.0.0/24 -d "$cidr" -j DROP
done
```

---

## 3. Procédure manuelle en cas de panne ou suppression de la VM

1. **Détection** : le health check (`lib/may/computer/health.ts`) détecte la panne (`vm_unreachable`) ou la suppression (`vm_deleted`), ouvre un `MayComputerIncident`, prévient les utilisateurs et laisse May fonctionner **sans ordinateur**.
2. **Diagnostic** (en SSH ou via API Instabox) :
   ```bash
   bun admin may-computer
   bash scripts/may-computer/diag.sh
   ```
3. **Si la VM est simplement arrêtée / bloquée** :
   - Redémarrer via la console/API Instabox (`POST /v1/machines/{id}/resume`), vérifier Docker et `diag.sh`.
4. **Si la VM a été supprimée ou corrompue** :
   - Créer manuellement une nouvelle VM Instabox (`/data` 20 Go, nom `may`).
   - Mettre à jour `INSTABOX_VM_ID` dans les secrets serveur si l'ID a changé.
   - Provisionner Docker, le réseau `may-computer-public` (section 2), puis exécuter `update-runtime.sh` et `smoke-test.sh`.
5. **Clôture de l'incident** (après vérification manuelle) :
   - `POST /api/admin/may-computer` avec `{"action":"resolve_incident"}` ou via la CLI `bun admin may-computer resolve`.

---

## 4. Mise à jour de Chromium, Python et Node.js (en SSH)

1. Se connecter en SSH sur la VM Instabox.
2. Lancer :
   ```bash
   bash scripts/may-computer/update-runtime.sh
   ```
3. Le script sauvegarde automatiquement l'image précédente (`mai-may-computer:rollback`), reconstruit `mai-may-computer:1.0.0`, exécute `smoke-test.sh` et nettoie les caches.

### Retour arrière (rollback)

```bash
docker tag mai-may-computer:rollback mai-may-computer:1.0.0
bash scripts/may-computer/smoke-test.sh
```

---

## 5. Saturation disque d'urgence

```bash
bash scripts/may-computer/cleanup-disk.sh
```
Ce script ne supprime jamais les `/data/may-computer/workspaces/*` actifs : il purge uniquement les caches Docker/apt/tmp/journaux.
