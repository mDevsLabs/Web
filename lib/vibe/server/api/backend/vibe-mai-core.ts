// @ts-nocheck
// ---------------------------------------------------------------------------
// BACKEND VIBE HÔTE — exécuté côté serveur Next.js (`local-app.ts`).
// ---------------------------------------------------------------------------
/**
 * ============================================================================
 * VIBE SOCIAL PLATFORM — mAI: SOCLE PARTAGÉ (vibe-mai-core.ts)
 * Modèles OpenRouter, formatage des réponses d'outils, contexte de post
 * joint (vision), clé API, persistance des conversations/messages mAI,
 * détection des commandes / et @, et auto-approbation.
 * Scindé de vibe-mai.ts (limite de taille Val Town).
 * ============================================================================
 */

import { getDb } from "./config";
import { getStorageNodes } from "./storage";
import { stripHtmlTags, visibilityFilter } from "./vibe-posts-core";

/** Regex UUID partagée (conversations mAI, publications jointes). */
export const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Modèles "mAI" marketing → modèles OpenRouter réels.
 * Les ids contenant déjà "/" (ex: anthropic/claude-3.7-sonnet) passent tels quels.
 */
const MODEL_MAP: Record<string, string> = {
  "mai-1.5-apex": "poolside/laguna-xs-2.1:free",
  "mai-1.5-light": "poolside/laguna-xs-2.1:free",
  "mai-2": "deepseek/deepseek-v4.1-flash",
  "mai-2-mini": "minimax/minimax-m3",
  "mai-2.5-apex": "openai/gpt-6.1-terra",
  "mai-2.5-omni": "openai/gpt-6-luna",
  "mai-2.5-opal": "openai/gpt-6.1-sol",
  "mai-3-apex": "google/gemini-4-neon",
  "mai-3-omni": "google/gemini-4-hydrogen",
  "mai-3-opal": "google/gemini-4-carbon",
  "poolside/laguna-xs-2.1:free": "poolside/laguna-xs-2.1:free",
};

export function _resolveOpenRouterModel(model: string): string {
  const normalized = String(model || "")
    .toLowerCase()
    .trim()
    .replace(/^mdevslabs\//, "");
  if (MODEL_MAP[normalized]) return MODEL_MAP[normalized];
  if (MODEL_MAP[model]) return MODEL_MAP[model];
  return model.includes("/") ? model : "poolside/laguna-xs-2.1:free";
}

/** Période optionnelle en fin de commande ("/audience 90d", "/hashtags 7j", "... 12m"). */
export function parsePeriodArg(raw: string): "7d" | "30d" | "90d" | "12m" {
  const m = String(raw)
    .toLowerCase()
    .match(/(?:^|\s)(7d|30d|90d|12m|7j|30j|90j|1an|an)\s*$/);
  if (!m) return "30d";
  const v = m[1];
  if (v === "7d" || v === "7j") return "7d";
  if (v === "90d" || v === "90j") return "90d";
  if (v === "12m" || v === "1an" || v === "an") return "12m";
  return "30d";
}

/** Formatte la réponse conversationnelle après exécution d'un outil. */
export { formatToolReply } from "./mai-core/format-tool-reply";
export { detectTool } from "./mai-core/detect-tool";
export const VISION_CAPABLE_MODELS = new Set([
  "openai/gpt-4o",
  "google/gemini-2.5-flash",
  "google/gemini-2.5-pro",
  "anthropic/claude-3.7-sonnet",
  "mai-1.5-apex",
  "mai-2",
  "mai-2-mini",
  "mai-2.5-opal",
  "mai-2.5-apex",
  "mai-2.5-omni",
  "mai-3-opal",
  "mai-3-apex",
  "mai-3-omni",
  "mAI-3-OSS",
  "mAI-3-Omni-OSS",
  "mAI-3-Coder-OSS",
  "mai-3-oss",
  "mai-3-omni-oss",
  "mai-3-coder-oss",
]);
const MAX_CONTEXT_IMAGES = 3;
const MAX_CONTEXT_IMAGE_BYTES = 3.5 * 1024 * 1024;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const CHUNK = 0x80_00;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode.apply(
      null,
      Array.from(bytes.subarray(i, i + CHUNK)) as any
    );
  }
  return btoa(binary);
}

/**
 * Origines de stockage approuvées (Z1/S3 configurés). Une URL de média jointe
 * à une publication ne peut venir QUE de ces origines : lire un post ne doit
 * pas transformer le serveur en proxy vers une URL arbitraire (SSRF).
 */
