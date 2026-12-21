# May (mAI 1.0.0) — Guide technique et opérationnel

Ce guide résume l'architecture, les garde-fous et l'exploitation de May sur la branche `canary` / sortie `1.0.0`.

## Couche domaine (`lib/may/`)

- `contracts.ts` : types partagés client/serveur, constantes produit, cartes structurées, clés d'idempotence déterministes, libellés français d'emojis.
- `feature-flag.ts` & `access.ts` : garde serveur unique (authentification + forfait `plus`/`pro`/`max` strict sans exception Desktop Free + feature flag compte/forfait + cycle de vie gelé).
- `thread.ts` : fil singleton atomique (`Chat.mode = 'may'` + index unique partiel SQL `Chat_userId_may_key`), pagination curseur, recherche plein texte, saut de date, versions (90 j / 20 max).
- `identity.ts` & `runtime.ts` : profil May 100 % cloud sur le runtime Agent existant, routage invisible (`MAY_INTERNAL_MODEL_ID`), outils cloud avec contrôle fail-closed.
- `compaction.ts` : résumé incrémental persistant (`MayContextSummary`) recalculé si édition/suppression.
- `memory.ts` & `interests.ts` : mémoire partagée (`Plan` lecture seule strict), intérêts déclarés/déduits traçables, filtrage strict des catégories sensibles et suppression définitive (`status = 'suppressed'`).
- `reactions.ts` : validation Unicode stricte d'un emoji unique, plafond 8 par acteur/message, outil `react_to_message` anti-rafale et interdit sur les cartes critiques.
- `briefing.ts` : réclamation atomique du jour (`ON CONFLICT (userId, localDate)`), minuit local strict, rattrapage unique multi-jours, budgets tokens par plan.
- `plugin-review.ts` : instantané cloud, diff permissions, silence si rien d'utile, alerte immédiate + push urgent pour sécurité/permissions élargies.
- `tasks.ts` : tâches de fond parallèles invisibles (plafond 3), annulation conversationnelle sans UUID.
- `quota.ts` : jauge hebdomadaire, arrêt complet à épuisement, gel 30 jours sur downgrade (`finalizeTierChange`), reprise sur réabonnement, export complet JSON, réinitialisation forte.
- `notifications.ts` : classificateur d'urgence strict, Web Push + APNs/FCM sans contenu de fil.
- `realtime.ts` : SSE `/api/may/events` adossé à Redis Pub/Sub + repli polling SWR.
- `activity.ts` : suivi d'activité en direct et journalisation structurée pour le panneau May.
- `extra-tools.ts` : intégration des outils additionnels de productivité (calculatrice, conversions, date/heure, RSS, recherche espace de travail, suggestions de suivi, statistiques de texte).
- `share.ts` & `export-markdown.ts` : partages publics de messages (`/may/s/[token]`, migration `0139_may_message_shares.sql`), retours qualité (`/api/may/messages/[id]/feedback`, migration `0140_may_message_feedback.sql`) et export Markdown.
- `computer/*` : ordinateur cloud de May sur VM Instabox unique de 20 Go avec contrôle live navigateur/écran/terminal (voir `docs/1-web/MAY_COMPUTER.md`).

## Routes et modules complémentaires (1.0.0)

- **Tâches planifiées May** : `/api/may/schedules`, `/api/may/schedules/[id]`, `/api/may/schedules/[id]/run` et tick `/api/cron/may`.
- **Nom d'affichage personnalisé** : colonne dédiée via la migration `0141_may_display_name.sql`.
- **mAI Voice et appels vocaux** : `lib/voice/` (`preferences.ts`, `text-chunker.ts`, `tts-client.ts`, `tts.worker.ts`, `use-voice-call.ts`), composants `components/voice/` et onglet `components/settings/voice-tab.tsx` (avec détection VAD Silero sous `public/voice/vad/`).

## Activation et exploitation 1.0.0

- **Ouverture par défaut Plus/Pro/Max** : en `1.0.0`, May est activée par défaut pour tous les forfaits payants (`plus`, `pro`, `max`) tant que `MAY_ENABLED` ne vaut pas `false` et qu'aucun flag DB (`scope: "global"` ou `"tier"`) ne la désactive.
- **Restriction ou coupure ciblée** : définir `MAY_PUBLIC_TIERS="pro,max"` (ou `MAY_ENABLED="false"`) ou utiliser `pnpm exec tsx scripts/admin.ts` → section `may-flags` (`PUT /api/admin/may-flags`).
- **Dogfooding / dérogations par compte** : `MAY_ALLOWED_EMAILS` / `MAY_ALLOWED_USER_IDS` ou surcharge DB `scope: "user"`.
- Aucun contenu de fil May n'est jamais accessible dans l'interface ou les routes admin.
