---
title: "mAI-3-Opal"
description: "Fiche complète, caractéristiques, avancées et benchmarks de mAI-3-Opal (Cloud 1 M)."
category: "Fiches modèles"
order: 1
---

![mAI-3-Opal](/site/mai-3-opal/mAI-3-Opal.png)

# mAI-3-Opal

mAI-3-Opal est le fleuron de la génération mAI-3 dans le Cloud. Conçu pour les tâches complexes, le raisonnement de pointe et l'ingénierie logicielle agentique, il associe une fenêtre de contexte d'un million de tokens, l'analyse multimodale (texte, images, documents), le raisonnement spatial et l'orchestration complète d'outils sur la plateforme mAI.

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
| Date de mise à jour | Décembre 2026 (`12/2026`) |

## Avancées technologiques majeures

mAI-3-Opal établit un nouveau standard de fiabilité sur trois axes :

### 1. Raisonnement approfondi adaptatif
mAI-3-Opal explore et vérifie des chaînes de déduction longues avant de répondre, avec quatre paliers d'effort configurables (`low`, `medium`, `high`, `xhigh`). Il atteint **65** sur l'`Intelligence Index (v5.1)`, **75.9 %** sur `HLE-Diamond` et **92.3 %** sur `GPQA Diamond`.

### 2. Ingénierie logicielle agentique et conception spatiale
Capable d'analyser des bases de code entières sur 1 million de tokens, mAI-3-Opal atteint **80.0 %** sur `SWE-bench Verified`, **57.6 %** sur `FrontierCode 2.0`, **60.0** sur le `Coding Agent Index` et **91** sur `BenchCAD` pour le raisonnement spatial et 3D.

### 3. Autonomie outillée et contrôle d'environnement
Entraîné pour piloter des environnements terminal, des interfaces graphiques et des serveurs MCP sur de nombreuses itérations, mAI-3-Opal atteint **73.0 %** sur `Terminal-Bench 4.1` et **89.9 %** sur `OSWorld 2.1` (**57.6 %** en mode strict).

---

## Benchmarks

Évaluations comparatives exclusives face aux autres modèles mAI-3 et aux générations mAI précédentes (`mAI-2.5` et `mAI-2`) :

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

### Notes de méthode

- Un tiret cadratin (`—`) indique qu'aucune mesure équivalente sous la même version de harnais n'est publiée pour le modèle ou la génération comparée.
- Sur `OSWorld 2.1`, les scores en protocole strict sont de `57.6 %` pour **mAI-3-Opal** et `56.1 %` pour **mAI-3-Apex** ; le score de **mAI-3-Omni** (`72.4 %`) correspond au protocole hors-ligne.
- **mAI-3-Omni** est mesuré sur les versions de référence `Intelligence Index` (`34`), `HLE` (`45.9 %`, `57.4 %` avec outils), `Terminal-Bench 4.0` (`39.2 %`) et `FrontierCode 1.1` (`46.4 %`), présentées séparément sur sa fiche dédiée.

## Disponibilité

Disponible dans le Cloud sur la plateforme mAI (Chat, Mode Agent, Mode Plan, mAICLI et Vibe) pour les forfaits **Plus, Pro et Max**.
