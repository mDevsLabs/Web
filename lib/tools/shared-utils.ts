/**
 * Utilitaires purs et sûrs partagés entre Agent, Plan et May :
 * - Calculatrice arithmétique récursive sans `eval` ni `new Function`.
 * - Conversion d'unités (longueur, masse, température, données, durée).
 * - Statistiques textuelles précises (mots, caractères, lignes, phrases, temps de lecture).
 * - Semaine ISO.
 * - Parsing léger et sûr de flux RSS / Atom.
 */

/** Évaluateur arithmétique récursif sûr (sans `eval` ni `new Function`). */
export function safeEvaluateMath(raw: string): number {
  const expr = raw.replace(/\s+/g, "").replace(/,/g, ".");
  if (!/^[0-9+\-*/().%^]+$/.test(expr) || expr.length > 200) {
    throw new Error("Expression arithmétique invalide.");
  }
  let pos = 0;

  const peek = () => expr[pos];
  const consume = () => expr[pos++];

  const parseNumber = (): number => {
    const start = pos;
    while (pos < expr.length && /[0-9.]/.test(expr[pos] ?? "")) {
      pos++;
    }
    const value = Number(expr.slice(start, pos));
    if (!Number.isFinite(value)) {
      throw new Error("Nombre invalide.");
    }
    return value;
  };

  const parseFactor = (): number => {
    if (peek() === "+") {
      consume();
      return parseFactor();
    }
    if (peek() === "-") {
      consume();
      return -parseFactor();
    }
    if (peek() === "(") {
      consume();
      const val = parseExpr();
      if (consume() !== ")") {
        throw new Error("Parenthèse fermante manquante.");
      }
      return val;
    }
    return parseNumber();
  };

  const parsePower = (): number => {
    let base = parseFactor();
    while (peek() === "^") {
      consume();
      base **= parseFactor();
    }
    return base;
  };

  const parseTerm = (): number => {
    let val = parsePower();
    while (peek() === "*" || peek() === "/" || peek() === "%") {
      const op = consume();
      const right = parsePower();
      if (op === "*") val *= right;
      else if (op === "/") {
        if (right === 0) throw new Error("Division par zéro.");
        val /= right;
      } else {
        if (right === 0) throw new Error("Modulo par zéro.");
        val %= right;
      }
    }
    return val;
  };

  const parseExpr = (): number => {
    let val = parseTerm();
    while (peek() === "+" || peek() === "-") {
      const op = consume();
      const right = parseTerm();
      val = op === "+" ? val + right : val - right;
    }
    return val;
  };

  const result = parseExpr();
  if (pos !== expr.length || !Number.isFinite(result)) {
    throw new Error("Expression invalide.");
  }
  return result;
}

const LENGTH_TO_M: Record<string, number> = {
  cm: 0.01,
  ft: 0.3048,
  in: 0.0254,
  km: 1000,
  m: 1,
  mi: 1609.344,
  mm: 0.001,
  yd: 0.9144,
};

const MASS_TO_KG: Record<string, number> = {
  g: 0.001,
  kg: 1,
  lb: 0.453_592_37,
  mg: 1e-6,
  oz: 0.028_349_523_125,
  t: 1000,
};

const DATA_TO_BYTES: Record<string, number> = {
  b: 1,
  gb: 1e9,
  gib: 1024 ** 3,
  kb: 1e3,
  kib: 1024,
  mb: 1e6,
  mib: 1024 ** 2,
  tb: 1e12,
  tib: 1024 ** 4,
};

const TIME_TO_S: Record<string, number> = {
  d: 86_400,
  h: 3600,
  min: 60,
  ms: 0.001,
  s: 1,
  w: 604_800,
};

export function convertUnitValue(
  value: number,
  fromRaw: string,
  toRaw: string
): { ok: true; result: number } | { error: string; ok: false } {
  const from = fromRaw.trim().toLowerCase();
  const to = toRaw.trim().toLowerCase();

  if (["c", "f", "k"].includes(from) && ["c", "f", "k"].includes(to)) {
    const celsius =
      from === "c"
        ? value
        : from === "f"
          ? ((value - 32) * 5) / 9
          : value - 273.15;
    const out =
      to === "c"
        ? celsius
        : to === "f"
          ? (celsius * 9) / 5 + 32
          : celsius + 273.15;
    return { ok: true, result: out };
  }

  for (const table of [LENGTH_TO_M, MASS_TO_KG, DATA_TO_BYTES, TIME_TO_S]) {
    if (from in table && to in table) {
      return { ok: true, result: (value * table[from]!) / table[to]! };
    }
  }
  return {
    error: `Conversion non prise en charge de « ${fromRaw} » vers « ${toRaw} ».`,
    ok: false,
  };
}

export function getIsoWeek(date: Date): number {
  const tmp = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
  );
  const day = tmp.getUTCDay() || 7;
  tmp.setUTCDate(tmp.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
  return Math.ceil(
    ((tmp.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7
  );
}

export function computeTextStats(text: string): {
  chars: number;
  charsNoSpaces: number;
  lines: number;
  readingTimeMinutes: number;
  sentences: number;
  words: number;
} {
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  const chars = text.length;
  const charsNoSpaces = text.replace(/\s+/g, "").length;
  const lines = text.split(/\r?\n/).length;
  const sentences = text
    .split(/[.!?]+/)
    .map((s) => s.trim())
    .filter(Boolean).length;
  const readingTimeMinutes = Math.max(1, Math.ceil(words / 220));
  return {
    chars,
    charsNoSpaces,
    lines,
    readingTimeMinutes,
    sentences,
    words,
  };
}

export type ParsedRssItem = {
  link: string;
  pubDate: string;
  summary: string;
  title: string;
};

export function parseRssItems(xml: string, limit: number): ParsedRssItem[] {
  const items: ParsedRssItem[] = [];
  const itemMatches = xml.match(/<(item|entry)\b[\s\S]*?<\/\1>/gi) ?? [];
  const decodeTag = (block: string, tag: string) => {
    const m = block.match(
      new RegExp(
        `<${tag}[^>]*>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?<\\/${tag}>`,
        "i"
      )
    );
    return (m?.[1] ?? "")
      .replace(/<[^>]+>/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/\s+/g, " ")
      .trim();
  };
  for (const block of itemMatches.slice(0, limit)) {
    const title = decodeTag(block, "title");
    const atomLink = block.match(/<link[^>]+href=["']([^"']+)["']/i)?.[1] ?? "";
    const link = atomLink || decodeTag(block, "link");
    const pubDate = decodeTag(block, "pubDate") || decodeTag(block, "updated");
    const summary = (
      decodeTag(block, "description") || decodeTag(block, "summary")
    ).slice(0, 280);
    if (title || link) {
      items.push({ link, pubDate, summary, title });
    }
  }
  return items;
}
