# Développer BLACKWORLD & BLACKLINE

Depuis la racine du monorepo (Node.js 24, pnpm via Corepack) : `pnpm install --frozen-lockfile`, puis `pnpm --dir apps/blackline dev`.

- Point de montage / cycle de vie : `src/mount.ts`, `src/entry.ts`, `src/root.ts`.
- Moteur, boucle et rendu : `src/game.ts`, `src/game/`, `src/ai.ts`, `src/render/`, `src/world.ts`.
- Monde ouvert BlackWorld : `src/blackworld/`.
- Interface, overlays, téléphone React OWL-OS : `src/ui/`, `src/styles/`.
- Progression locale, quêtes, boutique : `src/storage.ts`, `src/save-vault.ts`, `src/quests/`, `lib/game/`.
- Endpoints retirés (410) : `api/*.js`, `lib/server/retired-service.js`. Le backend historique (`lib/db/`, comptes/sessions/validation, `db:migrate`, Neon) a été supprimé.

Avant une pull request : `pnpm --dir apps/blackline typecheck`, `pnpm --dir apps/blackline test` et `pnpm --dir apps/blackline build` (qui exécute `scripts/check-bundle.mjs`). Les tests du moteur s'exécutent sans GPU ; vérifier aussi WebGL, le clavier, le mode logiciel et le mobile sur appareil.

Les fichiers `.env.local`, `.vercel/`, `.openai/`, les identifiants et les archives de publication ne doivent pas être copiés dans un nouveau dépôt. L’archive d’export les exclut.
