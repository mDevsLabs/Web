---
title: "mAI-2.5-Omni"
description: "Fiche complète et benchmarks de mAI-2.5-Omni (Cloud 1 M gratuit)."
category: "Fiches modèles"
order: 9
---

# mAI-2.5-Omni

mAI-2.5-Omni est la déclinaison polyvalente, fluide et ultra-réactive de la génération mAI-2.5. Conçu pour motoriser toutes les tâches du quotidien — de l'écriture assistée au prototypage logiciel rapide et à l'automatisation légère —, il combine une latence minimale avec la profondeur cognitive propre à la génération 2.5.

| Caractéristique | Valeur |
| --- | --- |
| Identifiant | mai-2.5-omni |
| Positionnement | Polyvalence quotidienne & Vitesse d'exécution |
| Contexte déclaré | 1 000 000 tokens |
| Sortie maximale déclarée | 128 000 tokens |
| Entrée image & vision | Oui (Multimodal natif) |
| Entrée documents & fichiers | Oui |
| Licence indiquée | Propriétaire |
| Date de sortie indiquée | Décembre 2026 |

## Avancées technologiques majeures

mAI-2.5-Omni apporte la puissance de la génération 2.5 à la vitesse de l'éclair :

### 1. Raisonnement rapide et pragmatique
Omni est optimisé pour délivrer une réflexion instantanée sur les requêtes quotidiennes tout en conservant une structure analytique soignée. Il cerne immédiatement l'intention de l'utilisateur, élimine les redondances et structure les informations complexes de manière limpide.

### 2. Codage d'agilité et productivité continue
Pour les développeurs au quotidien, mAI-2.5-Omni constitue le compagnon idéal de saisie et de revue : génération rapide de snippets, écriture de scripts bash/python, conversion de schémas de données, documentation de fonctions et écriture de tests unitaires sans temps d'attente perceptible.

### 3. Utilisation de l'ordinateur (Computer Use)
Omni excelle dans l'automatisation bureautique : extraction d'informations de captures d'écran, tri et organisation de documents, navigation web pour la recherche documentaire, remplissage de formulaires et déclenchement d'actions planifiées. Il permet une assistance continue en arrière-plan sans ralentir votre flux de travail.

---

## Benchmarks

mAI-2.5-Omni est comparé aux modèles de classe agile et quotidienne les plus efficients :

| Benchmark | mAI-2.5 Omni | mAI-2 Mini | Claude Haiku 4.5 | Gemini 3.8 Flash | Qwen3.8-Omni-Flash |
|:---|---:|---:|---:|---:|---:|
| **Terminal-Bench 2.1** | 73.0 | 84.3 | — | 89.4 | — |
| **Terminal-Bench 4.0** | 16.4 | — | — | 57.4 | — |
| **DeepSWE v1.1** | 66.6 | 63.4 | 55.2 | 73.7 | 57.8 |
| **SEC-Bench Pro** | 51.8 | — | — | — | — |
| **Agents' Last Exam** | 25.0 | 26.3 | — | — | — |
| **AutomationBench** | 20.7 | 48.8 | 38.6 | — | — |
| **HLE (w/tools)** | — | 55.3 | — | — | — |
| **CyberGym** | — | 84.5 | — | — | — |
| **OSWorld (Computer Use)** | 21.2 | — | — | — | — |
| **GDPVal-AA** | 1437 (v2) | 1773 (v2) | — | 1545 (v2) | — |

### Notes de méthode

- Un tiret cadratin (`—`) indique qu'aucun résultat homologué n'est disponible sous un protocole identique.
- Sur **Terminal-Bench 4.0**, la valeur `16.4` correspond à l'effort de raisonnement maximal (`12.6` sous le protocole Artificial Analysis).
- Sur **AutomationBench**, la valeur `20.7` reflète le barème standard de comparaison ; les variantes **AutomationBench-AA** atteignent `47.8` (high) à `53.2` (max).
- La ligne `GDPVal-AA` évalue la fidélité de réponse et l'utilité générale sur un panel de questions variées (score Elo v2).

### Sources officielles

- [Google DeepMind — Gemini 3.8 Flash](https://deepmind.google/models/model-cards/gemini-3-8-flash/)
- [Qwen — Qwen3.8-Omni-Flash](https://qwen.ai/blog)

## Disponibilité

La date affichée est celle du catalogue de l’application. La disponibilité effective dépend du déploiement sur la plateforme mAI.
