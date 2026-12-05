import { existsSync, readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function resolveFile(file: string): string {
  const candidates = [
    join(process.cwd(), file),
    join(import.meta.dirname, "..", file),
    join(import.meta.dirname, "..", "..", "..", file),
    join(process.cwd(), "..", "..", file),
  ];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return join(process.cwd(), file);
}

describe("Val Town TypeScript syntax", () => {
  it.each(["api-middleware.ts", "models.ts"])("parses %s", (file) => {
    const source = readFileSync(resolveFile(file), "utf8");
    expect(() =>
      stripTypeScriptTypes(source, { mode: "strip" }),
    ).not.toThrow();
  });
});
