---
title: "mAI-3-Coder-OSS"
description: "Fiche technique, déploiement local et Cloud API de mAI-3-Coder-OSS (4B code)."
category: "Fiches modèles"
order: 5
---

![mAI-3-Coder-OSS](/site/mai-3-oss/mAI-3-OSS-Coder.png)

# mAI-3-Coder-OSS

mAI-3-Coder-OSS est la déclinaison spécialisée développement logiciel (4B paramètres) de la famille ouverte mAI-3. Conçu pour coder dans de multiples langages, il prend en charge un contexte de 256K tokens, la vision multimodale et les appels d'outils natifs en exécution locale comme dans le Cloud via l'API mAI.

| Caractéristique | Valeur |
| --- | --- |
| Identifiant | mAI-3-Coder-OSS |
| Paramètres | 4B |
| Positionnement | Codage multi-langages (Local & Cloud API mAI) |
| Contexte déclaré | 256K (262 144 tokens) |
| Sortie maximale déclarée | 32 768 tokens |
| Entrée image & vision | Oui (Multimodal natif) |
| Appels d'outils (Tools) | Oui (Natifs) |
| Accès Cloud mAI (API mAI) | Plus, Pro, Max |
| Licence indiquée | Apache-2.0 |
| Date de sortie indiquée | Janvier 2027 (`01/2027`) |

## Avancées technologiques majeures

### 1. Polyvalence multi-langages et revue de code
Entraîné sur des dépôts variés (TypeScript, Python, Rust, Go, C++, SQL, shell), mAI-3-Coder-OSS génère, corrige et explique des correctifs propres tout en respectant les conventions du projet.

### 2. Compréhension étendue à 256K et maquettes visuelles
Grâce à ses **256K tokens** et à la **vision native**, il croise simultanément plusieurs fichiers source, journaux de trace et captures d'interface UI.

### 3. Intégration aux outils développeurs
Supporte nativement les appels d'outils pour le **Mode Agent**, l'édition assistée et les workflows automatisés dans le Cloud ou sur poste local.

---

## Comparatif technique au sein des gammes ouvertes mAI

| Caractéristique | mAI-3-Coder-OSS | mAI-3-OSS | mAI-3-Omni-OSS | mAI-1.5-Opal |
|:---|:---:|:---:|:---:|:---:|
| **Paramètres** | 4B | 4B | 2B | 27B |
| **Contexte** | 256K | 256K | 256K | 256K |
| **Vision (images)** | Oui | Oui | Oui | Oui |
| **Appels d'outils (Tools)** | Oui | Oui | Oui | Oui |
| **Exécution Cloud API mAI** | Plus, Pro, Max | Plus, Pro, Max | Gratuit (Free+) | Plus, Pro, Max |

> **Note benchmarks** : aucune campagne d'évaluation standardisée commune (type `Intelligence Index v5.0` / `Terminal-Bench 4.1`) n'est encore publiée pour la gamme ouverte `mAI-3-OSS`.

---

## Exécuter avec Ollama

~~~sh
ollama run mDevsLabs/mAI-3-Coder-OSS
~~~

## Télécharger les poids depuis Hugging Face

~~~sh
hf download mDevsLabs/mAI-3-Coder-OSS
~~~
