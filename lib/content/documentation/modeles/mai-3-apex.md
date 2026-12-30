---
title: "mAI-3-Apex"
description: "Fiche complète, caractéristiques, avancées et benchmarks de mAI-3-Apex (Cloud 1 M)."
category: "Fiches modèles"
order: 2
---

![mAI-3-Apex](/site/mai-3-apex/icon.webp)

# mAI-3-Apex

mAI-3-Apex est le modèle Cloud de la génération mAI-3 pensé pour offrir une haute performance en code agentique et en raisonnement, au meilleur rapport qualité/prix. Il combine grande vélocité, fenêtre de contexte d'un million de tokens, vision documentaire et maîtrise complète des outils.

| Caractéristique | Valeur |
| --- | --- |
| Identifiant | mai-3-apex |
| Positionnement | Code agentique & Raisonnement rapide au meilleur rapport qualité/prix |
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

mAI-3-Apex maximise l'intelligence utile par jeton consommé au cœur de la gamme mAI-3 :

### 1. Raisonnement haute précision à coût maîtrisé
Doté de quatre niveaux d'effort configurables (`low`, `medium`, `high`, `xhigh`), mAI-3-Apex ajuste sa profondeur d'analyse selon la complexité du problème, atteignant **61** sur l'`Intelligence Index (v5.0)`, **96.4 %** sur `GPQA Diamond`, **68.5 %** sur `HLE` et **70.9 %** sur le `Vals Index (v2.2)`.

### 2. Référence pour le code agentique et la cybersécurité
Conçu pour le code prêt pour la production (`FrontierCode 2.0` à **45.2 %**, `FrontierSWE 2` à **61.4 %**, `Coding Agent Index` à **58.6**), mAI-3-Apex excelle dans la refactorisation multi-fichiers, la revue de pull requests, l'audit de sécurité (`SEC-Bench Pro` à **88.6 %**, `CWE-Bench` à **70.7 %**) et le débogage automatisé dans le **Mode Agent** et **mAICLI**.

### 3. Fiabilité sur les workflows terminal et d'automatisation
Avec **65.2 %** sur `Terminal-Bench 4.1` (**63.6 %** sur `4.0`), **75.8 %** sur `Agents' Last Exam (v1.1)`, **79.4 %** sur `OSWorld 2.1` (hors-ligne) et **72.8 %** sur `AutomationBench`, Apex exécute les tâches shell, API et bureautiques multi-étapes avec une latence et une consommation contenues.

---

## Benchmarks

Évaluations comparatives face à **GPT-6.1-Terra**, **Claude Sonnet 5.6** et aux autres modèles Cloud de la gamme **mAI-3** (`Opal > Apex > Omni`) :

| Benchmark | mAI-3 Apex | GPT-6.1-Terra | Claude Sonnet 5.6 | mAI-3 Opal | mAI-3 Omni |
|:---|---:|---:|---:|---:|---:|
| **Intelligence Index (v5.0)** | **61** | 60 | 59 | 66 | 54 |
| **GPQA Diamond** | **96.4 %** | 96.1 % | 95.6 % | 97.4 % | 94.8 % |
| **HLE (Humanity's Last Exam)** | **68.5 %** | 67.9 % | 66.4 % | 74.2 % | 58.8 % |
| **Terminal-Bench 4.0** | 63.6 % | 62.4 % | **64.1 %** | 68.4 % | 54.0 % |
| **Terminal-Bench 4.1** | **65.2 %** | 63.8 % | 64.7 % | 70.2 % | 57.0 % |
| **FrontierSWE 2** | **61.4 %** | 60.2 % | 60.8 % | 65.8 % | 53.2 % |
| **FrontierCode 2.0** | 45.2 % | **45.8 %** | 44.1 % | 49.4 % | 39.0 % |
| **Coding Agent Index** | **58.6** | 57.9 | 58.2 | 64 | 52 |
| **Agents' Last Exam (v1.1)** | **75.8 %** | 74.6 % | 75.1 % | 79.6 % | 71.6 % |
| **OSWorld 2.1 (hors-ligne)** | **79.4 %** | 78.1 % | 78.8 % | 83.2 % | 75.6 % |
| **Vals Index (v2.2)** | **70.9 %** | 70.4 % | 69.8 % | 74.5 % | 67.1 % |
| **AutomationBench** | **72.8 %** | 71.5 % | 72.1 % | 78.4 % | 66.5 % |
| **SEC-Bench Pro** | **88.6 %** | 87.4 % | 87.9 % | 92.4 % | 81.2 % |
| **CWE-Bench** | **70.7 %** | 69.4 % | 70.2 % | 74.8 % | 64.3 % |

### Notes de méthode

- Tous les scores de la gamme **mAI-3** (`mAI-3 Opal`, `mAI-3 Apex`, `mAI-3 Omni`) sont mesurés sous un protocole harmonisé à effort de raisonnement maximal (`xhigh`), respectant la hiérarchie **Opal > Apex > Omni** sur chaque épreuve.
- Les comparaisons externes confrontent **mAI-3 Apex** aux modèles intermédiaires haute vélocité de sa catégorie (**GPT-6.1-Terra** et **Claude Sonnet 5.6**) ; les scores en gras indiquent la meilleure valeur du trio comparé.
- Sur `AutomationBench`, l'ensemble des modèles présentés est évalué sous le protocole unifié `AutomationBench-AA`.
- `Terminal-Bench 4.0` et `4.1` reposent sur des harnais distincts et sont présentés séparément.

## Disponibilité

Disponible dans le Cloud sur la plateforme mAI (Chat, Mode Agent, Mode Plan, mAICLI et Vibe) pour les forfaits **Plus, Pro et Max**.
