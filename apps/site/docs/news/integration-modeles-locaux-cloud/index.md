# Intégration des modèles locaux dans le cloud

Jusqu'ici, nos modèles open-weight des familles **mAI-1**, **mAI-1.2** et **mAI-1.5** nécessitaient une exécution locale sur votre machine via Ollama ou Hugging Face. Aujourd'hui, nous franchissons une nouvelle étape en intégrant ces modèles directement dans **mAI Web** grâce à notre infrastructure cloud dédiée hébergée sur notre serveur **Instabox**.

Désormais, vous pouvez discuter immédiatement avec nos modèles historiques et récents depuis n'importe quel appareil, sans configuration locale ni carte graphique requise, tout en conservant le choix de continuer à les exécuter en local sur votre propre matériel.

---

## Modèles intégrés et disponibilité par forfait

Pour répondre à tous les usages — de l'assistance rapide du quotidien aux tâches complexes de raisonnement, de code et d'analyse multimodale — l'ensemble de la gamme est disponible dans le sélecteur de modèles sous le groupe **mAI** :

### Accès gratuit pour tous les utilisateurs (label Gratuit)

Les variantes légères et rapides restent accessibles à **tous les utilisateurs**, y compris avec un compte **Free**, et affichent le badge **Gratuit** :

- **mAI-1-Light** (3B) : génération de texte fluide et réponses instantanées au quotidien.
- **mAI-1.2-Light** (3B) : modèle rapide multimodal (texte et vision) pensé pour les échanges interactifs.
- **mAI-1.5-Light** (4B) : dernière génération légère avec vision intégrée, raisonnement structuré et prise en charge des outils.

### Modèles réservés aux utilisateurs Plus, Pro et Max

Les variantes de pointe dédiées au raisonnement avancé, au développement logiciel et à l'analyse approfondie sont **réservées aux utilisateurs disposant d'un forfait Plus, Pro ou Max** (sans label *Gratuit* dans le sélecteur) :

- **mAI-1** (12B) : modèle multimodal polyvalent de première génération.
- **mAI-1.2-Apex** (9B) & **mAI-1.2-Opal** (33B) : modèles spécialisés pour la réflexion complexe, le code et la rédaction longue.
- **mAI-1.5-Apex** (9B) & **mAI-1.5-Opal** (27B) : versions les plus abouties de la série mAI-1.5 avec vision, outils et capacités avancées de raisonnement.

---

## Une synchronisation dynamique avec Instabox

L'intégration repose sur une connexion sécurisée côté serveur entre mAI Web et notre API compatible OpenAI exposée par **Instabox** (`Ollama`).

Plutôt que de maintenir une liste figée, l'application interroge dynamiquement le catalogue exposé par le serveur (`GET /v1/models`). Dès qu'un nouveau modèle est déployé sur notre infrastructure Instabox, il apparaît automatiquement dans mAI Web avec ses paramètres et règles d'accès par forfait, sans nécessiter de mise à jour manuelle du code.

---

## Et l'exécution locale ?

Rien ne change si vous préférez faire tourner vos modèles hors ligne : tous les poids **mAI-1**, **mAI-1.2** et **mAI-1.5** restent téléchargeables librement pour un déploiement local via **Ollama** et **Hugging Face** depuis le [catalogue des modèles](/site/models).

Rendez-vous dès maintenant dans [mAI Chat](/) et ouvrez le sélecteur de modèles pour tester **mAI-1-Light**, **mAI-1.2-Light**, **mAI-1.5-Light**, ainsi que nos éditions **Apex** et **Opal**.
