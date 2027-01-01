import { tool } from "ai";
import { z } from "zod";

/**
 * Outil IA déterministe d'analyse de données tabulaires (JSON / CSV).
 * Entièrement synchrone, borné en taille (anti-DoS) et sans appel externe afin
 * de préserver le Fluid CPU Vercel.
 */

const MAX_INPUT_CHARS = 150_000;
const MAX_ROWS = 2000;
const MAX_PREVIEW_ROWS = 50;

type RowRecord = Record<string, string | number | boolean | null>;

function detectDelimiter(headerLine: string): string {
  const candidates = [",", ";", "\t"] as const;
  let best = ",";
  let bestCount = -1;
  for (const delim of candidates) {
    const count = headerLine.split(delim).length - 1;
    if (count > bestCount) {
      bestCount = count;
      best = delim;
    }
  }
  return best;
}

function parseCsvLine(line: string, delimiter: string): string[] {
  const fields: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      fields.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  fields.push(current.trim());
  return fields;
}

function coerceScalar(raw: string): string | number | boolean | null {
  if (
    raw === "" ||
    raw.toLowerCase() === "null" ||
    raw.toLowerCase() === "na"
  ) {
    return null;
  }
  if (raw === "true") return true;
  if (raw === "false") return false;
  if (/^-?\d+(?:\.\d+)?$/.test(raw)) {
    const num = Number(raw);
    if (Number.isFinite(num)) return num;
  }
  return raw;
}

function parseTabularInput(
  raw: string,
  format: "auto" | "json" | "csv"
): { columns: string[]; rows: RowRecord[] } | { error: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { error: "Les données fournies sont vides." };
  }
  if (trimmed.length > MAX_INPUT_CHARS) {
    return {
      error: `Entrée trop volumineuse (maximum ${MAX_INPUT_CHARS} caractères).`,
    };
  }

  const shouldTryJson =
    format === "json" ||
    (format === "auto" && (trimmed.startsWith("[") || trimmed.startsWith("{")));

  if (shouldTryJson) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      const list = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === "object"
          ? [parsed]
          : null;
      if (!list || list.length === 0) {
        return { error: "Le JSON doit être un tableau non vide d'objets." };
      }
      const bounded = list.slice(0, MAX_ROWS);
      const colSet = new Set<string>();
      const rows: RowRecord[] = [];
      for (const item of bounded) {
        if (!item || typeof item !== "object" || Array.isArray(item)) {
          return {
            error: "Chaque élément du tableau JSON doit être un objet plat.",
          };
        }
        const row: RowRecord = {};
        for (const [k, v] of Object.entries(item as Record<string, unknown>)) {
          colSet.add(k);
          if (
            v === null ||
            v === undefined ||
            typeof v === "string" ||
            typeof v === "number" ||
            typeof v === "boolean"
          ) {
            row[k] = v ?? null;
          } else {
            row[k] = JSON.stringify(v);
          }
        }
        rows.push(row);
      }
      return { columns: [...colSet], rows };
    } catch {
      if (format === "json") {
        return { error: "JSON invalide : impossible de parser les données." };
      }
    }
  }

  const lines = trimmed
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length < 2) {
    return {
      error: "Le CSV doit contenir une ligne d'en-tête et au moins une ligne.",
    };
  }

  const delimiter = detectDelimiter(lines[0]);
  const columns = parseCsvLine(lines[0], delimiter).map(
    (col, idx) => col || `col_${idx + 1}`
  );
  const rows: RowRecord[] = [];

  for (const line of lines.slice(1, MAX_ROWS + 1)) {
    const values = parseCsvLine(line, delimiter);
    const row: RowRecord = {};
    for (let i = 0; i < columns.length; i += 1) {
      row[columns[i]] = coerceScalar(values[i] ?? "");
    }
    rows.push(row);
  }

  return { columns, rows };
}

function roundStat(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function computeMedian(sorted: number[]): number {
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return (sorted[mid - 1] + sorted[mid]) / 2;
  }
  return sorted[mid];
}

