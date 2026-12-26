---
title: "Modèles d'IA mAI (Cloud & Locaux)"
description: "Vue d'ensemble des séries mAI-3, mAI-2.5, mAI-2 et des modèles locaux / hybrides (Ollama, Hugging Face, Cloud mAI)."
category: "Modèles d'IA"
order: 1
---

# Modèles d'IA mAI

La suite mAI combine des modèles **Cloud** à large fenêtre de contexte (jusqu'à **1M tokens**) accessibles directement dans vos applications officielles et des modèles **Open Source / Locaux** optimisés pour **Ollama**, **Hugging Face** et le **Cloud mAI**. Consultez les fiches détaillées sur la page [Modèles](/models).

## Série mAI-3 (Cloud & Open Source)

| Modèle | Identifiant | Usage principal | Contexte / Sortie max | Disponibilité | Fiche |
|---|---|---|---|---|---|
| **mAI-3-Opal** | `mai-3-opal` | Raisonnement complexe, architecture logicielle et missions critiques | `1M` / `128K` | Cloud (Plus / Pro / Max) | [Fiche](/docs?doc=modeles/mai-3-opal) |
| **mAI-3-Apex** | `mai-3-apex` | Hautes performances à coût maîtrisé, code & analyse | `1M` / `128K` | Cloud (Plus / Pro / Max) | [Fiche](/docs?doc=modeles/mai-3-apex) |
| **mAI-3-Omni** | `mai-3-omni` | Modèle Cloud agile, vision, outils et tâches quotidiennes | `1M` / `128K` | Cloud gratuit & payants | [Fiche](/docs?doc=modeles/mai-3-omni) |
| **mAI-3-OSS** *(4B)* | `mAI-3-OSS` | Modèle ouvert polyvalent, réflexion légère, vision & outils | `256K` / `32K` | Local (Ollama / HF) + Cloud payants | [Fiche](/docs?doc=modeles/mai-3-oss) |
| **mAI-3-Coder-OSS** *(4B)* | `mAI-3-Coder-OSS` | Spécialisé code multi-langages, vision & outils | `256K` / `32K` | Local (Ollama / HF) + Cloud payants | [Fiche](/docs?doc=modeles/mai-3-coder-oss) |
| **mAI-3-Omni-OSS** *(2B)* | `mAI-3-Omni-OSS` | Ultra-rapide, vision & outils pour usages quotidiens | `256K` / `32K` | Local (Ollama / HF) + Cloud gratuit | [Fiche](/docs?doc=modeles/mai-3-omni-oss) |

## Série mAI-2.5 & mAI-2 (Cloud)

| Modèle | Identifiant | Points forts | Contexte / Sortie max | Fiche |
|---|---|---|---|---|
| **mAI-2.5-Opal** | `mai-2.5-opal` | Intelligence cognitive avancée, code et computer use | `1M` / `384K` | [Fiche](/docs?doc=modeles/mai-2.5-opal) |
| **mAI-2.5-Apex** | `mai-2.5-apex` | Rigueur analytique, audit de sécurité et ingénierie | `1M` / `256K` | [Fiche](/docs?doc=modeles/mai-2.5-apex) |
| **mAI-2.5-Omni** | `mai-2.5-omni` | Exécution rapide, polyvalence quotidienne et automatisation | `1M` / `128K` | [Fiche](/docs?doc=modeles/mai-2.5-omni) |
| **mAI-2** | `mai-2` | Modèle phare équilibré de génération mAI-2 | `1M` / `384K` | [Fiche](/docs?doc=modeles/mai-2) |
| **mAI-2-Mini** | `mai-2-mini` | Latence réduite pour tâches courantes | `1M` / `128K` | [Fiche](/docs?doc=modeles/mai-2-mini) |

## Modèles locaux & hybrides (mAI-1.5, mAI-1.2, mAI-1)

- **Gamme mAI-1.5** : `mAI-1.5-Light` (4B), `mAI-1.5-Apex` (9B), `mAI-1.5-Opal` (27B), contexte `256K`, vision multimodale, raisonnement et appel d'outils.
- **Gammes mAI-1.2 & mAI-1** : déclinaisons `Light`, `Apex`, `Opal` et `mAI-1` exécutables **100 % localement** via Ollama (`ollama run mDevsLabs/…`) ou en cloud hybride sur **mAI Cloud** (les versions `Light` restent gratuites pour tous les forfaits).

## Choisir le bon modèle

- **Raisonnement complexe, refactoring massif, computer use** : privilégiez **mAI-3-Opal** ou **mAI-2.5-Opal**.
- **Développement rapide et revues de code** : **mAI-3-Apex**, **mAI-3-Coder-OSS** ou **mAI-2.5-Apex**.
- **Usage quotidien gratuit & latence minimale** : **mAI-3-Omni** (Cloud) ou **mAI-3-Omni-OSS** (local 2B / Cloud gratuit).
- **Confidentialité stricte hors-ligne** : **mAI-3-OSS** / **mAI-1.5-Opal** via Ollama en local.
