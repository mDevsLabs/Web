// @ts-nocheck
// ---------------------------------------------------------------------------
// BACKEND VIBE HÔTE — exécuté côté serveur Next.js (`local-app.ts`).
// ---------------------------------------------------------------------------
import { isAllowedVibeMediaUrlServer } from "@/lib/vibe/server/media-url";
import { fetchOpenRouter } from "./openrouter-fetch";
/**
 * ============================================================================
 * VIBE SOCIAL PLATFORM — mAI AGENT FLEET (vibe-mai-fleet.ts)
 * Tool declarations and execution engine for database-backed AI agents
 * ============================================================================
 */

import {
  getDb,
  getTierDailyImageLimit,
  getTierMaiTokenLimit,
  getWeekData,
} from "./config";
import { assertDmRecipientAllowed } from "./vibe-dms-core";
import { executeCreativeTool } from "./vibe-mai-creative";
import {
  canInteractWithPost,
  canViewPost,
  visibilityFilter,
} from "./vibe-posts-core";
import { executeWebSearch } from "./web";

/**
 * Outils "sensibles": ils modifient le compte ou le contenu public de
 * l'utilisateur. Ils exigent une approbation explicite sauf si le réglage
 * `mai_auto_approve_tools` a été activé dans les paramètres.
 *
 * Cette liste est le **seul** gardien de l'approbation: le drapeau
 * `sensitive` du catalogue ne sert qu'à l'interface (badge). Un outil marqué
 * sensible dans `MAI_TOOLS_CATALOG` mais absent d'ici s'exécuterait sans
 * demande d'accord.
 *
 * Les outils d'écriture (`adapt_post`, `generate_variants`, `generate_caption`)
 * n'y figurent pas: ils produisent du texte que l'utilisateur relit et
 * publie lui-même. La publication reste un acte distinct et sensible
 * (`create_post`).
 */
export const SENSITIVE_TOOLS = [
  "create_post",
  "delete_post",
  "update_profile",
  "follow_user",
  "send_message",
  "update_settings",
  "repost_post",
  "comment_post",
];

/** Clamp de période partagé par les outils d'analyse (défaut 30 jours). */
import { executeSocialTool, UNHANDLED_TOOL } from "./mai-fleet/social-tools";
import { executeAnalyticsTool } from "./mai-fleet/analytics-tools";

export class MAIAgentFleet {
  static assessContentSafety(content: string): {
    isSafe: boolean;
    toxicityScore: number;
    flagReason?: string;
  } {
    const prohibitedKeywords = [
      "haine",
      "violence explicite",
      "terrorisme",
      "terrorist",
      "cp_illegal",
      "doxx",
    ];
    const lower = content.toLowerCase();

    for (const kw of prohibitedKeywords) {
      if (lower.includes(kw)) {
        return {
          flagReason: `Terme prohibé détecté (${kw})`,
          isSafe: false,
          toxicityScore: 0.95,
        };
      }
    }

    return { isSafe: true, toxicityScore: 0.02 };
  }

  static async modulateText(opts: {
    text: string;
    tone?: string;
    format?: string;
  }): Promise<string> {
    const { text, tone = "executive" } = opts;
    const tonePrefixes: Record<string, string> = {
      executive: " ",
      minimal: "✦ ",
      poetic: " ",
      viral: " ",
    };

    const prefix = tonePrefixes[tone] || "";
    return `${prefix}${text.trim()}`;
  }

  static synthesizeThread(
    comments: Array<{ author: string; content: string }>
  ): string {
    if (!comments || comments.length === 0) {
      return "Aucun commentaire pour le moment.";
    }
    const count = comments.length;
    const authors = [...new Set(comments.map((c) => c.author))]
      .slice(0, 3)
      .join(", ");
    return `Synthèse (${count} réponses): Échanges autour des points partagés par @${authors}.`;
  }

  /**
   * Récupère une clé OpenRouter (variable d'environnement ou table mprojects_api_keys).
   */
  static async getOpenRouterKey(userId: number): Promise<string> {
    if (process.env["OPENROUTER_API_KEY"]) {
      return process.env["OPENROUTER_API_KEY"];
    }
    if (typeof process !== "undefined" && process.env?.OPENROUTER_API_KEY) {
      return process.env.OPENROUTER_API_KEY;
    }
    try {
      const sql = getDb();
      const keyRows =
        await sql`SELECT api_key FROM mprojects_api_keys WHERE user_id::text = ${String(
          userId
        )}::text LIMIT 1`;
      return keyRows[0]?.api_key || "";
    } catch {
      return "";
    }
  }

