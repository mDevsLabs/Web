# Procédure d'exploitation — Ordinateur cloud mAI

## 1. Principes généraux

- Les tâches utilisateurs s'exécutent dans des espaces isolés et bornés
  (1 Go par compte, expiration automatique après 7 jours).
- **Aucune recréation automatique silencieuse** en cas d'indisponibilité de
  l'environnement d'exécution.
- Les accès vers les réseaux privés, la boucle locale et les métadonnées
  internes doivent rester bloqués en permanence.

---

## 2. Procédure en cas d'indisponibilité

1. **Détection** : `lib/may/computer/health.ts` détecte l'incident, ouvre un
   `MayComputerIncident`, prévient les utilisateurs et laisse May fonctionner
   sans ordinateur cloud.
2. **Diagnostic** :
   ```bash
   bun admin may-computer
   bash scripts/may-computer/diag.sh
   ```
3. **Vérification de l'isolation réseau** après toute réinstallation :
   ```bash
   sudo bash scripts/may-computer/test-network-isolation.sh
   ```
4. **Clôture de l'incident** (après vérification manuelle) :
   - `POST /api/admin/may-computer` avec `{"action":"resolve_incident"}` ou
     `bun admin may-computer resolve`.

---

## 3. Mise à jour du runtime (Chromium, Python et Node.js)

1. Lancer le script de mise à jour sur l'hôte cible :
   ```bash
   bash scripts/may-computer/update-runtime.sh
   ```
2. Le script sauvegarde automatiquement la version précédente pour permettre
   un retour arrière (`rollback`), applique la mise à jour, exécute
   `smoke-test.sh` et nettoie les caches.

### Retour arrière (`rollback`)

En cas d'anomalie après mise à jour, restaurer l'image de sauvegarde précédente
puis relancer `bash scripts/may-computer/smoke-test.sh`.

---

## 4. Nettoyage des caches

```bash
bash scripts/may-computer/cleanup-disk.sh
```

Ce script ne supprime jamais les espaces de travail utilisateurs actifs : il
purge uniquement les caches et fichiers temporaires.
