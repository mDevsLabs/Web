# Scripts et outils internes (`scripts/`)

Ce dossier regroupe les scripts appelés par `package.json`/CI ainsi que des
outils d'exploitation manuels. **Ne pas exécuter un outil d'exploitation en
production sans sauvegarde et vérification préalable de `DATABASE_URL`.**

## Outils d'exploitation manuels (non morts)

| Script | Rôle | Usage / risque |
| --- | --- | --- |
| `admin.ts` et `admin-*.ts` | Console TUI d'administration (`pnpm admin`, requiert Bun) | Gestion des comptes, codes, modèles, maintenance, versions |
| `admin-html.html` | Interface HTML locale compagnon d'`admin-browser.ts` | Interne uniquement (`ADMIN_HTML_PORT`) |
| `newsletter_editor.html` | Éditeur HTML local de brouillons newsletter | Ouvre en local ; l'envoi passe par `newsletter-send.ts` |
| `migrate-chat-owner-canonical.ts` | Audit/réécriture des propriétaires hérités vers `users.id` | Sans `--apply` : lecture seule ; `--apply` : écrit en base |
| `purge-legacy-plaintext-secrets.ts` | Purge des anciens secrets en clair | Destructif : sauvegarde préalable obligatoire |
| `purge-mcp-legacy-secrets.ts` | Purge des secrets MCP chiffrés avec l'ancienne clé dérivée | Destructif : vérifier après `reencrypt-mcp-secrets.ts` |
| `reencrypt-mcp-secrets.ts` | Rotation / rechiffrement des secrets MCP (`MCP_ENCRYPTION_KEY`) | Écrit en base ; re-valider les connexions OAuth |
| `repair-identity-indexes.mjs` | Réparation des index d'unicité `users` (`lower(email/username)`) | DDL ciblé ; lancer seulement en maintenance |
| `audit-github-installation-duplicates.ts` | Audit de doublons d'installations GitHub App | Lecture seule |
| `update-opencode.mjs` / `update-opencode/` | Outil de maintenance/comparaison upstream pour `apps/code` | Contrôle uniquement (`--dry-run` en CI) |
| `extract-music-covers.ts`, `sync-music-catalog-db.ts`, `sync-quizzly-curriculum-db.ts` | Synchronisation médias / base Quizzly & Music | Exécution ciblée après mise à jour des assets |
