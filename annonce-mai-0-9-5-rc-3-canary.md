# mAI 0.9.5 RC 3 : la préversion canary est disponible

La branche `canary` de mAI Web reçoit la release candidate 3 de la version 0.9.5. Elle regroupe 36 commits par rapport à `main`, avec des changements sur l'authentification, le routage des modèles, les quotas, les tâches planifiées et les dépendances.

##Ce qui change

### 🔐 Authentification sur Neon
L'authentification et les codes de connexion (OTP) passent sur PostgreSQL Neon, avec Drizzle ORM. Les sessions et les vérifications sont désormais stockées directement dans la base.

### 🤖 Nouveau routage des modèles mAI-2.5
Les alias `mai-2.5-opal`, `mai-2.5-apex` et `mai-2.5-omni` sont routés vers OpenRouter, avec le prompt d'identité mAI. Les modèles mAI-2 et mAI-2-Mini suivent le même routage vers OpenRouter.

### 📊 Usage en pourcentage
Le compteur brut de tokens par message disparaît au profit d'une jauge en pourcentage, calculée selon le forfait. L'ancien quota API public est supprimé. Les plafonds de référence sont Free 100, Plus 200, Pro 400 et Max 1 000.

### ⏱️ Tâches planifiées
Le planificateur GitHub Actions a été retiré. Aucun ordonnanceur automatique n'est actif : les ticks cron se lancent à la demande, via le script `scripts/cron/run-tick.mjs` ou un `workflow_dispatch`.

### 🗑️ Suppression en cascade
Les suppressions de conversations passent par des transactions Neon en cascade. L'interface gagne aussi en robustesse côté DOM.

### 📦 Dépendances
Plusieurs mises à jour ont été faites par lots : mermaid passe de 11.17.2 à 12.3.0, electron de 45.5.0 à 45.5.0 pour l'app desktop, et monaco-editor de 0.57 à 0.58 pour mAI Coder. Le lot mermaid est une montée de version majeure : à vérifier avant mise en production.

### 🧪 Tests
De nombreux tests unitaires ont été ajoutés : routage des modèles, quotas, intégrations OAuth, Quizzly, Site et Wakies, entre autres.

## Pour tester la préversion

- Installer la branche `canary` en local avec Node.js 22 ou supérieur et pnpm 10.
- Lancer `pnpm check`, `pnpm typecheck` et `pnpm test:unit`.
- Signaler tout problème d'authentification, d'usage ou de routage des modèles dans les issues du dépôt.

## Limites connues

- Les tâches planifiées ne tournent plus automatiquement : elles doivent être déclenchées manuellement.
- La migration des quotas est progressive : vérifier la jauge sur un compte de test avant de l'utiliser en production.

## Et après ?

Cette RC 3 sert à valider la stabilité avant la sortie de la version 0.9.5. Merci à toute l'équipe et aux testeurs 🙌

*Article rédigé à partir de l'historique Git de `canary` par rapport à `main` (36 commits, 1410 fichiers modifiés). Les tests et les builds n'ont pas été relancés pour cette rédaction.*