export const dataTableAnalyzerSchema = z.object({
  aggregateColumn: z
    .string()
    .max(120)
    .optional()
    .describe("Colonne numérique à agréger pour `group_by`."),
  aggregateFn: z
    .enum(["count", "sum", "avg", "min", "max"])
    .optional()
    .describe("Fonction d'agrégation pour `group_by` (défaut: count)."),
  data: z
    .string()
    .min(1)
    .max(MAX_INPUT_CHARS)
    .describe("Données structurées au format tableau JSON ou CSV/TSV."),
  filterColumn: z
    .string()
    .max(120)
    .optional()
    .describe("Colonne filtrée (pour `query`)."),
  filterOp: z
    .enum(["eq", "neq", "gt", "gte", "lt", "lte", "contains"])
    .optional()
    .describe("Opérateur de filtre (pour `query`)."),
  filterValue: z
    .string()
    .max(300)
    .optional()
    .describe("Valeur de comparaison du filtre."),
  format: z
    .enum(["auto", "json", "csv"])
    .optional()
    .describe("Format d'entrée (auto, json ou csv)."),
  groupByColumn: z
    .string()
    .max(120)
    .optional()
    .describe("Colonne de regroupement pour `group_by`."),
  limit: z
    .number()
    .int()
    .min(1)
    .max(MAX_PREVIEW_ROWS)
    .optional()
    .describe("Nombre maximal de lignes retournées (max 50)."),
  operation: z
    .enum(["profile", "query", "group_by"])
    .describe(
      "`profile` (statistiques par colonne), `query` (filtre/tri) ou `group_by` (agrégation)."
    ),
  sortBy: z.string().max(120).optional().describe("Colonne de tri."),
  sortOrder: z.enum(["asc", "desc"]).optional().describe("Ordre de tri."),
});

export type DataTableAnalyzerInput = z.infer<typeof dataTableAnalyzerSchema>;

function matchesFilter(
  cell: string | number | boolean | null | undefined,
  op: NonNullable<DataTableAnalyzerInput["filterOp"]>,
  rawValue: string
): boolean {
  if (cell === null || cell === undefined) {
    return op === "neq";
  }
  if (op === "contains") {
    return String(cell).toLowerCase().includes(rawValue.toLowerCase());
  }
  const numCell = typeof cell === "number" ? cell : Number(cell);
  const numVal = Number(rawValue);
  const bothNum =
    Number.isFinite(numCell) &&
    Number.isFinite(numVal) &&
    rawValue.trim() !== "";

  if (op === "eq") {
    return bothNum
      ? numCell === numVal
      : String(cell).toLowerCase() === rawValue.toLowerCase();
  }
  if (op === "neq") {
    return bothNum
      ? numCell !== numVal
      : String(cell).toLowerCase() !== rawValue.toLowerCase();
  }
  if (!bothNum) return false;
  if (op === "gt") return numCell > numVal;
  if (op === "gte") return numCell >= numVal;
  if (op === "lt") return numCell < numVal;
  return numCell <= numVal;
}

