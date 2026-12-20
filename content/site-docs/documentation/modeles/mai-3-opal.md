---
title: "mAI-3-Opal"
description: "Fiche complète, caractéristiques, avancées et benchmarks de mAI-3-Opal (Cloud 1 M)."
category: "Fiches modèles"
order: 1
---

![mAI-3-Opal](/site/mai-3-opal/mAI-3-Opal.png)

# mAI-3-Opal

mAI-3-Opal est le fleuron de la génération mAI-3 dans le Cloud. Conçu pour les tâches complexes et le raisonnement puissant, il associe une fenêtre de contexte d'un million de tokens, l'analyse multimodale (texte, images, fichiers) et l'orchestration complète d'outils sur la plateforme mAI.

| Caractéristique | Valeur |
| --- | --- |
| Identifiant | mai-3-opal |
| Positionnement | Tâches complexes & Raisonnement puissant (Flagship Cloud) |
| Contexte déclaré | 1 000 000 tokens |
| Sortie maximale déclarée | 256 000 tokens |
| Entrée image & vision | Oui (Multimodal natif) |
| Appels d'outils (Tools) | Oui (Natifs) |
| Entrée documents & fichiers | Oui |
| Accès Cloud mAI | Plus, Pro, Max |
| Licence indiquée | Propriétaire |
| Date de sortie indiquée | Janvier 2027 (`01/2027`) |

## Avancées technologiques majeures

mAI-3-Opal établit un nouveau standard de fiabilité sur trois axes :

### 1. Raisonnement approfondi à long horizon
mAI-3-Opal explore et vérifie des chaînes de déduction complexes avant de répondre, avec des paliers d'effort configurables (`low`, `medium`, `high`). Sur les questions scientifiques de niveau doctoral et les problèmes logiques multi-étapes, il surpasse nettement les générations mAI-2.5 et mAI-2.

### 2. Ingénierie logicielle et cybersécurité
Capable d'analyser des bases de code entières sur 1 million de tokens, mAI-3-Opal détecte les vulnérabilités complexes (`SEC-Bench Pro` à 88.2 %, `CWE-Bench` à 71.0 %), conduit des refactorisations d'envergure et résout des tâches d'ingénierie de bout en bout (`FrontierSWE 2` à 61.2 %).

### 3. Autonomie outillée et agents longue durée
Entraîné pour piloter des environnements terminal, navigateurs et serveurs MCP sur de nombreuses itérations, mAI-3-Opal atteint `66.2` sur `Terminal-Bench 4.1` et `77.4` sur `Agents' Last Exam (v1.1)`.

---

## Benchmarks

Évaluations comparatives exclusives face aux générations mAI précédentes (`mAI-2.5` et `mAI-2`) :

| Benchmark | mAI-3 Opal | mAI-2.5 Opal | mAI-2.5 Apex | mAI-2 |
|:---|---:|---:|---:|---:|
| **Intelligence Index (v5.0)** | 59 | — | — | — |
| **GPQA Diamond** | 96.5 | 95.4 | 94.3 | 90.9 |
| **HLE (Humanity's Last Exam)** | 69.1 | 52.9 | 46.2 | 36.8 |
| **Terminal-Bench 4.0** | 65.2 | 56.1 | 50.3 | 31.2 |
| **Terminal-Bench 4.1** | 66.2 | — | — | — |
| **FrontierSWE 2** | 61.2 | — | — | — |
| **FrontierCode 2.0** | 40.0 | — | — | — |
| **Coding Agent Index** | 59 | — | — | — |
| **SEC-Bench Pro** | 88.2 | 78.8 | 83.3 | 62.8 |
| **CWE-Bench** | 71.0 | — | — | — |
| **Agents' Last Exam (v1.1)** | 77.4 | — | — | — |

### Notes de méthode

- Un tiret cadratin (`—`) indique qu'aucune mesure équivalente sous la même version de harnais n'est publiée pour la génération comparée.
- Les scores de **mAI-3-Opal** sont mesurés jusqu'au palier d'effort maximal `high` ; **mAI-3-Apex** et **mAI-3-Omni** disposent d'un palier `xhigh` supplémentaire, ce qui peut leur permettre de dépasser ponctuellement Opal sur certains indices globaux ou scientifiques.
- Sur **Terminal-Bench Science**, mAI-3-Opal atteint `64.8`.

## Disponibilité

Disponible dans le Cloud sur la plateforme mAI (Chat, Mode Agent, Mode Plan et Vibe) pour les forfaits **Plus, Pro et Max**.
