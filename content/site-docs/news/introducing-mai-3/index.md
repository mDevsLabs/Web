# Présentation de la famille mAI-3 : puissance Cloud et souveraineté Open Source

![mAI-3 — Couverture](/site/icon-3.png)

**mDevsLabs** déploie la génération **mAI-3** : une gamme complète articulée autour de **trois modèles Cloud à contexte 1 million de tokens et 128K de sortie** (`mAI-3-Opal`, `mAI-3-Apex`, `mAI-3-Omni`) et **trois modèles locaux et open source à contexte 256K** (`mAI-3-OSS`, `mAI-3-Coder-OSS`, `mAI-3-Omni-OSS`).

Tous les modèles de la famille **mAI-3** prennent nativement en charge l'**analyse d'images (vision)**, les **appels d'outils (tools)** et sont **disponibles en exécution Cloud sur la plateforme mAI**, y compris les déclinaisons open source.

---

## La famille Cloud (contexte 1M tokens, sortie 128K)

### 1. mAI-3-Opal — Tâches complexes, génie logiciel et raisonnement de pointe

![mAI-3-Opal](/site/mai-3-opal/icon.png)

**mAI-3-Opal** est le modèle amiral de la génération mAI-3. Conçu pour les charges cognitives les plus exigeantes — architecture logicielle de grande ampleur, recherche scientifique, raisonnement spatial/3D et workflows agentiques au long cours —, il combine une fenêtre de **1 million de tokens**, le support complet des **images**, **fichiers** et **outils**, ainsi qu'un moteur de réflexion ajustable (`low`, `medium`, `high`, `xhigh`).

- **Accès Cloud** : Forfaits **Plus, Pro et Max**.

### 2. mAI-3-Apex — Code agentique et raisonnement au meilleur rapport qualité/prix

![mAI-3-Apex](/site/mai-3-apex/icon.png)

**mAI-3-Apex** condense l'intelligence de la gamme 3 dans un profil rapide et économique. Taillé pour le développement logiciel soutenu, le refactoring multi-fichiers et l'usage intensif d'outils sur **1 million de tokens**, il offre le meilleur compromis performance/coût de l'écosystème mAI.

- **Accès Cloud** : Forfaits **Plus, Pro et Max**.

### 3. mAI-3-Omni — Quotidien et réflexion légère (Gratuit)

![mAI-3-Omni](/site/mai-3-omni/icon.png)

**mAI-3-Omni** est le modèle par défaut de mAI pour toutes les interactions courantes : rédaction, explication, recherche, assistance au code, lecture de documents et réflexion légère sans temps d'attente, avec **1 million de tokens**, prise en charge des **images**, **fichiers** et **outils**.

- **Accès Cloud** : **Gratuit** (accessible dès le forfait Free).

---

## La famille locale et Open Source (contexte 256K tokens)

![mAI-3-OSS](/site/mai-3-oss/mAI-3-OSS.png)

En parallèle des modèles Cloud, la série **mAI-3 OSS** est accessible en téléchargement local (Ollama et Hugging Face) **et** directement exécutable dans le **Cloud via l'API mAI** avec fenêtre de **256K tokens**, **vision** et **appels d'outils** :

- **mAI-3-OSS (4B)** : réflexion légère et tâches moyennes au quotidien (*Cloud Plus, Pro, Max* et local).
- **mAI-3-Coder-OSS (4B)** : spécialisé pour coder, déboguer et refactorer dans de multiples langages (*Cloud Plus, Pro, Max* et local).
- **mAI-3-Omni-OSS (2B)** : conçu pour la vitesse, l'efficacité et les tâches courantes sur tout appareil (*Cloud Gratuit* dès le forfait Free et local).

| Modèle | Déploiement | Paramètres | Contexte | Sortie max | Images & outils | Accès Cloud mAI |
|:---|:---|:---:|:---:|:---:|:---:|:---|
| **mAI-3-Opal** | Cloud mAI | — | 1M | 128K | Oui | Plus, Pro, Max |
| **mAI-3-Apex** | Cloud mAI | — | 1M | 128K | Oui | Plus, Pro, Max |
| **mAI-3-Omni** | Cloud mAI | — | 1M | 128K | Oui | **Gratuit** (Free+) |
| **mAI-3-OSS** | Local & Cloud API mAI | 4B | 256K | 32K | Oui | Plus, Pro, Max |
| **mAI-3-Coder-OSS** | Local & Cloud API mAI | 4B | 256K | 32K | Oui | Plus, Pro, Max |
| **mAI-3-Omni-OSS** | Local & Cloud API mAI | 2B | 256K | 32K | Oui | **Gratuit** (Free+) |

---

## Benchmarks comparatifs de la famille Cloud mAI-3

Les mesures ci-dessous présentent les performances vérifiées des trois modèles Cloud **mAI-3** face aux générations précédentes **mAI-2.5** et **mAI-2** :

| Benchmark | mAI-3 Opal | mAI-3 Apex | mAI-3 Omni | mAI-2.5 Opal | mAI-2.5 Apex | mAI-2 |
|:---|---:|---:|---:|---:|---:|---:|
| **Intelligence Index (v5.1)** | 65 | 59.1 | — | — | — | — |
| **GPQA Diamond** | 92.3 % | — | 80.5 % | 95.4 % | 94.3 % | 90.9 % |
| **HLE-Diamond** | 75.9 % | 65.7 % | — | — | — | — |
| **Terminal-Bench 4.1** | 73.0 % | 67.9 % | — | — | — | — |
| **FrontierCode 2.0** | 57.6 % | 52.1 % | — | — | — | — |
| **Coding Agent Index** | 60.0 | — | — | — | — | — |
| **SWE-bench Verified** | 80.0 % | 78.8 % | 39.0 % | — | — | — |
| **OSWorld 2.1** | 89.9 % | 89.1 % | 72.4 % | — | — | — |
| **BenchCAD (spatial / 3D)** | 91 | 82 | — | — | — | — |

### Notes méthodologiques

- Un tiret cadratin (`—`) signifie que la métrique ou la version d'épreuve n'a pas été exécutée sous le même harnais pour ce modèle ou cette génération.
- Sur `OSWorld 2.1`, les scores en mode strict atteignent `57.6 %` pour **mAI-3-Opal** et `56.1 %` pour **mAI-3-Apex** ; le score de **mAI-3-Omni** (`72.4 %`) correspond au protocole hors-ligne.
- **mAI-3-Omni** obtient `34` sur l'`Intelligence Index` (protocole de référence), `45.9 %` sur `HLE` (`57.4 %` avec outils), `39.2 %` sur `Terminal-Bench 4.0` et `46.4 %` sur `FrontierCode 1.1`.

---

## Disponibilité immédiate

Tous les modèles **mAI-3** sont disponibles dès maintenant dans **mAI Web**, **Mode Agent**, **Mode Plan**, **mAICLI**, **mAI Vibe** et sur la page [Modèles](/models#mai-3).
