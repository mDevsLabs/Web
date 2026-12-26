import { tool } from "ai";
import { z } from "zod";
import { computeLineDiff } from "@/lib/editor/line-diff";
import { checkRegexPatternSafety } from "@/lib/security/regex-guard";

function parseCronField(
  expr: string,
  min: number,
  max: number
): Set<number> | null {
  const result = new Set<number>();
  for (const part of expr.split(",")) {
    const trimmed = part.trim();
    if (!trimmed) return null;
    const [rangePart, stepStr] = trimmed.split("/");
    const step = stepStr ? Number.parseInt(stepStr, 10) : 1;
    if (!Number.isInteger(step) || step <= 0) return null;

    let start = min;
    let end = max;
    if (rangePart !== "*") {
      if (rangePart.includes("-")) {
        const [a, b] = rangePart.split("-").map((n) => Number.parseInt(n, 10));
        if (!Number.isInteger(a) || !Number.isInteger(b) || a > b) return null;
        start = a;
        end = b;
      } else {
        const val = Number.parseInt(rangePart, 10);
        if (!Number.isInteger(val)) return null;
        start = val;
        end = stepStr ? max : val;
      }
    }
    if (start < min || end > max) return null;
    for (let v = start; v <= end; v += step) {
      result.add(v);
    }
  }
  return result.size > 0 ? result : null;
}

export function explainAndPreviewCron(
  expression: string,
  count = 5,
  fromDate = new Date()
):
  | {
      expression: string;
      nextRunsUtc: string[];
      summaryFr: string;
    }
  | { error: string } {
  const fields = expression.trim().split(/\s+/);
  if (fields.length !== 5) {
    return {
      error:
        "Une expression CRON standard comporte exactement 5 champs : minute heure jour-du-mois mois jour-de-la-semaine.",
    };
  }
  const minutes = parseCronField(fields[0], 0, 59);
  const hours = parseCronField(fields[1], 0, 23);
  const doms = parseCronField(fields[2], 1, 31);
  const months = parseCronField(fields[3], 1, 12);
  const dows = parseCronField(fields[4], 0, 7);
  if (!minutes || !hours || !doms || !months || !dows) {
    return { error: "Syntaxe CRON invalide ou hors bornes." };
  }
  if (dows.has(7)) {
    dows.add(0);
  }

  const nextRunsUtc: string[] = [];
  const cursor = new Date(fromDate.getTime());
  cursor.setUTCSeconds(0, 0);
  cursor.setUTCMinutes(cursor.getUTCMinutes() + 1);

  const maxIterations = 60 * 24 * 366;
  for (let i = 0; i < maxIterations && nextRunsUtc.length < count; i += 1) {
    if (
      months.has(cursor.getUTCMonth() + 1) &&
      doms.has(cursor.getUTCDate()) &&
      dows.has(cursor.getUTCDay()) &&
      hours.has(cursor.getUTCHours()) &&
      minutes.has(cursor.getUTCMinutes())
    ) {
      nextRunsUtc.push(cursor.toISOString());
    }
    cursor.setUTCMinutes(cursor.getUTCMinutes() + 1);
  }

  const summaryFr = `Minute(s) : ${fields[0]} · Heure(s) : ${fields[1]} · Jour du mois : ${fields[2]} · Mois : ${fields[3]} · Jour semaine : ${fields[4]} (UTC)`;
  return { expression: expression.trim(), nextRunsUtc, summaryFr };
}

function inspectJwtUnverified(token: string) {
  const parts = token.trim().split(".");
  if (parts.length !== 3) {
    return {
      error:
        "Un jeton JWT valide contient exactement 3 segments séparés par des points.",
    };
  }
  try {
    const header = JSON.parse(
      Buffer.from(parts[0], "base64url").toString("utf8")
    ) as Record<string, unknown>;
    const payload = JSON.parse(
      Buffer.from(parts[1], "base64url").toString("utf8")
    ) as Record<string, unknown>;
    const exp =
      typeof payload.exp === "number"
        ? new Date(payload.exp * 1000).toISOString()
        : null;
    const isExpired =
      typeof payload.exp === "number" ? payload.exp * 1000 < Date.now() : null;
    return {
      expIso: exp,
      header,
      isExpired,
      note: "Décodage uniquement (la signature cryptographique n'est pas vérifiée).",
      payload,
    };
  } catch {
    return { error: "Impossible de décoder l'en-tête ou le payload JWT." };
  }
}

export const devToolboxSchema = z.object({
  cronExpression: z.string().trim().max(120).optional(),
  flags: z.string().trim().max(12).optional(),
  newText: z.string().max(40_000).optional(),
  oldText: z.string().max(40_000).optional(),
  operation: z.enum(["regex_test", "cron_explain", "text_diff", "jwt_inspect"]),
  pattern: z.string().max(400).optional(),
  text: z.string().max(64_000).optional(),
});

export type DevToolboxInput = z.infer<typeof devToolboxSchema>;

export function runDevToolbox(input: DevToolboxInput) {
  switch (input.operation) {
    case "regex_test": {
      const pattern = input.pattern ?? "";
      const safety = checkRegexPatternSafety(pattern);
      if (!safety.ok) {
        return { error: safety.reason };
      }
      const cleanFlags = (input.flags ?? "g").replace(/[^gimsuy]/g, "");
      try {
        const re = new RegExp(pattern, cleanFlags || undefined);
        const target = input.text ?? "";
        const matches: Array<{
          groups: string[];
          index: number;
          match: string;
        }> = [];
        if (re.global) {
          for (const m of target.matchAll(re)) {
            matches.push({
              groups: m.slice(1).map((g) => g ?? ""),
              index: m.index ?? 0,
              match: m[0],
            });
            if (matches.length >= 50) break;
          }
        } else {
          const m = re.exec(target);
          if (m) {
            matches.push({
              groups: m.slice(1).map((g) => g ?? ""),
              index: m.index,
              match: m[0],
            });
          }
        }
        return { matchCount: matches.length, matches, valid: true };
      } catch (err) {
        return {
          error:
            err instanceof Error
              ? err.message
              : "Expression régulière invalide.",
        };
      }
    }
    case "cron_explain":
      return explainAndPreviewCron(input.cronExpression ?? "");
    case "text_diff": {
      const diff = computeLineDiff(input.oldText ?? "", input.newText ?? "");
      return {
        additions: diff.additions,
        deletions: diff.deletions,
        preview: diff.lines
          .slice(0, 120)
          .map(
            (l) =>
              `${l.type === "insert" ? "+" : l.type === "delete" ? "-" : " "} ${l.text}`
          )
          .join("\n"),
      };
    }
    case "jwt_inspect":
      return inspectJwtUnverified(input.text ?? "");
  }
}

export const devToolbox = tool({
  description:
    "Boîte à outils développeur déterministe : testeur d'expressions régulières anti-ReDoS, explicateur d'expressions CRON avec prochaines exécutions UTC, comparateur de textes ligne par ligne (diff) et inspecteur de jetons JWT.",
  execute: async (input) => runDevToolbox(input),
  inputSchema: devToolboxSchema,
});
