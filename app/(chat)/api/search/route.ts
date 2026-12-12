import { and, desc, ilike, or, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/api/error-response";
import { readIdentityCandidates } from "@/lib/auth/identity-scope";
import { getMaiUser } from "@/lib/auth/session";
import * as queries from "@/lib/db/queries";
import { chat, message, project } from "@/lib/db/schema";
import { buildPrivateFileDownloadUrl } from "@/lib/storage/private-urls";

/**
 * Liste liée des variantes d'identité : `IN ($1, $2)`.
 *
 * `userId` est un texte libre et l'identité d'un compte a plusieurs formes
 * (identifiant, email, pseudo). Cette route les filtre toutes.
 *
 * Le piège est `= ANY(${userIds})` : Drizzle sérialise un tableau interpolé en
 * CONSTRUCTEUR DE LIGNE `($1, $2)`, pas en `text[]`. Postgres reçoit donc
 * `ANY(($1, $2))`, tente de lire le texte `1` comme un tableau, et répond
 * `22P02 malformed array literal`. Comme le `catch` global renvoyait alors
 * quatre listes vides, la recherche était silencieusement morte : aucun message,
 * aucun résultat. On énumère donc les valeurs, un paramètre lié par variante —
 * exactement ce que fait `inArray` sur une colonne Drizzle.
 */
function identityList(userIds: string[]) {
  return sql.join(
    userIds.map((userId) => sql`${userId}`),
    sql`, `
  );
}

/**
 * @deprecated Alias historique conservé uniquement pour compatibilité arrière
 * (4 listes : discussions, messages, projets, fichiers). Utiliser `/api/recherche`
 * (`searchIndex`, index unifié couvrant l'ensemble des sources du compte).
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const q = searchParams.get("q")?.trim() ?? "";
  if (!q || q.length < 2) {
    return NextResponse.json({
      chats: [],
      files: [],
      messages: [],
      projects: [],
    });
  }
  const limit = Math.min(
    Math.max(Number(searchParams.get("limit") || "10"), 1),
    30
  );

  const maiUser = await getMaiUser();
  if (!maiUser?.id) {
    return errorResponse("auth_required", { message: "Non authentifié." });
  }
  // Seule l'identité canonique est retenue par défaut. L'e-mail et le
  // pseudonyme ne sont des variantes de LECTURE que sous
  // CHAT_OWNER_LEGACY_MATCH=true, le temps de la migration canonique.
  const userIds = readIdentityCandidates({
    email: maiUser.email,
    userId: maiUser.id,
    username: maiUser.username,
  });
  // Une session sans aucune variante d'identité ne peut rien voir : on répond
  // vide plutôt que d'énoncer une liste vide à Postgres (`IN ()` est invalide).
  if (userIds.length === 0) {
    return NextResponse.json({
      chats: [],
      files: [],
      messages: [],
      projects: [],
    });
  }

  // Tokenize keywords for flexible multi-term search
  const tokens = q.split(/\s+/).filter((t) => t.length > 0);
  const escapedTokens = tokens.map((t) => `%${t.replace(/[%_]/g, "\\$&")}%`);
  const escapedFull = `%${q.replace(/[%_]/g, "\\$&")}%`;

  try {
    const hasDbUrl = Boolean(
      process.env.DATABASE_URL?.trim() || process.env.POSTGRES_URL?.trim()
    );
    const db =
      hasDbUrl && typeof queries.getHttpDb === "function"
        ? queries.getHttpDb()
        : queries.getDb();

    // Le périmètre d'identité est une liste de valeurs, pas un tableau SQL :
    // voir `identityList`. Une liste vide produirait `IN ()`, qui est une
    // erreur de syntaxe — on ne la laisse donc jamais atteindre Postgres.
    const variants = identityList(userIds);

    // Chat search: Title matches all tokens OR tags contain any token OR prompt matches
    const chatConditions = escapedTokens.map((tok) =>
      or(
        ilike(chat.title, tok),
        sql`EXISTS (SELECT 1 FROM unnest(${chat.tags}) tag WHERE tag ILIKE ${tok})`
      )
    );

    // Chats by title, tags & pinned first
    const chatsPromise = db
      .select()
      .from(chat)
      .where(
        and(
          sql`${chat.userId} IN (${variants})`,
          sql`NOT EXISTS (SELECT 1 FROM "ChatSecurity" cs WHERE cs."chatId" = ${chat.id})`,
          chatConditions.length > 0
            ? and(...chatConditions)
            : ilike(chat.title, escapedFull)
        )
      )
      .orderBy(
        desc(chat.pinned),
        desc(chat.lastMessageAt),
        desc(chat.createdAt)
      )
      .limit(limit);

    // Projects by name/description
    const projectConditions = escapedTokens.map((tok) =>
      or(ilike(project.name, tok), ilike(project.description, tok))
    );

    const projectsPromise = db
      .select()
      .from(project)
      .where(
        and(
          // Projets possédés OU projets partagés dont l'utilisateur est membre
          // (ProjectMember) : la recherche n'expose jamais un projet étranger.
          or(
            sql`${project.userId} IN (${variants})`,
            sql`EXISTS (SELECT 1 FROM "ProjectMember" pm WHERE pm."projectId" = ${project.id} AND pm."userId" IN (${variants}))`
          ),
          projectConditions.length > 0
            ? and(...projectConditions)
            : ilike(project.name, escapedFull)
        )
      )
      .orderBy(desc(project.updatedAt))
      .limit(limit);

    // Messages by content (parts::text) + join chat for ownership
    const messageConditions = escapedTokens.map(
      (tok) => sql`${message.parts}::text ILIKE ${tok}`
    );

    const messagesPromise = db
      .select({
        chatId: message.chatId,
        chatTitle: chat.title,
        createdAt: message.createdAt,
        id: message.id,
        parts: message.parts,
        role: message.role,
      })
      .from(message)
      .innerJoin(chat, sql`${message.chatId}::text = ${chat.id}::text`)
      .where(
        and(
          sql`${chat.userId} IN (${variants})`,
          sql`NOT EXISTS (SELECT 1 FROM "ChatSecurity" cs WHERE cs."chatId" = ${chat.id})`,
          messageConditions.length > 0
            ? and(...messageConditions)
            : sql`${message.parts}::text ILIKE ${escapedFull}`
        )
      )
      .orderBy(desc(message.createdAt))
      .limit(limit);

    const [chats, projects, rawMessages] = await Promise.all([
      chatsPromise,
      projectsPromise,
      messagesPromise,
    ]);

    // Format message snippets
    const formattedMessages = rawMessages.map((msg: any) => {
      let snippet = "";
      try {
        const parts = Array.isArray(msg.parts) ? msg.parts : [];
        const textParts = parts
          .filter(
            (p: any) => p && (p.type === "text" || typeof p.text === "string")
          )
          .map((p: any) => p.text || "")
          .join(" ");

        if (textParts) {
          const lowerText = textParts.toLowerCase();
          const matchIdx = lowerText.indexOf(
            tokens[0]?.toLowerCase() || q.toLowerCase()
          );
          if (matchIdx === -1) {
            snippet =
              textParts.slice(0, 100) + (textParts.length > 100 ? "…" : "");
          } else {
            const start = Math.max(0, matchIdx - 40);
            const end = Math.min(textParts.length, matchIdx + 80);
            snippet = `${start > 0 ? "…" : ""}${textParts.slice(start, end)}${end < textParts.length ? "…" : ""}`;
          }
        }
      } catch {
        snippet = "";
      }

      return {
        ...msg,
        snippet,
      };
    });

    // Files from Neon cloud storage - direct query and filter
    let files: any[] = [];
    try {
      const { getUserCloudFiles } = await import("@/lib/db/queries/storage");
      const allFiles = await getUserCloudFiles(maiUser.id || "", 200);
      files = allFiles
        .filter((f: any) => {
          const name = (f.original_name || "").toLowerCase();
          const mime = (f.mime_type || "").toLowerCase();
          return tokens.every(
            (tok) =>
              name.includes(tok.toLowerCase()) ||
              mime.includes(tok.toLowerCase())
          );
        })
        .slice(0, limit)
        // Les objets sont privés : le lien de résultat passe par le proxy
        // authentifié, jamais par l'URL de stockage brute.
        .map((f: any) => ({
          ...f,
          url: buildPrivateFileDownloadUrl(String(f.id)),
        }));
    } catch {
      files = [];
    }

    return NextResponse.json({
      chats,
      files,
      messages: formattedMessages,
      projects,
    });
  } catch (e) {
    console.error("search error", e);
    return NextResponse.json({
      chats: [],
      files: [],
      messages: [],
      projects: [],
    });
  }
}
