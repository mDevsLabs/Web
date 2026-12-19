# Sortie officielle de la série mAI-3-OSS : 256K, vision, outils et Cloud mAI

![Série mAI-3-OSS](/site/mai-3-oss/mAI-3-OSS.png)

Après sa phase de preview, **mDevsLabs** publie aujourd'hui la version finale de la série **mAI-3-OSS** : trois modèles **open source** conçus pour l'exécution locale sur votre matériel **et** désormais accessibles **en exécution Cloud via l'API mAI** directement depuis mAI Web, mAI Agent et mAI Code.

**Trois modèles complémentaires composent cette série : `mAI-3-OSS`, `mAI-3-Omni-OSS` et `mAI-3-Coder-OSS`.** Tous bénéficient d'une fenêtre de **contexte étendue à 256K tokens**, de la **vision multimodale** et du support natif des **appels d'outils (tools)**.

---

## Trois modèles open source taillés pour chaque usage

### 1. mAI-3-OSS — Réflexion légère et tâches moyennes (4B)

![mAI-3-OSS](/site/mai-3-oss/mAI-3-OSS.png)

Avec ses **4 milliards de paramètres**, **mAI-3-OSS** trouve l'équilibre juste entre qualité analytique et sobriété matérielle. Pensé pour la réflexion légère et les tâches moyennes — synthèse documentaire, rédaction structurée, assistance technique et appels d'outils —, il fonctionne en local sur poste de travail standard ou dans le Cloud mAI (*Plus, Pro, Max*).

### 2. mAI-3-Omni-OSS — Vitesse, efficacité et quotidien (2B)

![mAI-3-Omni-OSS](/site/mai-3-oss/mAI-3-OSS-Omni.png)

**mAI-3-Omni-OSS** mise tout sur la réactivité avec **2 milliards de paramètres**. Conçu pour la vitesse et l'efficacité au quotidien, il s'exécute sans effort sur ordinateur portable comme sur serveur, tout en conservant **256K de contexte**, la **vision** et le support des **outils**. Dans le Cloud mAI, il est inclus **gratuitement** dès le forfait **Free**.

### 3. mAI-3-Coder-OSS — Codage multi-langages (4B)

![mAI-3-Coder-OSS](/site/mai-3-oss/mAI-3-OSS-Coder.png)

**mAI-3-Coder-OSS** (**4 milliards de paramètres**) est spécialisé pour le développement logiciel : génération, revue de code, refactorisation, tests et débogage dans de multiples langages (TypeScript, Python, Rust, Go, SQL, etc.). Compatible avec les outils de mAI Code et mAI Agent sur un contexte de **256K**, il est disponible en local et dans le Cloud mAI (*Plus, Pro, Max*).

---

## Comparatif technique mAI-3-OSS vs génération ouverte précédente (mAI-1.5)

| Caractéristique | mAI-3-OSS | mAI-3-Coder-OSS | mAI-3-Omni-OSS | mAI-1.5-Opal | mAI-1.5-Apex | mAI-1.5-Light |
|:---|:---:|:---:|:---:|:---:|:---:|:---:|
| **Paramètres** | 4B | 4B | 2B | 27B | 9B | 4B |
| **Contexte** | 256K | 256K | 256K | 256K | 256K | 256K |
| **Vision (images)** | Oui | Oui | Oui | Oui | Oui | Oui |
| **Appels d'outils (Tools)** | Oui | Oui | Oui | Oui | Oui | Oui |
| **Raisonnement** | Léger / Moyen | Code | Rapide | Avancé | Avancé | Léger |
| **Exécution Cloud mAI** | Plus / Pro / Max | Plus / Pro / Max | **Gratuit (Free+)** | Plus / Pro / Max | Plus / Pro / Max | **Gratuit (Free+)** |

---

## Utilisation en local (Ollama & Hugging Face) et dans le Cloud

Exécutez les modèles localement dès maintenant :

```bash
# mAI-3-OSS (réflexion légère & tâches moyennes)
ollama run mDevsLabs/mAI-3-OSS
hf download mDevsLabs/mAI-3-OSS

# mAI-3-Coder-OSS (code multi-langages)
ollama run mDevsLabs/mAI-3-Coder-OSS
hf download mDevsLabs/mAI-3-Coder-OSS

# mAI-3-Omni-OSS (vitesse, efficacité & quotidien)
ollama run mDevsLabs/mAI-3-Omni-OSS
hf download mDevsLabs/mAI-3-Omni-OSS
```

Ou sélectionnez directement **`mAI-3-OSS`**, **`mAI-3-Coder-OSS`** ou **`mAI-3-Omni-OSS`** depuis le sélecteur de modèles de **mAI Web**, **mAI Code** et **mAI Vibe** pour profiter de l'exécution Cloud immédiate sans installation.
