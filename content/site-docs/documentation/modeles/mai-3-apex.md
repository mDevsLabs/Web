---
title: "mAI-3-Apex"
description: "Fiche complète, caractéristiques, avancées et benchmarks de mAI-3-Apex (Cloud 1 M)."
category: "Fiches modèles"
order: 2
---

![mAI-3-Apex](/site/mai-3-apex/mAI-3-Apex.png)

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
| Date de mise à jour | Décembre 2026 (`12/2026`) |

## Avancées technologiques majeures

mAI-3-Apex maximise l'intelligence utile par jeton consommé :

### 1. Raisonnement haute précision à coût maîtrisé
Doté de quatre niveaux d'effort configurables (`low`, `medium`, `high`, `xhigh`), mAI-3-Apex ajuste sa profondeur d'analyse selon la complexité du problème, atteignant **59.1** sur l'`Intelligence Index (v5.1)` et **65.7 %** sur `HLE-Diamond`.

### 2. Référence pour le code agentique et la révision multi-fichiers
Conçu pour le code prêt pour la production (`SWE-bench Verified` à **78.8 %**, `FrontierCode 2.0` à **52.1 %**, `BenchCAD` à **82**), mAI-3-Apex excelle dans la refactorisation multi-fichiers, la revue de pull requests et le débogage automatisé dans le **Mode Agent** et **mAICLI**.

### 3. Fiabilité sur les workflows terminal et interface
Avec **67.9 %** sur `Terminal-Bench 4.1` et **89.1 %** sur `OSWorld 2.1` (**56.1 %** en mode strict), Apex exécute les tâches shell, API et bureautiques multi-étapes avec une latence et une consommation contenues.

---

## Benchmarks

Évaluations comparatives exclusives face à mAI-3 Opal, mAI-3 Omni et aux générations mAI précédentes :

| Benchmark | mAI-3 Apex | mAI-3 Opal | mAI-3 Omni | mAI-2.5 Apex | mAI-2 |
|:---|---:|---:|---:|---:|---:|
| **Intelligence Index (v5.1)** | 59.1 | 65 | — | — | — |
| **HLE-Diamond** | 65.7 % | 75.9 % | — | — | — |
| **Terminal-Bench 4.1** | 67.9 % | 73.0 % | — | — | — |
| **FrontierCode 2.0** | 52.1 % | 57.6 % | — | — | — |
| **SWE-bench Verified** | 78.8 % | 80.0 % | 39.0 % | — | — |
| **OSWorld 2.1** | 89.1 % | 89.9 % | 72.4 % | — | — |
| **BenchCAD (spatial / 3D)** | 82 | 91 | — | — | — |

### Notes de méthode

- Un tiret cadratin (`—`) indique qu'aucune mesure équivalente sous la même version de harnais n'est publiée pour le modèle ou la génération comparée.
- Sur `OSWorld 2.1`, les scores en protocole strict sont de `56.1 %` pour **mAI-3-Apex** et `57.6 %` pour **mAI-3-Opal** ; le score de **mAI-3-Omni** (`72.4 %`) correspond au protocole hors-ligne.
- **mAI-3-Omni** est évalué sur les versions de référence `Intelligence Index` (`34`), `HLE` (`45.9 %`, `57.4 %` avec outils), `Terminal-Bench 4.0` (`39.2 %`) et `FrontierCode 1.1` (`46.4 %`), détaillées sur sa fiche dédiée.

## Disponibilité

Disponible dans le Cloud sur la plateforme mAI (Chat, Mode Agent, Mode Plan, mAICLI et Vibe) pour les forfaits **Plus, Pro et Max**.
