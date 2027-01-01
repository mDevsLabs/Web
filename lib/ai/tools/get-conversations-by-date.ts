import { tool } from "ai";
import { and, desc, eq, gte, lt } from "drizzle-orm";
import { z } from "zod";
import { dbReady } from "@/lib/db/queries/connection";
import { chat } from "@/lib/db/schema";

/**
 * Outil natif de lecture du nombre exact de conversations créées sur un jour
 * donné (ou une plage courte de dates), isolé strictement sur le `userId`
 * canonique du compte connecté.
 */

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function resolveUtcRangeForDate(
  dateStr: string,
  timeZone: string
): { end: Date; start: Date } | null {
  if (!ISO_DATE_RE.test(dateStr)) {
    return null;
  }
  const [y, m, d] = dateStr.split("-").map(Number);
  if (!(y && m && d) || m < 1 || m > 12 || d < 1 || d > 31) {
    return null;
  }
  // Convertit minuit local du fuseau demandé vers UTC sans dépendance externe.
  try {
    const refUtc = Date.UTC(y, m - 1, d, 12, 0, 0);
    const dtf = new Intl.DateTimeFormat("en-US", {
      day: "2-digit",
      hour: "2-digit",
      hourCycle: "h23",
      minute: "2-digit",
      month: "2-digit",
      second: "2-digit",
      timeZone,
      year: "numeric",
    });
    const parts = Object.fromEntries(
      dtf.formatToParts(new Date(refUtc)).map((p) => [p.type, p.value])
    );
    const localAsUtc = Date.UTC(
      Number(parts.year),
      Number(parts.month) - 1,
      Number(parts.day),
      Number(parts.hour),
      Number(parts.minute),
      Number(parts.second)
    );
    const offsetMs = localAsUtc - refUtc;
    const start = new Date(Date.UTC(y, m - 1, d, 0, 0, 0) - offsetMs);
    const end = new Date(Date.UTC(y, m - 1, d + 1, 0, 0, 0) - offsetMs);
    return { end, start };
  } catch {
    const start = new Date(Date.UTC(y, m - 1, d, 0, 0, 0));
    const end = new Date(Date.UTC(y, m - 1, d + 1, 0, 0, 0));
    return { end, start };
  }
}

export function formatLocalToday(timeZone = "Europe/Paris"): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      day: "2-digit",
      month: "2-digit",
      timeZone,
      year: "numeric",
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export function getConversationsByDateTool({
  userId,
}: {
  userId: string | null;
}) {
  return tool({
    description:
      "Donne le nombre exact de conversations créées par l'utilisateur sur un jour précis (format AAAA-MM-JJ) ou sur une plage courte (startDate à endDate), avec le détail par mode (Chat, Agent, Plan, May) et les titres les plus récents. Utile pour répondre à « Combien de conversations ai-je créées aujourd'hui / hier / le 12 mars ? ».",
    execute: async ({
      date,
      endDate,
      includeTitles = true,
      startDate,
      timeZone,
    }) => {
      if (!userId) {
        return {
          error:
            "Impossible de consulter l'historique des conversations en mode fantôme.",
        };
      }
      const tz = timeZone?.trim() || "Europe/Paris";
      const startStr = (startDate ?? date ?? formatLocalToday(tz)).trim();
      const endStr = (endDate ?? startStr).trim();

      const startRange = resolveUtcRangeForDate(startStr, tz);
      const endRange = resolveUtcRangeForDate(endStr, tz);
      if (!(startRange && endRange) || endRange.end < startRange.start) {
        return {
          error:
            "Date invalide : utilisez le format AAAA-MM-JJ (ex. 2026-12-21).",
        };
      }

      try {
        const db = await dbReady();
        const rows = await db
          .select({
            createdAt: chat.createdAt,
            id: chat.id,
            mode: chat.mode,
            title: chat.title,
          })
          .from(chat)
          .where(
            and(
              eq(chat.userId, userId),
              gte(chat.createdAt, startRange.start),
              lt(chat.createdAt, endRange.end)
            )
          )
          .orderBy(desc(chat.createdAt))
          .limit(200);

        const byMode: Record<string, number> = {
          agent: 0,
          chat: 0,
          may: 0,
          plan: 0,
        };
        for (const row of rows) {
          byMode[row.mode] = (byMode[row.mode] ?? 0) + 1;
        }

        return {
          byMode,
          endDate: endStr,
          startDate: startStr,
          timeZone: tz,
          total: rows.length,
          truncated: rows.length === 200,
          ...(includeTitles
            ? {
                recentTitles: rows.slice(0, 15).map((r) => ({
                  createdAt: r.createdAt.toISOString(),
                  mode: r.mode,
                  title: r.title,
                })),
              }
            : {}),
        };
      } catch {
        return {
          error:
            "Impossible de compter les conversations pour cette date pour le moment.",
        };
      }
    },
    inputSchema: z.object({
      date: z
        .string()
        .optional()
        .describe("Jour exact au format AAAA-MM-JJ (défaut : aujourd'hui)."),
      endDate: z
        .string()
        .optional()
        .describe(
          "Date de fin inclusive au format AAAA-MM-JJ (pour une plage)."
        ),
      includeTitles: z
        .boolean()
        .optional()
        .describe("Inclure les 15 titres les plus récents (défaut : true)."),
      startDate: z
        .string()
        .optional()
        .describe("Date de début inclusive au format AAAA-MM-JJ."),
      timeZone: z
        .string()
        .max(64)
        .optional()
        .describe("Fuseau horaire IANA (défaut : Europe/Paris)."),
    }),
  });
}
