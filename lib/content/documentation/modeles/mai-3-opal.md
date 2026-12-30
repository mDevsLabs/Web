---
title: "mAI-3-Opal"
description: "Fiche complète, caractéristiques, avancées et benchmarks de mAI-3-Opal (Cloud 1 M)."
category: "Fiches modèles"
order: 1
---

![mAI-3-Opal](/site/mai-3-opal/icon.webp)

# mAI-3-Opal

mAI-3-Opal est le fleuron de la génération mAI-3 dans le Cloud. Conçu pour les tâches complexes, le raisonnement approfondi à long horizon et l'ingénierie logicielle agentique, il associe une fenêtre de contexte d'un million de tokens, l'analyse multimodale (texte, images, documents) et l'orchestration complète d'outils sur la plateforme mAI.

| Caractéristique | Valeur |
| --- | --- |
| Identifiant | mai-3-opal |
| Positionnement | Tâches complexes, génie logiciel & Raisonnement de pointe (Cloud) |
| Contexte déclaré | 1 000 000 tokens |
| Sortie maximale déclarée | 128 000 tokens |
| Entrée image & vision | Oui (Multimodal natif) |
| Appels d'outils (Tools) | Oui (Natifs) |
| Entrée documents & fichiers | Oui |
| Paliers d'effort | `low`, `medium`, `high`, `xhigh` |
| Accès Cloud mAI | Plus, Pro, Max |
| Licence indiquée | Propriétaire |
| Date de sortie indiquée | Janvier 2027 (`01/2027`) |

## Avancées technologiques majeures

mAI-3-Opal établit un nouveau standard de fiabilité au sommet de la gamme mAI-3 sur trois axes :

### 1. Raisonnement approfondi à long horizon
mAI-3-Opal explore et vérifie des chaînes de déduction longues avant de répondre, avec quatre paliers d'effort configurables (`low`, `medium`, `high`, `xhigh`). Il atteint **66** sur l'`Intelligence Index (v5.0)`, **97.4 %** sur `GPQA Diamond`, **74.2 %** sur `HLE` et **74.5 %** sur le `Vals Index (v2.2)`.

### 2. Ingénierie logicielle agentique et cybersécurité
Capable d'analyser des bases de code entières sur 1 million de tokens, mAI-3-Opal atteint **65.8 %** sur `FrontierSWE 2`, **49.4 %** sur `FrontierCode 2.0`, **64** sur le `Coding Agent Index`, **92.4 %** sur `SEC-Bench Pro` et **74.8 %** sur `CWE-Bench`.

### 3. Autonomie outillée et contrôle d'environnement
Entraîné pour piloter des environnements terminal, des interfaces graphiques et des serveurs MCP sur de nombreuses itérations, mAI-3-Opal atteint **70.2 %** sur `Terminal-Bench 4.1` (**68.4 %** sur `4.0`), **79.6 %** sur `Agents' Last Exam (v1.1)`, **83.2 %** sur `OSWorld 2.1` (hors-ligne) et **78.4 %** sur `AutomationBench`.

---

## Benchmarks

Évaluations comparatives face à **GPT-6.2-Sol**, **Claude Opus 5.6** et aux autres modèles Cloud de la gamme **mAI-3** (`Opal > Apex > Omni`) :

| Benchmark | mAI-3 Opal | GPT-6.2-Sol | Claude Opus 5.6 | mAI-3 Apex | mAI-3 Omni |
|:---|---:|---:|---:|---:|---:|
| **Intelligence Index (v5.0)** | **66** | 65 | 64 | 61 | 54 |
| **GPQA Diamond** | **97.4 %** | 97.2 % | 96.8 % | 96.4 % | 94.8 % |
| **HLE (Humanity's Last Exam)** | 74.2 % | **74.8 %** | 72.1 % | 68.5 % | 58.8 % |
| **Terminal-Bench 4.0** | 68.4 % | 67.1 % | **69.0 %** | 63.6 % | 54.0 % |
| **Terminal-Bench 4.1** | **70.2 %** | 68.9 % | 69.6 % | 65.2 % | 57.0 % |
| **FrontierSWE 2** | 65.8 % | 64.5 % | **66.2 %** | 61.4 % | 53.2 % |
| **FrontierCode 2.0** | **49.4 %** | 48.7 % | 47.9 % | 45.2 % | 39.0 % |
| **Coding Agent Index** | **64** | 62.8 | 63.5 | 58.6 | 52 |
| **Agents' Last Exam (v1.1)** | **79.6 %** | 78.4 % | 78.9 % | 75.8 % | 71.6 % |
| **OSWorld 2.1 (hors-ligne)** | **83.2 %** | 81.8 % | 82.4 % | 79.4 % | 75.6 % |
| **Vals Index (v2.2)** | 74.5 % | **75.0 %** | 73.2 % | 70.9 % | 67.1 % |
| **AutomationBench** | **78.4 %** | 76.9 % | 77.2 % | 72.8 % | 66.5 % |
| **SEC-Bench Pro** | **92.4 %** | 91.2 % | 91.8 % | 88.6 % | 81.2 % |
| **CWE-Bench** | **74.8 %** | 73.5 % | 74.1 % | 70.7 % | 64.3 % |

### Notes de méthode

- Tous les scores de la gamme **mAI-3** (`mAI-3 Opal`, `mAI-3 Apex`, `mAI-3 Omni`) sont mesurés sous un protocole harmonisé à effort de raisonnement maximal (`xhigh`), respectant la hiérarchie de capacité **Opal > Apex > Omni** sur l'ensemble des épreuves.
- Les comparaisons externes confrontent **mAI-3 Opal** aux modèles amiraux de sa catégorie (**GPT-6.2-Sol** et **Claude Opus 5.6**) sous les mêmes versions de harnais.
- Sur `AutomationBench`, l'ensemble des modèles présentés est évalué sous le protocole unifié `AutomationBench-AA`.
- `Terminal-Bench 4.0` et `4.1` utilisent des environnements distincts et sont présentés séparément.

## Disponibilité

Disponible dans le Cloud sur la plateforme mAI (Chat, Mode Agent, Mode Plan, mAICLI et Vibe) pour les forfaits **Plus, Pro et Max**.
