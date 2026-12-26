import { tool } from "ai";
import { z } from "zod";

const LENGTH_TO_METERS: Record<string, number> = {
  cm: 0.01,
  ft: 0.3048,
  in: 0.0254,
  km: 1000,
  m: 1,
  mi: 1609.344,
  mm: 0.001,
  nm: 1852,
  yd: 0.9144,
};

const MASS_TO_GRAMS: Record<string, number> = {
  g: 1,
  kg: 1000,
  lb: 453.592_37,
  mg: 0.001,
  oz: 28.349_523_125,
  t: 1_000_000,
};

const DATA_TO_BYTES: Record<string, number> = {
  b: 1,
  bit: 0.125,
  gb: 1_000_000_000,
  gib: 1_073_741_824,
  kb: 1000,
  kib: 1024,
  mb: 1_000_000,
  mib: 1_048_576,
  tb: 1_000_000_000_000,
  tib: 1_099_511_627_776,
};

const SPEED_TO_MPS: Record<string, number> = {
  "km/h": 1 / 3.6,
  kt: 0.514_444_444,
  "m/s": 1,
  mph: 0.447_04,
};

function convertTemperature(
  value: number,
  from: string,
  to: string
): number | null {
  const f = from.toLowerCase();
  const t = to.toLowerCase();
  let celsius: number;
  if (f === "c" || f === "°c") celsius = value;
  else if (f === "f" || f === "°f") celsius = ((value - 32) * 5) / 9;
  else if (f === "k") celsius = value - 273.15;
  else return null;

  if (t === "c" || t === "°c") return celsius;
  if (t === "f" || t === "°f") return (celsius * 9) / 5 + 32;
  if (t === "k") return celsius + 273.15;
  return null;
}

export function convertUnitValue(
  value: number,
  fromUnit: string,
  toUnit: string
): { category: string; result: number } | { error: string } {
  const from = fromUnit.trim().toLowerCase();
  const to = toUnit.trim().toLowerCase();

  const temp = convertTemperature(value, from, to);
  if (temp !== null) {
    return { category: "température", result: Number(temp.toFixed(6)) };
  }

  const tables: [string, Record<string, number>][] = [
    ["longueur", LENGTH_TO_METERS],
    ["masse", MASS_TO_GRAMS],
    ["données", DATA_TO_BYTES],
    ["vitesse", SPEED_TO_MPS],
  ];
  for (const [category, table] of tables) {
    if (from in table && to in table) {
      const converted = (value * table[from]) / table[to];
      return { category, result: Number(converted.toPrecision(10)) };
    }
  }
  return {
    error: `Conversion non prise en charge entre « ${fromUnit} » et « ${toUnit} ».`,
  };
}

function hexToRgbHsl(hexInput: string):
  | {
      hex: string;
      hsl: string;
      rgb: string;
    }
  | { error: string } {
  const clean = hexInput.trim().replace(/^#/, "");
  const expanded =
    clean.length === 3
      ? clean
          .split("")
          .map((ch) => ch + ch)
          .join("")
      : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(expanded)) {
    return { error: "Couleur hexadécimale attendue (ex. #1f2937 ou #fff)." };
  }
  const r = Number.parseInt(expanded.slice(0, 2), 16);
  const g = Number.parseInt(expanded.slice(2, 4), 16);
  const b = Number.parseInt(expanded.slice(4, 6), 16);
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h /= 6;
  }
  return {
    hex: `#${expanded.toUpperCase()}`,
    hsl: `hsl(${Math.round(h * 360)}, ${Math.round(s * 100)}%, ${Math.round(l * 100)}%)`,
    rgb: `rgb(${r}, ${g}, ${b})`,
  };
}

