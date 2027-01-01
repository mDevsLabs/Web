---
title: "Tools, MCP, Plugins, Skills et intégrations"
description: "Découvrir le centre d'applications Tools (/tools) : applications natives, Connected Apps OAuth, Community Apps, Bots, Skills et serveurs MCP."
category: "Applications"
order: 5
---

# Tools, MCP, Plugins, Skills et intégrations

**Tools** (`/tools`) centralise toutes les capacités que vous pouvez connecter à vos conversations et au mode **Agent** dans mAI 1.0.0. L'ancien accès `/settings/applications` redirige automatiquement vers cet espace.

## Ce que réunit Tools

- **Applications natives** : intégrations maintenues par mDevsLabs (recherche web, outils de productivité, utilitaires).
- **Connected Apps (OAuth)** : connectez vos comptes externes (Google, GitHub) avec des jetons protégés.
- **Community Apps** : découvrez, testez dans un bac à sable isolé, installez et soumettez des applications communautaires avant revue et publication.
- **Serveurs MCP** : ajoutez et configurez vos serveurs Model Context Protocol distants pour étendre les outils de l'Agent.
- **Skills** : instructions réutilisables invocables par mention `@` dans le Chat et dans Agent.
- **Bots** (`/agents`) : assistants personnalisables (instructions, modèle, température, icône et couleur) soumis aux quotas de votre forfait.

## Permissions et sécurité

- Chaque connexion expose clairement les permissions demandées et peut être **désactivée ou révoquée** à tout moment.
- Les actions sensibles ou destructives déclenchent systématiquement une **demande d'approbation explicite** dans la conversation.
- Les jetons OAuth, secrets MCP et clés d'applications sont chiffrés via AES-256-GCM avec dérivation de contexte dédiée.

## Voir aussi

- [Modes Chat, Agent et Plan](/docs?doc=mode-agent-et-plan)
- [Forfaits, quotas et limites](/docs?doc=forfaits-et-quotas)
