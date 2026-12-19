---
title: Installation et applications officielles
description: Installer et configurer mAI Web, mAI Desktop, mAI Code, mAI CLI, mAI Vibe, mAI Pulse ainsi que les modèles locaux Ollama.
category: Applications
order: 1
---

# Installation et applications officielles

L'écosystème **mDevsLabs** regroupe plusieurs applications synchronisées autour de votre compte mAI : Web, Desktop, mAI Code, CLI, Vibe et Pulse. Retrouvez l'ensemble des liens binaires à jour sur la page [Téléchargements](/downloads).

## 1. mAI Web

Accessible directement sans installation depuis tout navigateur moderne sur ordinateur, tablette ou mobile. Vous y retrouvez vos discussions, projets, agents autonomes, la recherche **mAI Search** et la gestion de vos connecteurs OAuth / MCP.

## 2. mAI Desktop (Windows, macOS, Linux, mobile)

L'application native de bureau apporte le multi-fenêtres, la persistance de session, l'intégration système, un terminal CLI embarqué et le lancement intégré de **mAI Code** avec transmission sécurisée de session.

| Plateforme | Format / Distribution |
|---|---|
| **Windows** | Installeur `.exe` |
| **macOS** | Image disque `.dmg` |
| **Linux** | `.AppImage` / `.deb` |
| **Android & iOS** | Paquets dédiés sur GitHub Releases |

Au premier lancement, connectez votre compte mAI ou vérifiez l'URL du serveur configurée dans les préférences de bureau.

## 3. mAI CLI & mAI Code (`apps/code`)

### Installation rapide via cURL (recommandée)

CLI seule :

```bash
curl -fsSL https://mai-officiel.vercel.app/install.sh | bash
```

Bureau + CLI :

```bash
curl -fsSL https://mai-officiel.vercel.app/install.sh | bash -s -- --desktop
```

### Installation via npm (CLI `mai`)

```bash
npm install -g @mdevs/cli
```

Une fois installée, connectez votre session mAI pour synchroniser automatiquement vos plugins, serveurs MCP, skills et quotas entre le Cloud, mAI Web et votre poste de travail :

```bash
mai --version
mai plugin list --mai
mai mcp list --mai
```

## 4. mAI Vibe (Réseau social)

**mAI Vibe** est disponible directement depuis mAI Web (`/vibe`), en application Web progressive (PWA) installable sur votre écran d'accueil, ainsi qu'en paquets Android et iOS.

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
