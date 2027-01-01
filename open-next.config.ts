import { defineCloudflareConfig } from "@opennextjs/cloudflare";

/**
 * Configuration OpenNext pour Cloudflare Workers.
 *
 * Preview rapide sans bindings R2/D1 obligatoires au démarrage : conserve un
 * build Next.js 16 unique partagé avec Vercel et permet d'ajouter un cache
 * incrémental R2/KV ultérieurement sans modifier le code applicatif.
 */
export default defineCloudflareConfig({});
