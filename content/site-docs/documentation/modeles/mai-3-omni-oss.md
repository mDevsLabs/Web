---
title: "mAI-3-Omni-OSS"
description: "Fiche technique, déploiement local et Cloud API gratuit de mAI-3-Omni-OSS (2B)."
category: "Fiches modèles"
order: 6
---

![mAI-3-Omni-OSS](/site/mai-3-oss/mAI-3-OSS-Omni.png)

# mAI-3-Omni-OSS

mAI-3-Omni-OSS est le modèle open source compact (2B paramètres) de la famille mAI-3. Optimisé pour la vitesse, l'efficacité et les tâches du quotidien, il offre 256K de contexte, la vision multimodale et les appels d'outils en local ainsi que gratuitement dans le Cloud via l'API mAI.

| Caractéristique | Valeur |
| --- | --- |
| Identifiant | mAI-3-Omni-OSS |
| Paramètres | 2B |
| Positionnement | Vitesse, efficacité & Quotidien (Gratuit) |
| Contexte déclaré | 256K (262 144 tokens) |
| Sortie maximale déclarée | 32 768 tokens |
| Entrée image & vision | Oui (Multimodal natif) |
| Appels d'outils (Tools) | Oui (Natifs) |
| Accès Cloud mAI (API mAI) | **Gratuit** (Free, Plus, Pro, Max) |
| Licence indiquée | Apache-2.0 |
| Date de sortie indiquée | Janvier 2027 (`01/2027`) |

## Avancées technologiques majeures

### 1. Ultra-rapide et économe en ressources
Avec **2B paramètres**, mAI-3-Omni-OSS délivre une latence minimale sur ordinateur portable (y compris CPU ou GPU léger) tout en garantissant une excellente fluidité d'échange.

### 2. Multimodal et outillé même en format compact
Contrairement aux petits modèles limités au texte brut, mAI-3-Omni-OSS gère directement les **images**, les **appels d'outils** et jusqu'à **256K tokens** de contexte.

### 3. Gratuit dans le Cloud via l'API mAI
Accessible sans surcoût dès le forfait **Free** dans mAI Web et mAI Vibe pour une exécution Cloud immédiate sans installation.

---

## Comparatif technique au sein des gammes ouvertes mAI

| Caractéristique | mAI-3-Omni-OSS | mAI-3-OSS | mAI-3-Coder-OSS | mAI-1.5-Light |
|:---|:---:|:---:|:---:|:---:|
| **Paramètres** | 2B | 4B | 4B | 4B |
| **Contexte** | 256K | 256K | 256K | 256K |
| **Vision (images)** | Oui | Oui | Oui | Oui |
| **Appels d'outils (Tools)** | Oui | Oui | Oui | Oui |
| **Exécution Cloud API mAI** | **Gratuit (Free+)** | Plus, Pro, Max | Plus, Pro, Max | **Gratuit (Free+)** |

> **Note benchmarks** : aucune campagne d'évaluation standardisée commune (type `Intelligence Index v5.0` / `Terminal-Bench 4.1`) n'est encore publiée pour la gamme ouverte `mAI-3-OSS`.

---

## Exécuter avec Ollama

~~~sh
ollama run mDevsLabs/mAI-3-Omni-OSS
~~~

## Télécharger les poids depuis Hugging Face

~~~sh
hf download mDevsLabs/mAI-3-Omni-OSS
~~~