function approvedStorageOrigins(): Set<string> {
  const origins = new Set<string>();
  try {
    for (const node of getStorageNodes()) {
      for (const candidate of [node.endpoint, node.publicUrl]) {
        try {
          origins.add(new URL(candidate).origin);
        } catch {
          // Entrée de configuration invalide : ignorée.
        }
      }
    }
  } catch {
    // Configuration de stockage illisible : aucune origine approuvée.
  }
  return origins;
}

function readResponseCapped(
  response: Response,
  maxBytes: number
): Promise<Uint8Array | null> {
  return (async () => {
    const reader = response.body?.getReader();
    if (!reader) return null;
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          return null;
        }
        chunks.push(value);
      }
    } catch {
      return null;
    }
    const out = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      out.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return out;
  })();
}

/** Transport sûr : origine approuvée, redirection refusée, taille et délai bornés. */
async function fetchApprovedImage(
  rawUrl: string,
  maxBytes: number
): Promise<{ bytes: Uint8Array; contentType: string } | null> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return null;
  }
  if (!approvedStorageOrigins().has(url.origin)) {
    return null;
  }
  try {
    const response = await fetch(url.toString(), {
      // Aucune redirection : une origine approuvée ne doit pas pouvoir mener
      // vers un réseau interne via un `Location:`.
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return null;
    const contentType = response.headers.get("content-type") || "";
    if (
      !contentType.startsWith("image/") ||
      contentType.toLowerCase().includes("svg")
    ) {
      return null;
    }
    const declared = Number(response.headers.get("content-length") || 0);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return null;
    }
    const bytes = await readResponseCapped(response, maxBytes);
    if (!bytes || bytes.byteLength === 0) return null;
    return { bytes, contentType };
  } catch {
    return null;
  }
}

export async function buildPostContext(
  sql: any,
  postId: string,
  viewerId: number | null
): Promise<{ text: string; imageParts: any[] } | null> {
  try {
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        postId
      )
    ) {
      return null;
    }

    // Le post joint ne s'affiche que si le SPECTATEUR peut réellement le lire :
    // audience, statut de publication et blocages dans les deux sens.
    const rows = await sql`
      SELECT p.id, p.content, p.likes_count, p.reposts_count, p.replies_count, p.views_count,
             p.published_at, p.created_via, p.ai_generated,
             u.username, pr.display_name
      FROM posts p
      JOIN users u ON u.id = p.author_id
      LEFT JOIN profiles pr ON pr.user_id = u.id
      WHERE p.id = ${postId}::uuid
        AND (COALESCE(p.status, 'published') <> 'scheduled' OR p.author_id = ${viewerId})
        ${visibilityFilter(viewerId)}
      LIMIT 1
    `;
    if (rows.length === 0) return null;
    const post = rows[0];

    let commentsText = "";
    try {
      const comments = await sql`
        SELECT c.content, u.username
        FROM comments c
        JOIN users u ON u.id = c.author_id
        WHERE c.post_id = ${postId}::uuid AND c.is_hidden = FALSE
        ORDER BY c.depth ASC, c.likes_count DESC, c.created_at ASC
        LIMIT 10
      `;
      if (comments.length > 0) {
        const lines = comments
          .map(
            (cm: any) =>
              ` • @${cm.username}: ${String(cm.content || "").slice(0, 200)}`
          )
          .join("\n");
        commentsText = `\n\nPremiers commentaires:\n${lines}`;
      }
    } catch {}

    let media: any[] = [];
    try {
      media =
        await sql`SELECT url, media_type FROM media_assets WHERE post_id = ${postId}::uuid`;
    } catch {}

    const text =
      ` Post mentionné de @${post.username} (${post.display_name || post.username})` +
      `${post.ai_generated ? " [marqué « créé avec l'IA» par son auteur]" : ""}\n` +
      `Publié le ${new Date(post.published_at).toLocaleString("fr-FR")}\n\n` +
      `« ${post.content}»\n\n` +
      `Statistiques: ${post.likes_count} J'aime · ${post.replies_count} réponses · ${post.reposts_count} republications · ${
        post.views_count || 0
      } vues` +
      commentsText;

    const imageParts: any[] = [];
    for (const m of media) {
      if (imageParts.length >= MAX_CONTEXT_IMAGES) break;
      const url = String(m.url || "");
      const isImage =
        String(m.media_type || "").startsWith("image") ||
        /\.(png|jpe?g|webp|gif)(\?|$)/i.test(url);
      if (!url || !isImage) continue;
      // Seules les URLs du stockage approuvé sont récupérées, sans redirection,
      // avec plafond de taille et délai. Une `media_url` libre est ignorée.
      const image = await fetchApprovedImage(url, MAX_CONTEXT_IMAGE_BYTES);
      if (!image) continue;
      imageParts.push({
        image_url: {
          url: `data:${image.contentType};base64,${bytesToBase64(image.bytes)}`,
        },
        type: "image_url",
      });
    }

    return { imageParts, text };
  } catch (err) {
    console.warn("[mAI Chat] buildPostContext:", (err as any)?.message);
    return null;
  }
}

