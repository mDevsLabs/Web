import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * R-07c — Garde-fou CI anti-régression pour les corps de requête non bornés.
 *
 * Tout route handler `app/** /route.ts` qui lit un corps JSON, texte ou
 * multipart doit passer par `lib/api/bounded-body.ts` (`readBoundedBody`,
 * `readBoundedBodyBytes`, `readBoundedJson`, `readBoundedJsonBody`,
 * `readBoundedMultipart`).
 *
 * Liste blanche explicite (vide par défaut ; toute entrée doit être justifiée) :
 */
const ALLOWED_UNBOUNDED_ROUTES: Readonly<Record<string, string>> = {};

const UNBOUNDED_CALL_RE = /\b(request|req)\.(json|text|formData)\s*\(/;

function listRouteFiles(rootDir: string): string[] {
  const results: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const fullPath = path.join(dir, entry);
      const stat = statSync(fullPath);
      if (stat.isDirectory()) {
        walk(fullPath);
      } else if (entry === "route.ts") {
        results.push(fullPath);
      }
    }
  };
  walk(rootDir);
  return results.sort();
}

export function findUnboundedBodyCalls(source: string): Array<{
  line: number;
  snippet: string;
}> {
  const hits: Array<{ line: number; snippet: string }> = [];
  const lines = source.split("\n");
  let inBlockComment = false;

  for (let i = 0; i < lines.length; i += 1) {
    let line = lines[i];
    if (inBlockComment) {
      const endIdx = line.indexOf("*/");
      if (endIdx === -1) continue;
      line = line.slice(endIdx + 2);
      inBlockComment = false;
    }
    const blockStart = line.indexOf("/*");
    if (blockStart !== -1) {
      const blockEnd = line.indexOf("*/", blockStart + 2);
      if (blockEnd === -1) {
        line = line.slice(0, blockStart);
        inBlockComment = true;
      } else {
        line = line.slice(0, blockStart) + line.slice(blockEnd + 2);
      }
    }
    const lineComment = line.indexOf("//");
    if (lineComment !== -1) {
      line = line.slice(0, lineComment);
    }

    if (UNBOUNDED_CALL_RE.test(line)) {
      hits.push({ line: i + 1, snippet: line.trim() });
    }
  }

  return hits;
}

describe("R-07c — Garde-fou CI : aucun appel request.json()/text()/formData() non borné", () => {
  it("échoue si un nouvel appel non borné est introduit dans une route", () => {
    const sample = [
      "export async function POST(request: Request) {",
      "  const data = await request.json();",
      "  const raw = await req.text();",
      "  const form = await request.formData();",
      "  return Response.json({ data, raw, form });",
      "}",
    ].join("\n");

    const violations = findUnboundedBodyCalls(sample);
    expect(violations).toHaveLength(3);
    expect(violations.map((v) => v.line)).toEqual([2, 3, 4]);
  });

  it("n'autorise aucun appel non borné dans app/**/route.ts hors liste blanche", () => {
    const appDir = path.join(process.cwd(), "app");
    const routeFiles = listRouteFiles(appDir);
    expect(routeFiles.length).toBeGreaterThan(200);

    const violations: string[] = [];
    for (const absPath of routeFiles) {
      const relPath = path.relative(process.cwd(), absPath).replace(/\\/g, "/");
      if (relPath in ALLOWED_UNBOUNDED_ROUTES) {
        continue;
      }
      const source = readFileSync(absPath, "utf8");
      for (const hit of findUnboundedBodyCalls(source)) {
        violations.push(`${relPath}:${hit.line} -> ${hit.snippet}`);
      }
    }

    expect(violations).toEqual([]);
  });
});