  /**
   * Modèle mAI par défaut de l'utilisateur (réglage user_settings.mai_default_model,
   * choisi dans les paramètres ou directement dans mAI). Cache mémoire 60 s.
   */
  static userModelCache = new Map<
    string,
    { model: string; expiresAt: number }
  >();

  static async getUserDefaultModel(userId: number | string): Promise<string> {
    const key = String(userId);
    const cached = MAIAgentFleet.userModelCache.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached.model;
    let model = "poolside/laguna-xs-2.1:free";
    try {
      const sql = getDb();
      const rows =
        await sql`SELECT mai_default_model FROM user_settings WHERE user_id = ${Number(
          key
        )} LIMIT 1`;
      const saved = String(rows[0]?.mai_default_model || "").trim();
      if (saved) model = saved;
    } catch {}
    MAIAgentFleet.userModelCache.set(key, {
      expiresAt: Date.now() + 60_000,
      model,
    });
    return model;
  }

  /**
   * Appel générique OpenRouter pour les outils textuels (traduction, reformulation...).
   * Sans `model`, utilise le modèle par défaut de l'utilisateur.
   */
  static async callOpenRouter(
    userId: number,
    system: string,
    user: string,
    model?: string
  ): Promise<string | null> {
    const apiKey = await MAIAgentFleet.getOpenRouterKey(userId);
    if (!apiKey) return null;
    const resolvedModel =
      model || (await MAIAgentFleet.getUserDefaultModel(userId));
    try {
      const aiRes = await fetchOpenRouter(
        "https://openrouter.ai/api/v1/chat/completions",
        {
          body: JSON.stringify({
            messages: [
              { content: system, role: "system" },
              { content: user, role: "user" },
            ],
            model: resolvedModel,
          }),
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
            "HTTP-Referer": "https://mai-officiel.vercel.app",
            "X-Title": "mAI Social Assistant",
          },
          method: "POST",
        }
      );
      if (!aiRes.ok) return null;
      const aiData = await aiRes.json();
      return aiData.choices?.[0]?.message?.content || null;
    } catch {
      return null;
    }
  }

  static async executeTool(
    toolName: string,
    args: Record<string, any>,
    userId: string | number
  ): Promise<{ success: boolean; result: any; error?: string }> {
    const sql = getDb();
    const startTime = Date.now();
    const uid = Number(userId);

    try {
      let resultData: any = await executeSocialTool({
        args,
        assessContentSafety: MAIAgentFleet.assessContentSafety,
        callOpenRouter: MAIAgentFleet.callOpenRouter,
        invalidateUserModelCache: (uidKey) =>
          MAIAgentFleet.userModelCache.delete(uidKey),
        modulateText: MAIAgentFleet.modulateText,
        sql,
        toolName,
        uid,
      });
      if (resultData === UNHANDLED_TOOL) {
        resultData = await executeAnalyticsTool({ args, sql, toolName, uid });
      }
      if (resultData === UNHANDLED_TOOL) {
        const creative = await executeCreativeTool(
          toolName,
          args,
          uid,
          sql,
          (system, user, model) => MAIAgentFleet.callOpenRouter(uid, system, user, model)
        );
        if (creative === null) {
          throw new Error(`Outil inconnu: ${toolName}`);
        }
        resultData = creative;
      }
      const duration = Date.now() - startTime;
      await sql`
        INSERT INTO mai_tool_executions (user_id, tool_name, parameters, result, status, execution_time_ms)
        VALUES (${uid}, ${toolName}, ${JSON.stringify(args)}::jsonb, ${JSON.stringify(
          resultData
        )}::jsonb, 'success', ${duration})
      `;

      return { result: resultData, success: true };
    } catch (err: any) {
      console.error(`[MAIAgentFleet] Error executing tool ${toolName}:`, err);
      const duration = Date.now() - startTime;
      await sql`
        INSERT INTO mai_tool_executions (user_id, tool_name, parameters, result, status, execution_time_ms)
        VALUES (${uid}, ${toolName}, ${JSON.stringify(args)}::jsonb, ${JSON.stringify(
          { error: err.message }
        )}::jsonb, 'failed', ${duration})
      `.catch(() => {});
      return { error: err.message, result: null, success: false };
    }
  }
}

