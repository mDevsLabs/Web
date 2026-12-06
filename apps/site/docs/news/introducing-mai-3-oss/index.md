# Présentation de la série mAI-3-OSS en preview

![mAI-3-OSS — Preview](https://upload.fs.fr/727vskiPlg.png)

Aujourd'hui, **mDevsLabs** ouvre en **preview** la série **mAI-3-OSS** : trois modèles puissants et **open-weight**, pensés pour l'exécution locale et publiés directement sur **Ollama**.

Cette mise à disposition anticipée poursuit un objectif simple : permettre à chacun de tester, d'évaluer et d'intégrer la génération mAI-3 sur son propre matériel, sans dépendance à une infrastructure cloud, tout en conservant la possibilité de la faire tourner hors ligne.

**Trois modèles sont proposés : mAI-3-OSS, mAI-3-Omni-OSS et mAI-3-Coder-OSS.**

---

## Trois modèles. Trois usages complémentaires.

La série mAI-3-OSS a été conçue pour couvrir trois profils d'usage distincts, du plus réactif au plus spécialisé, sans sacrifier la cohérence de la famille.

### 1. mAI-3-OSS — L'efficacité au quotidien

![mAI-3-OSS](https://upload.fs.fr/727vskiPlg.png)

**mAI-3-OSS** est le modèle polyvalent de la série. Avec ses **4 milliards de paramètres**, il privilégie l'**efficacité** : une inférence rapide, une empreinte mémoire maîtrisée et une qualité de réponse constante sur la grande majorité des tâches courantes — rédaction, synthèse, explication, assistance à la programmation légère et raisonnement structuré.

C'est le point d'entrée idéal pour découvrir la génération mAI-3 sur un poste de travail standard.

### 2. mAI-3-Omni-OSS — La vitesse, tout simplement

![mAI-3-Omni-OSS](https://upload.fs.fr/727vskiPlg.png)

**mAI-3-Omni-OSS** est le modèle le plus léger de la série, avec **2 milliards de paramètres**. Il est optimisé pour la **vitesse** : latence minimale, réponses quasi instantanées et fluidité sur les configurations matérielles les plus modestes, y compris sans GPU dédié.

Il reste **multimodal** et prend en charge le texte comme les images, ce qui en fait un compagnon réactif pour les échanges interactifs et l'automatisation légère.

### 3. mAI-3-Coder-OSS — Le codage, sans compromis

![mAI-3-Coder-OSS](https://upload.fs.fr/727vskiPlg.png)

**mAI-3-Coder-OSS** est la déclinaison spécialisée de la série, également dotée de **4 milliards de paramètres**. Elle est taillée pour le **développement logiciel** : génération de code, revue de modifications, débogage, explication de modules et refactorisation ciblée.

Pensé pour s'intégrer aux flux de travail des développeurs, il conserve lui aussi une capacité **multimodale** et un **contexte étendu**.

---

## Un socle technique commun

Les trois modèles partagent les mêmes fondamentaux, gage de cohérence au sein de la série :

| Caractéristique | mAI-3-OSS | mAI-3-Omni-OSS | mAI-3-Coder-OSS |
|:---|:---:|:---:|:---:|
| **Paramètres** | 4B | 2B | 4B |
| **Contexte** | 252K | 252K | 252K |
| **Vision (images)** | Oui | Oui | Oui |
| **Point fort** | Efficacité | Vitesse | Codage |
| **Poids** | Ouverts (OSS) | Ouverts (OSS) | Ouverts (OSS) |

- **Contexte étendu de 252 000 tokens** pour l'ensemble de la série, adapté à l'ingestion de documents volumineux et de dépôts de code complets.
- **Vision native** sur les trois modèles : le texte et les images sont compris dans un même cadre.
- **Poids ouverts** : chaque modèle est librement téléchargeable pour un déploiement local.

---

## Disponible dès maintenant sur Ollama

La série **mAI-3-OSS** est publiée sur Ollama. Les trois modèles s'installent et se lancent en quelques instants :

```bash
# Modèle polyvalent (efficacité)
ollama run mDevsLabs/mAI-3-OSS

# Modèle léger (vitesse)
ollama run mDevsLabs/mAI-3-Omni-OSS

# Modèle spécialisé (codage)
ollama run mDevsLabs/mAI-3-Coder-OSS
```

Retrouvez chaque modèle sur sa fiche Ollama :

- **mAI-3-OSS** : [ollama.com/mDevsLabs/mAI-3-OSS](https://ollama.com/mDevsLabs/mAI-3-OSS)
- **mAI-3-Omni-OSS** : [ollama.com/mDevsLabs/mAI-3-Omni-OSS](https://ollama.com/mDevsLabs/mAI-3-Omni-OSS)
- **mAI-3-Coder-OSS** : [ollama.com/mDevsLabs/mAI-3-Coder-OSS](https://ollama.com/mDevsLabs/mAI-3-Coder-OSS)

---

## Un statut de preview

Cette publication est une **preview** : la série mAI-3-OSS est livrée en accès anticipé afin de recueillir vos retours. Les modèles, leurs paramètres et leurs performances peuvent évoluer au cours de cette phase.

Vos retours d'usage, vos mesures de performance sur votre matériel et vos cas d'usage concrets sont précieux pour orienter les prochaines itérations.

---

**mDevsLabs / mAI**
Découvrez dès maintenant la série **mAI-3-OSS** sur [Ollama](https://ollama.com/mDevsLabs) et faites tourner la génération mAI-3 sur votre propre matériel.