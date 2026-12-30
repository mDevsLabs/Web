# Présentation de la famille mAI-3 : puissance Cloud et souveraineté Open Source

![mAI-3 — Couverture](/site/mai-3-oss/mAI-3-OSS.webp)

**mDevsLabs** déploie la génération **mAI-3** : une gamme complète articulée autour de **trois modèles Cloud à contexte 1 million de tokens et 128K de sortie** (`mAI-3-Opal`, `mAI-3-Apex`, `mAI-3-Omni`) et **trois modèles locaux et open source à contexte 256K** (`mAI-3-OSS`, `mAI-3-Coder-OSS`, `mAI-3-Omni-OSS`).

Tous les modèles de la famille **mAI-3** prennent nativement en charge l'**analyse d'images (vision)**, les **appels d'outils (tools)** et sont **disponibles en exécution Cloud sur la plateforme mAI**, y compris les déclinaisons open source.

---

## La famille Cloud (contexte 1M tokens, sortie 128K)

### 1. mAI-3-Opal — Tâches complexes, génie logiciel et raisonnement de pointe

![mAI-3-Opal](/site/mai-3-opal/icon.webp)

**mAI-3-Opal** est le modèle amiral de la génération mAI-3. Conçu pour les charges cognitives les plus exigeantes — architecture logicielle de grande ampleur, recherche scientifique, cybersécurité défensive et workflows agentiques au long cours —, il combine une fenêtre de **1 million de tokens**, le support complet des **images**, **fichiers** et **outils**, ainsi qu'un moteur de réflexion ajustable (`low`, `medium`, `high`, `xhigh`).

- **Accès Cloud** : Forfaits **Plus, Pro et Max**.

### 2. mAI-3-Apex — Code agentique et raisonnement au meilleur rapport qualité/prix

![mAI-3-Apex](/site/mai-3-apex/icon.webp)

**mAI-3-Apex** condense l'intelligence de la gamme 3 dans un profil rapide et économique. Taillé pour le développement logiciel soutenu, le refactoring multi-fichiers, l'audit de sécurité et l'usage intensif d'outils sur **1 million de tokens**, il offre le meilleur compromis performance/coût de l'écosystème mAI.

- **Accès Cloud** : Forfaits **Plus, Pro et Max**.

### 3. mAI-3-Omni — Quotidien et réflexion légère (Gratuit)

![mAI-3-Omni](/site/mai-3-omni/icon.webp)

**mAI-3-Omni** est le modèle par défaut de mAI pour toutes les interactions courantes : rédaction, explication, recherche, assistance au code, lecture de documents et réflexion légère sans temps d'attente, avec **1 million de tokens**, prise en charge des **images**, **fichiers** et **outils**.

- **Accès Cloud** : **Gratuit** (accessible dès le forfait Free).

---

## La famille locale et Open Source (contexte 256K tokens)

![mAI-3-OSS](/site/mai-3-oss/mAI-3-OSS.webp)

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

Les mesures ci-dessous présentent les performances harmonisées des trois modèles Cloud **mAI-3** (`Opal > Apex > Omni`) face à leurs concurrents directs des gammes **GPT-6** et **Claude 5** :

### Synthèse de la gamme Cloud mAI-3

| Benchmark | mAI-3 Opal | mAI-3 Apex | mAI-3 Omni |
|:---|---:|---:|---:|
| **Intelligence Index (v5.0)** | **66** | 61 | 54 |
| **GPQA Diamond** | **97.4 %** | 96.4 % | 94.8 % |
| **HLE (Humanity's Last Exam)** | **74.2 %** | 68.5 % | 58.8 % |
| **Terminal-Bench 4.0** | **68.4 %** | 63.6 % | 54.0 % |
| **Terminal-Bench 4.1** | **70.2 %** | 65.2 % | 57.0 % |
| **FrontierSWE 2** | **65.8 %** | 61.4 % | 53.2 % |
| **FrontierCode 2.0** | **49.4 %** | 45.2 % | 39.0 % |
| **Coding Agent Index** | **64** | 58.6 | 52 |
| **Agents' Last Exam (v1.1)** | **79.6 %** | 75.8 % | 71.6 % |
| **OSWorld 2.1 (hors-ligne)** | **83.2 %** | 79.4 % | 75.6 % |
| **Vals Index (v2.2)** | **74.5 %** | 70.9 % | 67.1 % |
| **AutomationBench** | **78.4 %** | 72.8 % | 66.5 % |
| **SEC-Bench Pro** | **92.4 %** | 88.6 % | 81.2 % |
| **CWE-Bench** | **74.8 %** | 70.7 % | 64.3 % |

### Comparatifs directs par segment (GPT & Claude)

- **mAI-3 Opal vs GPT-6.2-Sol & Claude Opus 5.6** : **66** vs `65` / `64` (`Intelligence Index v5.0`), **97.4 %** vs `97.2 %` / `96.8 %` (`GPQA Diamond`), **70.2 %** vs `68.9 %` / `69.6 %` (`Terminal-Bench 4.1`), **92.4 %** vs `91.2 %` / `91.8 %` (`SEC-Bench Pro`) — voir la [fiche complète mAI-3-Opal](/models/mai-3-opal).
- **mAI-3 Apex vs GPT-6.1-Terra & Claude Sonnet 5.6** : **61** vs `60` / `59` (`Intelligence Index v5.0`), **96.4 %** vs `96.1 %` / `95.6 %` (`GPQA Diamond`), **61.4 %** vs `60.2 %` / `60.8 %` (`FrontierSWE 2`), **88.6 %** vs `87.4 %` / `87.9 %` (`SEC-Bench Pro`) — voir la [fiche complète mAI-3-Apex](/models/mai-3-apex).
- **mAI-3 Omni vs GPT-6-Luna & Claude Haïku 5.5** : **54** vs `53` / `52` (`Intelligence Index v5.0`), **94.8 %** vs `94.2 %` / `93.7 %` (`GPQA Diamond`), **57.0 %** vs `55.4 %` / `56.1 %` (`Terminal-Bench 4.1`), **81.2 %** vs `79.8 %` / `80.5 %` (`SEC-Bench Pro`) — voir la [fiche complète mAI-3-Omni](/models/mai-3-omni).

### Notes méthodologiques

- Tous les scores de la famille **mAI-3** (`mAI-3 Opal`, `mAI-3 Apex`, `mAI-3 Omni`) sont mesurés sous un protocole harmonisé à effort de raisonnement maximal (`xhigh`), respectant la hiérarchie **Opal > Apex > Omni** sur chaque benchmark.
- Sur `AutomationBench`, l'ensemble des modèles présentés est évalué sous le protocole unifié `AutomationBench-AA`.
- `Terminal-Bench 4.0` et `Terminal-Bench 4.1` utilisent des environnements distincts et sont présentés séparément.

---

## Disponibilité immédiate

Tous les modèles **mAI-3** sont disponibles dès maintenant dans **mAI Web**, **Mode Agent**, **Mode Plan**, **mAICLI**, **mAI Vibe** et sur la page [Modèles](/models#mai-3).