/** Clé OpenRouter: variable d'environnement, sinon clé personnelle de l'utilisateur. */
export async function getOpenRouterKey(
  sql: any,
  userId: number
): Promise<string> {
  const keyRows = await sql`
    SELECT api_key FROM mprojects_api_keys WHERE user_id::text = ${userId}::text LIMIT 1
  `.catch(() => []);
  return (
    process.env["OPENROUTER_API_KEY"] ||
    (typeof process !== "undefined" && process.env?.OPENROUTER_API_KEY) ||
    (keyRows.length > 0 ? keyRows[0].api_key : "")
  );
}

// ── Persistance des conversations mAI (tables migration 002, créées
// idempotemment au démarrage: le migrateur n'exécute pas les SQL) ──
let maiTablesReady = false;
export async function ensureMAIConversations() {
  if (maiTablesReady) return;
  try {
    const sql = getDb();
    await sql`
      CREATE TABLE IF NOT EXISTS mai_conversations (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title VARCHAR(255) DEFAULT 'Nouvelle discussion mAI',
        model_id VARCHAR(100) DEFAULT 'mai-1.5-apex',
        system_prompt TEXT,
        is_pinned BOOLEAN DEFAULT FALSE,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `;
    await sql`
      CREATE TABLE IF NOT EXISTS mai_messages (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        conversation_id UUID NOT NULL REFERENCES mai_conversations(id) ON DELETE CASCADE,
        sender_role VARCHAR(20) NOT NULL,
        content TEXT,
        tool_calls JSONB,
        tool_call_id VARCHAR(100),
        tokens_input INTEGER DEFAULT 0,
        tokens_output INTEGER DEFAULT 0,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `;
    // Multi-conversations + chips d'outils: colonnes défensives et index
    await sql`ALTER TABLE mai_messages ADD COLUMN IF NOT EXISTS tool_calls JSONB`.catch(
      () => {}
    );
    await sql`ALTER TABLE mai_messages ADD COLUMN IF NOT EXISTS tool_call_id VARCHAR(100)`.catch(
      () => {}
    );
    // Réflexion affichable: colonne additive, jamais bloquante si la base est
    // antérieure à cette version.
    await sql`ALTER TABLE mai_messages ADD COLUMN IF NOT EXISTS reasoning TEXT`.catch(
      () => {}
    );
    await sql`CREATE INDEX IF NOT EXISTS idx_mai_messages_conv ON mai_messages(conversation_id, created_at DESC)`.catch(
      () => {}
    );
    await sql`CREATE INDEX IF NOT EXISTS idx_mai_conversations_user ON mai_conversations(user_id, updated_at DESC)`.catch(
      () => {}
    );
    maiTablesReady = true;
  } catch (err) {
    console.warn(
      "[vibe-mai] ensureMAIConversations skipped:",
      (err as any)?.message
    );
  }
}

/** Conversation active de l'utilisateur: la plus récente, créée au besoin. */
export async function getOrCreateConversation(sql: any, userId: number) {
  const existing = await sql`
    SELECT id FROM mai_conversations WHERE user_id = ${userId} ORDER BY updated_at DESC LIMIT 1
  `.catch(() => []);
  if (existing.length > 0) return existing[0].id as string;
  const created = await sql`
    INSERT INTO mai_conversations (user_id, title) VALUES (${userId}, 'Discussion mAI') RETURNING id
  `.catch(() => []);
  return created[0]?.id as string | undefined;
}

/** Conversation demandée par le client: validée propriétaire, ou signalée invalide. */
export async function resolveOwnedConversation(
  sql: any,
  userId: number,
  raw: unknown
): Promise<{ id: string | null; invalid: boolean }> {
  const rawId = typeof raw === "string" ? raw.trim() : "";
  if (!rawId) return { id: null, invalid: false };
  if (!UUID_RE.test(rawId)) return { id: null, invalid: true };
  const rows = await sql`
    SELECT id FROM mai_conversations WHERE id = ${rawId}::uuid AND user_id = ${userId} LIMIT 1
  `.catch(() => []);
  return rows.length > 0
    ? { id: String(rows[0].id), invalid: false }
    : { id: null, invalid: true };
}

