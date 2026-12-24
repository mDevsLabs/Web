---
title: "mAI-3-Omni"
description: "Fiche complète, caractéristiques, avancées et benchmarks de mAI-3-Omni (Cloud 1 M gratuit)."
category: "Fiches modèles"
order: 3
---

![mAI-3-Omni](/site/mai-3-omni/mAI-3-Omni.png)

# mAI-3-Omni

mAI-3-Omni est le modèle Cloud agile et gratuit de la génération mAI-3. Optimisé pour le quotidien, la rapidité et la réflexion légère, il est le modèle par défaut de la plateforme mAI avec une fenêtre d'un million de tokens, l'analyse d'images et de documents, ainsi que les appels d'outils natifs.

| Caractéristique | Valeur |
| --- | --- |
| Identifiant | mai-3-omni |
| Positionnement | Quotidien, vitesse & Réflexion légère (Gratuit) |
| Contexte déclaré | 1 000 000 tokens |
| Sortie maximale déclarée | 128 000 tokens |
| Entrée image & vision | Oui (Multimodal natif) |
| Entrée documents & fichiers | Oui |
| Appels d'outils (Tools) | Oui (Natifs) |
| Paliers d'effort | `low`, `medium`, `high`, `xhigh` |
| Accès Cloud mAI | **Gratuit** (Free, Plus, Pro, Max) |
| Licence indiquée | Propriétaire |
| Date de mise à jour | Décembre 2026 (`12/2026`) |

## Avancées technologiques majeures

mAI-3-Omni démocratise les capacités de la troisième génération mAI :

### 1. Réactivité instantanée et réflexion modulable
Conçu pour fluidifier chaque échange quotidien, mAI-3-Omni répond rapidement par défaut tout en pouvant activer une réflexion plus poussée (`low`, `medium`, `high`, `xhigh`) lorsqu'une question demande davantage d'analyse (**80.5 %** sur `GPQA Diamond`, **45.9 %** sur `HLE` et **57.4 %** avec outils).

### 2. Codage quotidien et assistance multimodale sur 1M tokens
Avec un contexte d'un million de tokens et la prise en charge native des images et fichiers, mAI-3-Omni traite longs documents, journaux applicatifs et scripts quotidiens avec **46.4 %** sur `FrontierCode 1.1` et **39.0 %** sur `SWE-bench Verified`.

### 3. Appels d'outils et automatisation sans friction
mAI-3-Omni exécute de façon fiable les outils de recherche web, les connecteurs MCP et les tâches d'automatisation avec **72.4 %** sur `OSWorld 2.1` (hors-ligne) et **39.2 %** sur `Terminal-Bench 4.0`.

---

## Benchmarks

Évaluations de référence au sein de la famille mAI :

| Benchmark | mAI-3 Omni | mAI-3 Apex | mAI-3 Opal | mAI-2 |
|:---|---:|---:|---:|---:|
| **Intelligence Index** | 34 | — | — | — |
| **GPQA Diamond** | 80.5 % | — | 92.3 % | 90.9 % |
| **HLE (Humanity's Last Exam)** | 45.9 % | — | — | 36.8 % |
| **HLE avec outils** | 57.4 % | — | — | — |
| **Terminal-Bench 4.0** | 39.2 % | — | — | 31.2 % |
| **FrontierCode 1.1** | 46.4 % | — | — | — |
| **SWE-bench Verified** | 39.0 % | 78.8 % | 80.0 % | — |
| **OSWorld 2.1** | 72.4 % | 89.1 % | 89.9 % | — |

### Notes de méthode

- Un tiret cadratin (`—`) indique qu'aucune mesure équivalente sous la même version de harnais n'est publiée pour le modèle ou la génération comparée.
- Les évaluations `Intelligence Index (v5.1)`, `HLE-Diamond`, `Terminal-Bench 4.1`, `FrontierCode 2.0` et `BenchCAD` de **mAI-3-Opal** et **mAI-3-Apex** reposent sur une révision de harnais distincte et figurent sur leurs fiches respectives.
- Sur `OSWorld 2.1`, le score de **mAI-3-Omni** (`72.4 %`) correspond au protocole hors-ligne.

## Disponibilité

Accessible gratuitement pour tous les utilisateurs dès le forfait **Free** (ainsi que Plus, Pro et Max) sur **mAI Web** (mode Chat) et **mAI Vibe** ; disponible en mode **Plan**, **Agent** et **mAICLI** sur les forfaits Plus, Pro et Max.
