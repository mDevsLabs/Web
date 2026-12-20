---
title: "mAI-3-Apex"
description: "Fiche complète, caractéristiques, avancées et benchmarks de mAI-3-Apex (Cloud 1 M)."
category: "Fiches modèles"
order: 2
---

![mAI-3-Apex](/site/mai-3-apex/mAI-3-Apex.png)

# mAI-3-Apex

mAI-3-Apex est le modèle Cloud de la génération mAI-3 pensé pour offrir une intelligence de pointe à bas coût, au meilleur rapport qualité/prix. Il combine grande rapidité, fenêtre de contexte d'un million de tokens, vision multimodale et maîtrise complète des outils.

| Caractéristique | Valeur |
| --- | --- |
| Identifiant | mai-3-apex |
| Positionnement | Intelligence à bas coût & Meilleur rapport qualité/prix |
| Contexte déclaré | 1 000 000 tokens |
| Sortie maximale déclarée | 256 000 tokens |
| Entrée image & vision | Oui (Multimodal natif) |
| Appels d'outils (Tools) | Oui (Natifs) |
| Entrée documents & fichiers | Oui |
| Accès Cloud mAI | Plus, Pro, Max |
| Licence indiquée | Propriétaire |
| Date de sortie indiquée | Janvier 2027 (`01/2027`) |

## Avancées technologiques majeures

mAI-3-Apex maximise l'intelligence utile par jeton consommé :

### 1. Raisonnement haute précision à coût maîtrisé
Doté de quatre niveaux d'effort configurables (`low`, `medium`, `high`, `xhigh`), mAI-3-Apex ajuste sa profondeur d'analyse selon la complexité du problème, atteignant **62** à l'`Intelligence Index (v5.0)` et **71.3** sur `HLE`.

### 2. Référence pour le code agentique et la revue de PR
Optimisé pour la qualité du code prêt pour la production (`FrontierCode 2.0` à **46.2**, `FrontierSWE 2` à **62.4**, `Coding Agent Index` à **58.6**), mAI-3-Apex excelle dans la refactorisation multi-fichiers, l'audit de sécurité (`SEC-Bench Pro` à **90.5**, `CWE-Bench` à **70.7**) et le débogage automatisé dans le **Mode Agent**.

### 3. Fiabilité sur les workflows d'outils et de terminal
Avec **65.2** sur `Terminal-Bench 4.1` et **75.8** sur `Agents' Last Exam (v1.1)`, Apex exécute les tâches shell, API et bureautiques multi-étapes avec une latence et une consommation très contenues.

---

## Benchmarks

Évaluations comparatives exclusives face à mAI-3 Opal, mAI-3 Omni et aux générations mAI précédentes :

| Benchmark | mAI-3 Apex | mAI-3 Opal | mAI-3 Omni | mAI-2.5 Apex | mAI-2 |
|:---|---:|---:|---:|---:|---:|
| **Intelligence Index (v5.0)** | 62 | 59 | 54 | — | — |
| **GPQA Diamond** | 96.3 | 96.5 | 96.8 | 94.3 | 90.9 |
| **HLE (Humanity's Last Exam)** | 71.3 | 69.1 | 58.8 | 46.2 | 36.8 |
| **Terminal-Bench 4.0** | 63.6 | 65.2 | — | 50.3 | 31.2 |
| **Terminal-Bench 4.1** | 65.2 | 66.2 | 57.0 | — | — |
| **FrontierSWE 2** | 62.4 | 61.2 | — | — | — |
| **FrontierCode 2.0** | 46.2 | 40.0 | 39.0 | — | — |
| **Coding Agent Index** | 58.6 | 59 | 52 | — | — |
| **SEC-Bench Pro** | 90.5 | 88.2 | — | 83.3 | 62.8 |
| **CWE-Bench** | 70.7 | 71.0 | — | — | — |
| **Agents' Last Exam (v1.1)** | 75.8 | 77.4 | 71.6 | — | — |

### Notes de méthode

- Un tiret cadratin (`—`) indique qu'aucune mesure équivalente sous la même version de harnais n'est publiée pour le modèle ou la génération comparée.
- Les scores `62` (`Intelligence Index v5.0`) et `96.3` (`GPQA Diamond`) sont mesurés avec l'effort de réflexion `xhigh` (non disponible sur mAI-3-Opal, plafonné à `high`).
- Sur `Terminal-Bench 4.1`, les résultats s'échelonnent entre `61.2` et `65.2` selon le palier d'effort sélectionné. `Terminal-Bench 4.0` et `4.1` reposent sur des harnais distincts et sont présentés séparément.
- Le score `CWE-Bench` de mAI-3-Apex (`70.7`) correspond à l'évaluation `CWE-Bench v2`.

## Disponibilité

Disponible dans le Cloud sur la plateforme mAI (Chat, Mode Agent, Mode Plan et Vibe) pour les forfaits **Plus, Pro et Max**.
