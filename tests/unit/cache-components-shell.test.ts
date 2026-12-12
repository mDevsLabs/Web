import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(import.meta.dirname, "..", "..");

function readAppFile(relativePath: string): string {
  return fs.readFileSync(path.join(ROOT, relativePath), "utf8");
}

describe("cacheComponents — coquillage statique et frontières Suspense", () => {
  it("RootLayout reste synchrone et isole headers() dans <Suspense>", () => {
    const source = readAppFile("app/layout.tsx");

    // `RootLayout` ne doit pas bloquer avant `<html>`/`<body>`, sinon
    // `/_not-found` et les pages statiques échouent à la collecte de données
    // et au prérendu `cacheComponents: true`.
    expect(source).not.toMatch(
      /export\s+default\s+async\s+function\s+RootLayout/
    );
    expect(source).toMatch(/export\s+default\s+function\s+RootLayout/);
    expect(source).toContain("async function ThemeColorScript()");
    expect(source).toContain('(await headers()).get("x-nonce")');
    expect(source).toMatch(
      /<Suspense\s+fallback=\{null\}>\s*<ThemeColorScript\s*\/>\s*<\/Suspense>/
    );
  });

  it("la page publique /p/[token] isole await params dans <Suspense>", () => {
    const source = readAppFile("app/p/[token]/page.tsx");

    expect(source).not.toMatch(
      /export\s+default\s+async\s+function\s+PagePublique/
    );
    expect(source).toMatch(/export\s+default\s+function\s+PagePublique/);
    expect(source).toContain("async function PagePubliqueContenu(");
    expect(source).toMatch(
      /<Suspense[\s\S]*?>\s*<PagePubliqueContenu\s+params=\{params\}\s*\/>\s*<\/Suspense>/
    );
  });
});
