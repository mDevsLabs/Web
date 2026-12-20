---
title: Installation et applications officielles
description: Installer et configurer mAI Web, mAI Desktop, mAI Vibe, BlackWorld, Quizzly, mAI Pulse ainsi que les modèles locaux Ollama.
category: Applications
order: 1
---

# Installation et applications officielles

L'écosystème **mDevsLabs** regroupe plusieurs applications synchronisées autour de votre compte mAI : **mAI Web**, **mAI Desktop**, **Vibe**, **BlackWorld**, **Quizzly** et **mAI Pulse**. Retrouvez l'ensemble des liens binaires à jour sur la page [Téléchargements](/downloads).

## 1. mAI Web

Accessible directement sans installation depuis tout navigateur moderne sur ordinateur, tablette ou mobile. Vous y retrouvez les quatre modes (**Chat**, **Agent**, **Plan** et **May**), le mode vocal, vos projets, **mAI Search**, **Tools** (`/tools`) et la gestion de vos connecteurs OAuth / MCP.

## 2. mAI Desktop (Windows, macOS, Linux, mobile)

L'application native de bureau apporte le multi-fenêtres, la persistance de session et l'intégration système autour de votre compte mAI.

| Plateforme | Format / Distribution |
|---|---|
| **Windows** | Installeur `.exe` |
| **macOS** | Image disque `.dmg` |
| **Linux** | `.AppImage` / `.deb` |
| **Android & iOS** | Paquets dédiés et PWA installable |

Au premier lancement, connectez votre compte mAI ou vérifiez l'URL du serveur configurée dans les préférences de bureau.

## 3. mAI Vibe (Réseau social)

**mAI Vibe** est disponible directement depuis mAI Web (`/vibe`), en application Web progressive (PWA) installable sur votre écran d'accueil, ainsi qu'en paquets Android et iOS.

## 4. BlackWorld & Quizzly

Les deux espaces intégrés sont accessibles sans installation supplémentaire depuis le sélecteur d'applications :
- **BlackWorld** (`/blackline`) : monde ouvert 3D.
- **Quizzly** (`/quizzly`) : révisions et entraînement guidé.

## 5. mAI Pulse

Extensions destinées aux navigateurs et à votre éditeur (VS Code) pour interagir avec vos modèles mAI au cœur de votre flux de travail sur Windows, macOS et Linux.

## 6. Modèles locaux via Ollama & Hugging Face

Pour exécuter les modèles ouverts (`mAI-3-OSS`, `mAI-1.5`, `mAI-1.2`, `mAI-1`) localement sans envoyer de données dans le cloud :

1. Installez **Ollama** sur votre machine.
2. Lancez directement un modèle depuis votre terminal :

```bash
ollama run mDevsLabs/mAI-3-OSS
ollama run mDevsLabs/mAI-3-Coder-OSS
ollama run mDevsLabs/mAI-3-Omni-OSS
```

Ou téléchargez les poids depuis Hugging Face :

```bash
hf download mDevsLabs/mAI-3-OSS
```