export function runDataTableAnalyzer(input: DataTableAnalyzerInput) {
  const parsed = parseTabularInput(input.data, input.format ?? "auto");
  if ("error" in parsed) {
    return parsed;
  }

  const { columns, rows } = parsed;

  if (input.operation === "profile") {
    const columnProfiles = columns.map((col) => {
      let nonNull = 0;
      const uniques = new Set<string>();
      const numbers: number[] = [];

      for (const row of rows) {
        const val = row[col];
        if (val !== null && val !== undefined && val !== "") {
          nonNull += 1;
          uniques.add(String(val));
          if (typeof val === "number" && Number.isFinite(val)) {
            numbers.push(val);
          }
        }
      }

      const isNumeric = nonNull > 0 && numbers.length === nonNull;
      if (isNumeric) {
        const sorted = [...numbers].sort((a, b) => a - b);
        const sum = sorted.reduce((acc, v) => acc + v, 0);
        return {
          avg: roundStat(sum / sorted.length),
          column: col,
          max: sorted.at(-1) ?? sorted[0],
          median: roundStat(computeMedian(sorted)),
          min: sorted[0],
          nonNull,
          nullCount: rows.length - nonNull,
          sum: roundStat(sum),
          type: "number" as const,
          uniqueCount: uniques.size,
        };
      }

      return {
        column: col,
        nonNull,
        nullCount: rows.length - nonNull,
        sampleValues: [...uniques].slice(0, 5),
        type: "string" as const,
        uniqueCount: uniques.size,
      };
    });

    return {
      columnCount: columns.length,
      columns: columnProfiles,
      operation: "profile" as const,
      rowCount: rows.length,
    };
  }

  if (input.operation === "query") {
    let result = [...rows];
    const { filterColumn, filterOp, filterValue } = input;
    if (filterColumn && filterOp && filterValue !== undefined) {
      if (!columns.includes(filterColumn)) {
        return {
          error: `Colonne de filtre introuvable : « ${filterColumn} ».`,
        };
      }
      result = result.filter((row) =>
        matchesFilter(row[filterColumn], filterOp, filterValue)
      );
    }

    if (input.sortBy) {
      if (!columns.includes(input.sortBy)) {
        return { error: `Colonne de tri introuvable : « ${input.sortBy} ».` };
      }
      const dir = input.sortOrder === "desc" ? -1 : 1;
      const sortCol = input.sortBy;
      result.sort((a, b) => {
        const va = a[sortCol];
        const vb = b[sortCol];
        if (va === vb) return 0;
        if (va === null || va === undefined) return 1;
        if (vb === null || vb === undefined) return -1;
        if (typeof va === "number" && typeof vb === "number") {
          return (va - vb) * dir;
        }
        return String(va).localeCompare(String(vb), "fr") * dir;
      });
    }

    const limit = input.limit ?? 20;
    return {
      columns,
      matchedCount: result.length,
      operation: "query" as const,
      rows: result.slice(0, limit),
      totalCount: rows.length,
    };
  }

  // group_by
  if (!input.groupByColumn) {
    return {
      error: "Le paramètre `groupByColumn` est requis pour `group_by`.",
    };
  }
  if (!columns.includes(input.groupByColumn)) {
    return {
      error: `Colonne de regroupement introuvable : « ${input.groupByColumn} ».`,
    };
  }
  const aggFn = input.aggregateFn ?? "count";
  if (aggFn !== "count" && !input.aggregateColumn) {
    return {
      error: `Le paramètre \`aggregateColumn\` est requis pour l'agrégation « ${aggFn} ».`,
    };
  }
  if (input.aggregateColumn && !columns.includes(input.aggregateColumn)) {
    return {
      error: `Colonne d'agrégation introuvable : « ${input.aggregateColumn} ».`,
    };
  }

  const buckets = new Map<string, number[]>();
  const counts = new Map<string, number>();

  for (const row of rows) {
    const key = String(row[input.groupByColumn] ?? "(vide)");
    counts.set(key, (counts.get(key) ?? 0) + 1);
    if (input.aggregateColumn) {
      const rawVal = row[input.aggregateColumn];
      const numVal = typeof rawVal === "number" ? rawVal : Number(rawVal);
      if (Number.isFinite(numVal)) {
        const arr = buckets.get(key) ?? [];
        arr.push(numVal);
        buckets.set(key, arr);
      }
    }
  }

  const groups = [...counts.entries()].map(([group, count]) => {
    const nums = buckets.get(group) ?? [];
    let value: number = count;
    if (aggFn === "sum") {
      value = roundStat(nums.reduce((a, b) => a + b, 0));
    } else if (aggFn === "avg") {
      value =
        nums.length > 0
          ? roundStat(nums.reduce((a, b) => a + b, 0) / nums.length)
          : 0;
    } else if (aggFn === "min") {
      value = nums.length > 0 ? Math.min(...nums) : 0;
    } else if (aggFn === "max") {
      value = nums.length > 0 ? Math.max(...nums) : 0;
    }
    return { count, group, value };
  });

  const dir = input.sortOrder === "asc" ? 1 : -1;
  groups.sort((a, b) => (a.value - b.value) * dir);

  return {
    aggregateColumn: input.aggregateColumn ?? null,
    aggregateFn: aggFn,
    groupByColumn: input.groupByColumn,
    groupCount: groups.length,
    groups: groups.slice(0, input.limit ?? MAX_PREVIEW_ROWS),
    operation: "group_by" as const,
    rowCount: rows.length,
  };
}

export const dataTableAnalyzer = tool({
  description:
    "Analyse déterministe de données structurées JSON ou CSV : profil statistique par colonne (min, max, moyenne, médiane, uniques, nulles), filtrage, tri et agrégations group-by.",
  execute: async (input) => runDataTableAnalyzer(input),
  inputSchema: dataTableAnalyzerSchema,
});
