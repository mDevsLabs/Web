# Bonnes pratiques de sobriété et de performance

Ce document récapitule les règles applicatives destinées à limiter la charge
d'exécution, les requêtes redondantes et l'empreinte mémoire de mAI Web.

## 1. Principes directeurs

- **Polling client maîtrisé** : tout rafraîchissement périodique côté client
  doit utiliser `usePageVisible()` et `useIdle(600_000)` afin de se mettre en
  pause lorsque l'onglet est masqué ou inactif, et s'interrompre dès qu'un flux
  temps réel est connecté.
- **Un seul point d'entrée planifié** : l'ensemble des tâches périodiques
  rejoint `CRON_TICKS` (`lib/cron/ticks.ts`) via `/api/cron/hourly`. Ne jamais
  créer un second planificateur périodique ni de boucle `setInterval` serveur
  de maintien en activité.
- **Cache des contenus statiques et catalogues** : les actualités, notes de
  version, fiches modèles et catalogues publics sont mis en cache côté module
  ou via `"use cache"` avec invalidation explicite (`POST /api/admin/cache/revalidate`),
  sans relire le disque à chaque requête.
- **Requêtes ciblées et groupées** : paralléliser les lectures indépendantes
  (`Promise.all`), éviter les requêtes en boucle (N+1), ne sélectionner que les
  colonnes nécessaires et borner l'historique chargé dans le contexte IA.
- **Zéro DDL à l'exécution** : `DB_RUNTIME_DDL_REPAIR` reste désactivé en
  production ; toute évolution de schéma passe par une migration versionnée.
- **Télémétrie opt-in** : la télémétrie détaillée reste désactivée par défaut
  (`OTEL_ENABLED=1` uniquement en diagnostic ciblé).
- **Économie du Fluid CPU Vercel & plafond Hobby (≤ 12 fonctions)** : sur
  Vercel Fluid Compute (`"fluid": true` dans `vercel.json`), ne jamais
  multiplier les `export const maxDuration` divergents (le défaut Fluid est
  déjà 300 s ; les délais courts se gèrent via `AbortSignal.timeout`), réserver
  `supportsCancellation: true` aux seules routes streaming/longues propageant
  `request.signal` (avec `after()` pour sécuriser persistance et facturation),
  exclure les dossiers précompilés (`public/music/**`, `lib/quizzly/curriculum/**`,
  `lib/content/**`) des traces serverless, servir `/site/**` en CSP SRI statique
  sans nonce par requête sur Vercel pour maximiser les `HIT`/`PRERENDER` CDN,
  partager les caches chauds via `@vercel/functions` (`lib/cache/runtime-cache.ts`,
  espace de noms `mai-web`) et borner la taille des corps JSON avant parsing.
- **Flux temps réel bornés** : appliquer un repli progressif sur les scrutations
  de secours et fermer proprement les flux inactifs.

## 2. Points clés déjà appliqués dans le code

| Domaine | Comportement retenu | Emplacement |
|---|---|---|
| Télémétrie | Désactivée par défaut (`OTEL_ENABLED=1` en opt-in) | `instrumentation.ts` |
| Contenus du Site | Lecture et analyse mises en cache par processus | `lib/site/changelog.ts`, `lib/site/news.ts` |
| Catalogue de modèles | Cache global partagé | `lib/ai/models.server.ts` |
| Maintenance | Cache court + exemption des routes techniques | `lib/maintenance/maintenance-service.ts`, `proxy.ts` |
| Notifications & Vibe | Rafraîchissements espacés avec pause sur inactivité | `hooks/use-notifications.ts`, `components/vibe/*` |
| Contexte IA | Borné aux 200 derniers messages (historique UI complet) | `lib/chat/context.ts`, `lib/db/queries/chats.ts` |
| Ordonnancement | Point d'entrée horaire unifié + réveils événementiels | `lib/cron/ticks.ts`, `lib/cron/schedule.ts` |
