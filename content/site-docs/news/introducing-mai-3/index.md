# Présentation de la famille mAI-3 : puissance Cloud et souveraineté Open Source

![mAI-3 — Cover](/site/icon-3.png)

Aujourd'hui, **mDevsLabs** lance officiellement la génération **mAI-3** : une gamme complète articulée autour de **trois modèles Cloud à contexte 1 million de tokens** (`mAI-3-Opal`, `mAI-3-Apex`, `mAI-3-Omni`) et **trois modèles locaux et open source à contexte 256K** (`mAI-3-OSS`, `mAI-3-Coder-OSS`, `mAI-3-Omni-OSS`).

Tous les modèles de la famille **mAI-3** prennent nativement en charge l'**analyse d'images (vision)**, les **appels d'outils (tools)** et sont **disponibles dès maintenant en exécution Cloud sur la plateforme mAI**, y compris les déclinaisons open source.

---

## La famille Cloud (contexte 1M tokens)

### 1. mAI-3-Opal — Tâches complexes et raisonnement puissant

![mAI-3-Opal](/site/mai-3-opal/icon.png)

**mAI-3-Opal** est le modèle amiral de la génération mAI-3. Conçu pour les charges cognitives les plus exigeantes — architecture logicielle de grande ampleur, recherche scientifique, cybersécurité défensive et workflows agentiques au long cours —, il combine une fenêtre de **1 million de tokens**, le support complet des **images** et des **outils**, ainsi qu'un moteur de réflexion ajustable (`low`, `medium`, `high`).

- **Accès Cloud** : Forfaits **Plus, Pro et Max**.

### 2. mAI-3-Apex — L'intelligence de pointe au meilleur rapport qualité/prix

![mAI-3-Apex](/site/mai-3-apex/icon.png)

**mAI-3-Apex** condense l'intelligence de la gamme 3 dans un profil à haut rendement économique. Taillé pour le développement logiciel soutenu, le refactoring multi-fichiers et l'usage intensif d'outils sur **1 million de tokens**, il offre le meilleur compromis performance/coût de l'écosystème mAI.

- **Accès Cloud** : Forfaits **Plus, Pro et Max**.

### 3. mAI-3-Omni — Quotidien et réflexion légère (Gratuit)

![mAI-3-Omni](/site/mai-3-omni/icon.png)

**mAI-3-Omni** succède comme modèle par défaut de mAI pour toutes les interactions courantes : rédaction, explication, recherche, assistance au code et réflexion légère sans temps d'attente, avec **1 million de tokens**, prise en charge des **images** et des **outils**.

- **Accès Cloud** : **Gratuit** (accessible dès le forfait Free).

---

## La famille locale et Open Source (contexte 256K tokens)

![mAI-3-OSS](/site/mai-3-oss/mAI-3-OSS.png)

En parallèle des modèles Cloud, la série **mAI-3 OSS** est accessible en téléchargement local (Ollama et Hugging Face) **et** directement exécutable dans le **Cloud via l'API mAI** avec fenêtre de **256K tokens**, **vision** et **appels d'outils** :

- **mAI-3-OSS (4B)** : réflexion légère et tâches moyennes au quotidien (*Cloud Plus, Pro, Max* et local).
- **mAI-3-Coder-OSS (4B)** : spécialisé pour coder, déboguer et refactorer dans de multiples langages (*Cloud Plus, Pro, Max* et local).
- **mAI-3-Omni-OSS (2B)** : conçu pour la vitesse, l'efficacité et les tâches courantes sur tout appareil (*Cloud Gratuit* dès le forfait Free et local).

| Modèle | Déploiement | Paramètres | Contexte | Images | Outils | Accès Cloud mAI |
|:---|:---|:---:|:---:|:---:|:---:|:---|
| **mAI-3-Opal** | Cloud mAI | — | 1M | Oui | Oui | Plus, Pro, Max |
| **mAI-3-Apex** | Cloud mAI | — | 1M | Oui | Oui | Plus, Pro, Max |
| **mAI-3-Omni** | Cloud mAI | — | 1M | Oui | Oui | **Gratuit** (Free+) |
| **mAI-3-OSS** | Local & Cloud API mAI | 4B | 256K | Oui | Oui | Plus, Pro, Max |
| **mAI-3-Coder-OSS** | Local & Cloud API mAI | 4B | 256K | Oui | Oui | Plus, Pro, Max |
| **mAI-3-Omni-OSS** | Local & Cloud API mAI | 2B | 256K | Oui | Oui | **Gratuit** (Free+) |

---

## Benchmarks comparatifs mAI-3 vs générations mAI précédentes

Les mesures ci-dessous comparent exclusivement la nouvelle génération **mAI-3** face aux générations précédentes **mAI-2.5** et **mAI-2** sur nos suites d'évaluation standardisées (sans changement de protocole entre les générations comparées).

| Benchmark | mAI-3 Opal | mAI-3 Apex | mAI-3 Omni | mAI-2.5 Opal | mAI-2.5 Apex | mAI-2 |
|:---|---:|---:|---:|---:|---:|---:|
| **Intelligence Index (v5.0)** | 59 | 62 | 54 | — | — | — |
| **GPQA Diamond** | 96.5 | 96.3 | 96.8 | 95.4 | 94.3 | 90.9 |
| **HLE (Humanity's Last Exam)** | 69.1 | 71.3 | 58.8 | 52.9 | 46.2 | 36.8 |
| **Terminal-Bench 4.0** | 65.2 | 63.6 | — | 56.1 | 50.3 | 31.2 |
| **Terminal-Bench 4.1** | 66.2 | 65.2 | 57.0 | — | — | — |
| **FrontierCode 2.0** | 40.0 | 46.2 | 39.0 | — | — | — |
| **FrontierSWE 2** | 61.2 | 62.4 | — | — | — | — |
| **Coding Agent Index** | 59 | 58.6 | 52 | — | — | — |
| **Agents' Last Exam (v1.1)** | 77.4 | 75.8 | 71.6 | — | — | — |
| **SEC-Bench Pro** | 88.2 | 90.5 | — | 78.8 | 83.3 | 62.8 |
| **CWE-Bench** | 71.0 | 70.7 | — | — | — | — |

### Notes méthodologiques

- Un tiret cadratin (`—`) signifie que la métrique ou la version d'épreuve n'a pas été exécutée sous le même harnais pour cette génération.
- Sur `GPQA Diamond` et `Intelligence Index`, les scores de **mAI-3 Apex** (`96.3`, `62`) et **mAI-3 Omni** (`96.8`, `54`) sont relevés à effort `xhigh` (non disponible sur **mAI-3 Opal**, plafonné à `high`) ; **mAI-3 Opal** atteint `64.8` sur la déclinaison `Terminal-Bench Science`.
- Le score `CWE-Bench` de **mAI-3 Apex** (`70.7`) correspond à l'évaluation `CWE-Bench v2`.
- Les scores `Terminal-Bench 4.0` et `Terminal-Bench 4.1` utilisent des environnements distincts et sont présentés séparément.

---

## Disponibilité immédiate

Tous les modèles **mAI-3** sont disponibles dès maintenant dans **mAI Web**, **Mode Agent**, **Mode Plan**, **mAI Vibe** et sur la page [Modèles](/models#mai-3).
