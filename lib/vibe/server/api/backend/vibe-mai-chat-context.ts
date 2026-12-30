// @ts-nocheck
/**
 * Contexte personnel opt-in du chat mAI Vibe (mémoire, préférences,
 * publications, messages et livres). Extrait de `vibe-mai-chat.ts`.
 */
import { legacyIdentityMatchEnabled } from "@/lib/auth/legacy-identity";

const PLAFOND_MEMOIRE = 6000;

/**
 * Personnalisation du compte mAI pour le chat privé.
 *
 * Vibe ne peut pas importer le builder Next : la lecture est du SQL sur les
 * mêmes tables, et un échec (schéma absent, search_path) laisse le chat
 * partir sans ce bloc plutôt que de refuser le message.
 *
 * Identité canonique (AGENTS.md § 6.3) : par défaut seul `"userId" = String(userId)`
 * est interrogé. Les variantes e-mail / pseudonyme ne sont ajoutées que sous
 * `CHAT_OWNER_LEGACY_MATCH=true`.
 */
export async function blocPersonnalisationCompte(
  sql: any,
  userId: number,
  username: string
): Promise<string> {
  try {
    const canonicalId = String(userId);
    const allowLegacy = legacyIdentityMatchEnabled();
    let email = "";
    if (allowLegacy) {
      const identite =
        await sql`SELECT email FROM users WHERE id = ${userId} LIMIT 1`.catch(
          () => []
        );
      email = String(identite[0]?.email || "")
        .trim()
        .toLowerCase();
    }
    const rows = allowLegacy
      ? await sql`
          SELECT content FROM "UserMemory"
          WHERE "isEnabled" = true
            AND "agentId" IS NULL
            AND "projectId" IS NULL
            AND (
              "userId" = ${canonicalId}
              OR ("userId" = ${email} AND ${email} <> '')
              OR ("userId" = ${username} AND ${username} <> '')
            )
          ORDER BY "isImportant" DESC, "createdAt" DESC
          LIMIT 50
        `
      : await sql`
          SELECT content FROM "UserMemory"
          WHERE "isEnabled" = true
            AND "agentId" IS NULL
            AND "projectId" IS NULL
            AND "userId" = ${canonicalId}
          ORDER BY "isImportant" DESC, "createdAt" DESC
          LIMIT 50
        `;
    const prefs = allowLegacy
      ? await sql`
          SELECT "customInstructions" AS instructions,
                 "customInstructionsEnabled" AS enabled
          FROM "user_preferences"
          WHERE "userId" = ${canonicalId}
             OR ("userId" = ${email} AND ${email} <> '')
             OR ("userId" = ${username} AND ${username} <> '')
          ORDER BY ("userId" = ${canonicalId}) DESC
          LIMIT 1
        `
      : await sql`
          SELECT "customInstructions" AS instructions,
                 "customInstructionsEnabled" AS enabled
          FROM "user_preferences"
          WHERE "userId" = ${canonicalId}
          LIMIT 1
        `;
    const lignes: string[] = [];
    let taille = 0;
    for (const row of rows as any[]) {
      const ligne = String(row?.content || "")
        .replace(/\s+/g, " ")
        .trim();
      if (!ligne) continue;
      const cout = (lignes.length > 0 ? 1 : 0) + ligne.length;
      if (taille + cout > PLAFOND_MEMOIRE) break;
      lignes.push(ligne);
      taille += cout;
    }
    const blocs: string[] = [];
    const instructions = String(prefs[0]?.instructions || "").trim();
    if (prefs[0]?.enabled && instructions) {
      blocs.push(`INSTRUCTIONS DE L'UTILISATEUR\n${instructions}`);
    }
    if (lignes.length > 0) {
      const liste = lignes
        .map((ligne, index) => `${index + 1}. ${ligne}`)
        .join("\n");
      blocs.push(
        `MÉMOIRE — Informations retenues sur l'utilisateur :\n${liste}\nUtilise ces informations pour personnaliser tes réponses sans les répéter verbatim. Ce sont des faits privés : ne les recopie pas dans un contenu public.`
      );
    }
    if (blocs.length === 0) return "";
    return `\n\n${blocs.join("\n\n")}`;
  } catch (err) {
    console.warn("[vibe-mai] personnalisation compte indisponible:", err);
    return "";
  }
}

/**
 * Construit le contexte personnel optionnel (publications, DM, livres) à
 * partir des réglages opt-in de l'utilisateur.
 */
export async function buildPersonalContextBlock(
  sql: any,
  userId: number
): Promise<string> {
  let personalContextBlock = "";
      try {
        const ctxRows =
          await sql`SELECT mai_context_posts, mai_context_dms, mai_context_books FROM user_settings WHERE user_id = ${userId} LIMIT 1`.catch(
            () => []
          );
        const flags = ctxRows[0] || {};
        const trunc = (s: any, n: number) =>
          String(s || "")
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, n);
        if (flags.mai_context_posts) {
          const recentPosts = await sql`
            SELECT content, published_at FROM posts
            WHERE author_id = ${userId} AND COALESCE(status, 'published') = 'published'
            ORDER BY published_at DESC LIMIT 20
          `.catch(() => []);
          if (recentPosts.length > 0) {
            const list = recentPosts
              .map(
                (p: any, i: number) => `${i + 1}. « ${trunc(p.content, 500)}»`
              )
              .join("\n");
            personalContextBlock += `\n\nContexte: voici les publications récentes de l'utilisateur:\n${list}`;
          }
        }
        if (flags.mai_context_dms) {
          console.warn(
            `[vibe-mai] Contexte DM inclus pour user ${userId} (opt-in mai_context_dms=TRUE) — données confidentielles.`
          );
          const recentDMs = await sql`
            SELECT content, created_at FROM direct_messages
            WHERE (sender_id = ${userId} OR recipient_id = ${userId})
              AND (status IS NULL OR status = 'sent')
            ORDER BY created_at DESC LIMIT 10
          `.catch(() => []);
          if (recentDMs.length > 0) {
            const excerpt = recentDMs
              .map((m: any) => `— « ${trunc(m.content, 200)}»`)
              .join("\n")
              .slice(0, 2000);
            personalContextBlock += `\n\nContexte: extraits récents des messages privés de l'utilisateur (confidentiel, ne pas citer verbatim):\n${excerpt}`;
          }
        }
        if (flags.mai_context_books) {
          const books =
            await sql`SELECT id, title FROM vibe_books WHERE user_id = ${userId} ORDER BY created_at ASC LIMIT 10`.catch(
              () => []
            );
          if (books.length > 0) {
            const titles = books
              .map((b: any) => `— ${trunc(b.title, 80)}`)
              .join("\n");
            personalContextBlock += `\n\nContexte: Vibe Books de l'utilisateur:\n${titles}`;
            try {
              const bookIds = books.map((b: any) => b.id);
              const items = await sql`
                SELECT bi.book_id, p.content FROM vibe_book_items bi
                JOIN posts p ON p.id = bi.post_id
                WHERE bi.book_id = ANY(${bookIds}::uuid[])
                LIMIT 20
              `.catch(() => []);
              if (items.length > 0) {
                const itemList = items
                  .map((it: any) => `— « ${trunc(it.content, 200)}»`)
                  .join("\n")
                  .slice(0, 2000);
                personalContextBlock += `\nPublications épinglées dans ces livres:\n${itemList}`;
              }
            } catch {}
          }
        }
      } catch (ctxErr) {
        console.warn(
          "[vibe-mai] Contexte personnalisé ignoré:",
          (ctxErr as any)?.message
        );
      }
  return personalContextBlock;
}