function jsonArrayToCsv(
  raw: string
): { csv: string; rows: number } | { error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { error: "JSON invalide." };
  }
  if (!Array.isArray(parsed) || parsed.length === 0) {
    return { error: "Un tableau JSON non vide d'objets est requis." };
  }
  const keys = Array.from(
    new Set(
      parsed.flatMap((row) =>
        row && typeof row === "object" && !Array.isArray(row)
          ? Object.keys(row as Record<string, unknown>)
          : []
      )
    )
  );
  if (keys.length === 0) {
    return {
      error: "Aucune colonne exploitable détectée dans le tableau JSON.",
    };
  }
  const escapeCsvCell = (val: unknown) => {
    const str = val === null || val === undefined ? "" : String(val);
    return /[",\r\n]/.test(str) ? `"${str.replaceAll('"', '""')}"` : str;
  };
  const lines = [
    keys.map(escapeCsvCell).join(","),
    ...parsed.map((row) => {
      const rec =
        row && typeof row === "object" ? (row as Record<string, unknown>) : {};
      return keys.map((k) => escapeCsvCell(rec[k])).join(",");
    }),
  ];
  return { csv: lines.join("\n"), rows: parsed.length };
}

function csvToJsonArray(
  raw: string
): { items: Record<string, string>[] } | { error: string } {
  const lines = raw
    .trim()
    .split(/\r?\n/)
    .filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    return { error: "Le CSV doit contenir au moins un en-tête et une ligne." };
  }
  const splitLine = (line: string): string[] => {
    const cells: string[] = [];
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
      } else if (ch === "," && !inQuotes) {
        cells.push(current.trim());
        current = "";
      } else {
        current += ch;
      }
    }
    cells.push(current.trim());
    return cells;
  };
  const headers = splitLine(lines[0]);
  const items = lines.slice(1).map((line) => {
    const values = splitLine(line);
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      obj[h] = values[idx] ?? "";
    });
    return obj;
  });
  return { items };
}

export const unitFormatConverterSchema = z.object({
  fromUnit: z.string().trim().max(32).optional(),
  input: z.string().max(40_000).optional(),
  operation: z.enum([
    "unit",
    "json_to_csv",
    "csv_to_json",
    "base64_encode",
    "base64_decode",
    "url_encode",
    "url_decode",
    "color_hex",
  ]),
  toUnit: z.string().trim().max(32).optional(),
  value: z.number().finite().optional(),
});

export type UnitFormatConverterInput = z.infer<
  typeof unitFormatConverterSchema
>;

export function runUnitFormatConversion(input: UnitFormatConverterInput) {
  switch (input.operation) {
    case "unit": {
      if (input.value === undefined || !input.fromUnit || !input.toUnit) {
        return { error: "Champs `value`, `fromUnit` et `toUnit` requis." };
      }
      return convertUnitValue(input.value, input.fromUnit, input.toUnit);
    }
    case "json_to_csv":
      return jsonArrayToCsv(input.input ?? "");
    case "csv_to_json":
      return csvToJsonArray(input.input ?? "");
    case "base64_encode":
      return {
        output: Buffer.from(input.input ?? "", "utf8").toString("base64"),
      };
    case "base64_decode":
      return {
        output: Buffer.from((input.input ?? "").trim(), "base64").toString(
          "utf8"
        ),
      };
    case "url_encode":
      return { output: encodeURIComponent(input.input ?? "") };
    case "url_decode":
      try {
        return { output: decodeURIComponent(input.input ?? "") };
      } catch {
        return { error: "Chaîne encodée URL invalide." };
      }
    case "color_hex":
      return hexToRgbHsl(input.input ?? "");
  }
}

export const unitFormatConverter = tool({
  description:
    "Convertit avec exactitude des unités (longueur, masse, température, vitesse, données octets/bits/KiB/GiB), des formats structurés (JSON ↔ CSV), des encodages (Base64, URL) et des couleurs (HEX ↔ RGB ↔ HSL).",
  execute: async (input) => runUnitFormatConversion(input),
  inputSchema: unitFormatConverterSchema,
});
