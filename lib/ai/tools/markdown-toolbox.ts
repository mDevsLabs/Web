import { tool } from "ai";
import { z } from "zod";

/**
 * Outil IA déterministe d'extraction et de transformation Markdown.
 * Zéro dépendance lourde, zéro réseau, borné en taille.
 */

const MAX_MARKDOWN_CHARS = 150_000;

function slugify(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-");
}

function splitMarkdownRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((cell) => cell.trim());
}

function isSeparatorRow(line: string): boolean {
  const cells = splitMarkdownRow(line);
  return (
    cells.length > 0 && cells.every((cell) => /^:?-{2,}:?$/.test(cell.trim()))
  );
}

export const markdownToolboxSchema = z.object({
  input: z
    .string()
    .min(1)
    .max(MAX_MARKDOWN_CHARS)
    .describe("Contenu Markdown (ou tableau JSON pour `json_to_table`)."),
  operation: z
    .enum([
      "outline",
      "extract_links",
      "extract_tables",
      "extract_code_blocks",
      "json_to_table",
      "strip_markdown",
    ])
    .describe(
      "Opération : `outline`, `extract_links`, `extract_tables`, `extract_code_blocks`, `json_to_table` ou `strip_markdown`."
    ),
});

export type MarkdownToolboxInput = z.infer<typeof markdownToolboxSchema>;

export function runMarkdownToolbox(input: MarkdownToolboxInput) {
  const text = input.input;

  switch (input.operation) {
    case "outline": {
      const lines = text.split(/\r?\n/);
      const headings: Array<{ level: number; slug: string; text: string }> = [];
      let inCodeFence = false;
      for (const line of lines) {
        if (/^\s*```/.test(line)) {
          inCodeFence = !inCodeFence;
          continue;
        }
        if (inCodeFence) continue;
        const match = /^(#{1,6})\s+(.+?)\s*#*$/.exec(line);
        if (match) {
          const clean = match[2].replace(/[*_`~]/g, "").trim();
          headings.push({
            level: match[1].length,
            slug: slugify(clean),
            text: clean,
          });
        }
      }
      const wordCount = text
        .replace(/```[\s\S]*?```/g, " ")
        .split(/\s+/)
        .filter(Boolean).length;
      return {
        estimatedReadingMinutes: Math.max(1, Math.round(wordCount / 200)),
        headingCount: headings.length,
        headings: headings.slice(0, 200),
        operation: "outline" as const,
        wordCount,
      };
    }

    case "extract_links": {
      const links: Array<{
        host: string | null;
        isImage: boolean;
        label: string;
        url: string;
      }> = [];
      const regex = /(!?)\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
      let match: RegExpExecArray | null = regex.exec(text);
      while (match !== null && links.length < 200) {
        const isImage = match[1] === "!";
        const label = match[2].trim();
        const url = match[3].trim();
        let host: string | null = null;
        try {
          if (/^https?:\/\//i.test(url)) {
            host = new URL(url).hostname;
          }
        } catch {
          host = null;
        }
        links.push({ host, isImage, label, url });
        match = regex.exec(text);
      }
      return {
        count: links.length,
        links,
        operation: "extract_links" as const,
      };
    }

    case "extract_tables": {
      const lines = text.split(/\r?\n/);
      const tables: Array<{
        headers: string[];
        rowCount: number;
        rows: Record<string, string>[];
      }> = [];
      let i = 0;
      while (i < lines.length - 1 && tables.length < 30) {
        const headerLine = lines[i];
        const sepLine = lines[i + 1];
        if (headerLine.includes("|") && isSeparatorRow(sepLine)) {
          const headers = splitMarkdownRow(headerLine);
          const rows: Record<string, string>[] = [];
          i += 2;
          while (
            i < lines.length &&
            lines[i].includes("|") &&
            lines[i].trim() !== ""
          ) {
            const cells = splitMarkdownRow(lines[i]);
            const record: Record<string, string> = {};
            for (let c = 0; c < headers.length; c += 1) {
              record[headers[c] || `col_${c + 1}`] = cells[c] ?? "";
            }
            rows.push(record);
            i += 1;
          }
          tables.push({ headers, rowCount: rows.length, rows });
        } else {
          i += 1;
        }
      }
      return {
        operation: "extract_tables" as const,
        tableCount: tables.length,
        tables,
      };
    }

    case "extract_code_blocks": {
      const blocks: Array<{
        code: string;
        language: string;
        lineCount: number;
      }> = [];
      const regex = /```([a-zA-Z0-9_+-]*)\r?\n([\s\S]*?)```/g;
      let match: RegExpExecArray | null = regex.exec(text);
      while (match !== null && blocks.length < 50) {
        const code = match[2].replace(/\r?\n$/, "");
        blocks.push({
          code,
          language: match[1] || "text",
          lineCount: code ? code.split(/\r?\n/).length : 0,
        });
        match = regex.exec(text);
      }
      return {
        blockCount: blocks.length,
        blocks,
        operation: "extract_code_blocks" as const,
      };
    }

    case "json_to_table": {
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        return { error: "JSON invalide : impossible de générer le tableau." };
      }
      if (!Array.isArray(parsed) || parsed.length === 0) {
        return { error: "Un tableau JSON non vide d'objets est attendu." };
      }
      const rows = parsed.slice(0, 200);
      const colSet = new Set<string>();
      for (const item of rows) {
        if (!item || typeof item !== "object" || Array.isArray(item)) {
          return { error: "Chaque entrée JSON doit être un objet." };
        }
        for (const key of Object.keys(item as Record<string, unknown>)) {
          colSet.add(key);
        }
      }
      const columns = [...colSet];
      const escapeCell = (val: unknown) =>
        val === null || val === undefined
          ? ""
          : String(typeof val === "object" ? JSON.stringify(val) : val)
              .replace(/\|/g, "\\|")
              .replace(/\r?\n/g, " ");
      const header = `| ${columns.map(escapeCell).join(" | ")} |`;
      const sep = `| ${columns.map(() => "---").join(" | ")} |`;
      const body = rows.map(
        (item) =>
          `| ${columns.map((c) => escapeCell((item as Record<string, unknown>)[c])).join(" | ")} |`
      );
      return {
        columnCount: columns.length,
        markdown: [header, sep, ...body].join("\n"),
        operation: "json_to_table" as const,
        rowCount: rows.length,
      };
    }

    case "strip_markdown": {
      const plainText = text
        .replace(/```[\s\S]*?```/g, (block) =>
          block.replace(/```[a-zA-Z0-9_+-]*\r?\n?/, "").replace(/```$/, "")
        )
        .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
        .replace(/^#{1,6}\s+/gm, "")
        .replace(/^\s*>\s?/gm, "")
        .replace(/[*_`~]/g, "")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
      return {
        charCount: plainText.length,
        operation: "strip_markdown" as const,
        plainText,
      };
    }
  }
}

export const markdownToolbox = tool({
  description:
    "Boîte à outils Markdown déterministe : sommaire/outline, extraction de liens/images, conversion de tableaux Markdown ↔ JSON, extraction de blocs de code et nettoyage vers texte brut.",
  execute: async (input) => runMarkdownToolbox(input),
  inputSchema: markdownToolboxSchema,
});