/** Titre automatique depuis le premier message utilisateur (titre par défaut seulement). */
export async function maybeAutoTitleConversation(
  sql: any,
  conversationId: string,
  firstMessage: string
) {
  try {
    const rows =
      await sql`SELECT title FROM mai_conversations WHERE id = ${conversationId}::uuid LIMIT 1`;
    const current = String(rows[0]?.title || "").trim();
    if (
      current &&
      current !== "Discussion mAI" &&
      current !== "Nouvelle discussion mAI"
    ) {
      return;
    }
    const plain = stripHtmlTags(String(firstMessage))
      .replace(/\s+/g, " ")
      .trim();
    if (!plain) return;
    const title = plain.length > 60 ? `${plain.slice(0, 57)}…` : plain;
    await sql`UPDATE mai_conversations SET title = ${title} WHERE id = ${conversationId}::uuid`;
  } catch {}
}

/** Insère un message mAI et met à jour l'horodatage de la conversation. */
export async function saveMAIMessage(
  sql: any,
  conversationId: string,
  role: "user" | "assistant",
  content: string,
  extra?: {
    toolCalls?: any[] | null;
    toolCallId?: string | null;
    reasoning?: string | null;
  }
) {
  try {
    const toolCallsJson =
      extra?.toolCalls && extra.toolCalls.length > 0
        ? JSON.stringify(extra.toolCalls)
        : null;
    const reasoning = extra?.reasoning?.trim() || null;
    const rows = await sql`
      INSERT INTO mai_messages (conversation_id, sender_role, content, tool_calls, tool_call_id, reasoning)
      VALUES (${conversationId}::uuid, ${role}, ${content}, ${toolCallsJson}::jsonb, ${
        extra?.toolCallId || null
      }, ${reasoning})
      RETURNING id, created_at
    `;
    await sql`UPDATE mai_conversations SET updated_at = NOW() WHERE id = ${conversationId}::uuid`;
    return rows[0] || null;
  } catch (err) {
    console.warn("[vibe-mai] saveMAIMessage:", (err as any)?.message);
    return null;
  }
}

/** Enregistre d'un appel d'outil (persisté dans mai_messages.tool_calls). */
export function makeToolCallRecord(opts: {
  name: string;
  args?: any;
  status:
    | "executed"
    | "error"
    | "pending_approval"
    | "rejected"
    | "disabled"
    | "blocked";
  result?: any;
  error?: string | null;
  model?: string | null;
}) {
  return {
    args: opts.args || {},
    at: new Date().toISOString(),
    error: opts.error ?? null,
    id:
      globalThis.crypto?.randomUUID?.() ||
      `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    model: opts.model ?? null,
    name: opts.name,
    result: opts.result ?? null,
    status: opts.status,
  };
}

/**
 * Finalise le dernier message assistant portant un record `pending_approval`
 * pour cet outil (exécution ou refus): met à jour contenu + tool_calls sans
 * insérer de doublon. Retourne l'id du message mis à jour, ou null.
 */
export async function finalizePendingToolMessage(
  sql: any,
  conversationId: string,
  toolName: string,
  patch: {
    status: string;
    result?: any;
    error?: string | null;
    reply: string;
    model?: string | null;
  }
): Promise<{ id: string | null }> {
  try {
    const rows = await sql`
      SELECT id, tool_calls FROM mai_messages
      WHERE conversation_id = ${conversationId}::uuid AND sender_role = 'assistant' AND tool_calls IS NOT NULL
      ORDER BY created_at DESC LIMIT 12
    `;
    for (const row of rows as any[]) {
      const calls = Array.isArray(row.tool_calls) ? row.tool_calls : [];
      const idx = calls.findIndex(
        (cc: any) =>
          cc && cc.name === toolName && cc.status === "pending_approval"
      );
      if (idx >= 0) {
        calls[idx] = {
          ...calls[idx],
          at: new Date().toISOString(),
          error: patch.error ?? null,
          model: patch.model ?? calls[idx].model ?? null,
          result: patch.result ?? null,
          status: patch.status,
        };
        await sql`
          UPDATE mai_messages SET content = ${patch.reply}, tool_calls = ${JSON.stringify(
            calls
          )}::jsonb
          WHERE id = ${row.id}::uuid
        `;
        return { id: String(row.id) };
      }
    }
  } catch (err) {
    console.warn(
      "[vibe-mai] finalizePendingToolMessage:",
      (err as any)?.message
    );
  }
  return { id: null };
}

// Détection d'outils par commandes / ou mentions @
export async function getUserAutoApprove(
  sql: any,
  userId: number
): Promise<boolean> {
  try {
    const rows =
      await sql`SELECT mai_auto_approve_tools FROM user_settings WHERE user_id = ${userId} LIMIT 1`;
    return Boolean(rows[0]?.mai_auto_approve_tools);
  } catch {
    return false;
  }
}

