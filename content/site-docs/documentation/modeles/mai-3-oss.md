---
title: "mAI-3-OSS"
description: "Fiche technique, déploiement local (Ollama / Hugging Face) et Cloud API de mAI-3-OSS (4B)."
category: "Fiches modèles"
order: 4
---

![mAI-3-OSS](/site/mai-3-oss/mAI-3-OSS.png)

# mAI-3-OSS

mAI-3-OSS est le modèle open source polyvalent de 4 milliards de paramètres de la génération mAI-3. Pensé pour la réflexion légère et les tâches moyennes, il allie sobriété matérielle, fenêtre de contexte de 256K tokens, vision multimodale et appels d'outils — aussi bien en local sur votre machine que dans le Cloud via l'API mAI.

| Caractéristique | Valeur |
| --- | --- |
| Identifiant | mAI-3-OSS |
| Paramètres | 4B |
| Positionnement | Réflexion légère & Tâches moyennes |
| Contexte déclaré | 256K (262 144 tokens) |
| Sortie maximale déclarée | 32 768 tokens |
| Entrée image & vision | Oui (Multimodal natif) |
| Appels d'outils (Tools) | Oui (Natifs) |
| Accès Cloud mAI (API mAI) | Plus, Pro, Max |
| Licence indiquée | Apache-2.0 |
| Date de sortie indiquée | Janvier 2027 (`01/2027`) |

## Avancées technologiques majeures

### 1. Efficacité sur matériel courant et dans le Cloud mAI
Avec **4B paramètres**, mAI-3-OSS offre une empreinte mémoire contenue (4 Go de VRAM recommandés en local) tout en restant disponible instantanément dans le Cloud sur la plateforme mAI.

### 2. Raisonnement structuré et contexte 256K
Conçu pour décomposer les consignes multi-critères, résumer des dossiers techniques complets et maintenir la cohérence sur **256K tokens**.

### 3. Vision multimodale et appels d'outils natifs
Prend en charge les captures d'écran, documents visuels et schémas ainsi que les appels d'outils structurés pour l'usage en chat comme en agent.

---

## Comparatif technique au sein des gammes ouvertes mAI

| Caractéristique | mAI-3-OSS | mAI-3-Coder-OSS | mAI-3-Omni-OSS | mAI-1.5-Apex |
|:---|:---:|:---:|:---:|:---:|
| **Paramètres** | 4B | 4B | 2B | 9B |
| **Contexte** | 256K | 256K | 256K | 256K |
| **Vision (images)** | Oui | Oui | Oui | Oui |
| **Appels d'outils (Tools)** | Oui | Oui | Oui | Oui |
| **Exécution Cloud API mAI** | Plus, Pro, Max | Plus, Pro, Max | Gratuit (Free+) | Plus, Pro, Max |

> **Note benchmarks** : aucune campagne d'évaluation standardisée commune (type `Intelligence Index v5.0` / `Terminal-Bench 4.1`) n'est encore publiée pour la gamme ouverte `mAI-3-OSS`.

---

## Exécuter avec Ollama

~~~sh
ollama run mDevsLabs/mAI-3-OSS
~~~

## Télécharger les poids depuis Hugging Face

~~~sh
hf download mDevsLabs/mAI-3-OSS
~~~
