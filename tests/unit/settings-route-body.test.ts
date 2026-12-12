import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(relative: string): string {
  return fs.readFileSync(path.join(process.cwd(), relative), "utf8");
}

describe("POST /api/settings — corps lu une seule fois", () => {
  it("ne consomme pas le corps JSON deux fois", () => {
    const source = read("app/(chat)/api/settings/route.ts");
    const post = source.slice(source.indexOf("export async function POST"));

    // Le corps JSON est lu une seule fois via `readBoundedBody` (et jamais
    // `req.json()`, qui consommerait le flux et faisait échouer une seconde
    // lecture en `null`).
    expect(post.match(/readBoundedBody\(req,/g) ?? []).toHaveLength(1);
    expect(post).not.toMatch(/await req\.json\(\)/);
    expect(post).toContain("jsonBody = JSON.parse(lecture.text)");
    expect(post).toContain("updateProfileSchema.safeParse(raw)");
  });
});
