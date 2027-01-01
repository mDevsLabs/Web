import { readFileSync } from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { describe, expect, it } from "vitest";
import { createByteLimitedStream } from "@/lib/music/media-proxy";

const ROOT = process.cwd();

async function consumeReadable(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

describe("Audit sécurité & bugs — Vague 2", () => {
  it("autorise un flux chunked sous la limite d'octets dans createByteLimitedStream", async () => {
    const source = Readable.from([
      Buffer.alloc(40, 0x61),
      Buffer.alloc(60, 0x62),
    ]);
    const limited = createByteLimitedStream(source, 100);
    const result = await consumeReadable(limited);
    expect(result.byteLength).toBe(100);
  });

  it("interrompt un flux chunked dépassant la limite maximale anti-DoS", async () => {
    const source = Readable.from([
      Buffer.alloc(64, 0x61),
      Buffer.alloc(64, 0x62),
    ]);
    const limited = createByteLimitedStream(source, 100);
    await expect(consumeReadable(limited)).rejects.toThrow(
      "Taille maximale du flux média dépassée."
    );
  });

  it("protège toutes les routes mutantes auditées avec refuserMutationCrossOrigin", () => {
    const hardenedRoutes = [
      "app/(chat)/api/computer/erase/route.ts",
      "app/(chat)/api/may/reset/route.ts",
      "app/(chat)/api/history/bulk/route.ts",
      "app/(chat)/api/chats/[id]/pin/reset/route.ts",
      "app/(chat)/api/chats/[id]/route.ts",
      "app/(chat)/api/plugins/route.ts",
      "app/(chat)/api/plugins/[id]/route.ts",
      "app/(chat)/api/files/upload/route.ts",
      "app/(chat)/api/projects/[id]/files/route.ts",
      "app/(chat)/api/site/support/upload/route.ts",
      "app/(chat)/api/memory/import/route.ts",
      "app/(chat)/api/forms/[id]/submit/route.ts",
      "app/(chat)/api/vibe/[...path]/route.ts",
    ];

    for (const relPath of hardenedRoutes) {
      const content = readFileSync(path.join(ROOT, relPath), "utf8");
      expect(
        content,
        `${relPath} doit importer refuserMutationCrossOrigin`
      ).toContain("refuserMutationCrossOrigin");
    }
  });

  it("bloque les types actifs (SVG/HTML/JS) et applique un rate-limit sur l'upload de fichiers projet", () => {
    const source = readFileSync(
      path.join(ROOT, "app/(chat)/api/projects/[id]/files/route.ts"),
      "utf8"
    );
    expect(source).toContain("image/svg+xml");
    expect(source).toContain("text/html");
    expect(source).toContain("enforceApiRateLimit");
  });

  it("utilise les tokens sémantiques bg-success/bg-destructive dans DiffView", () => {
    const source = readFileSync(
      path.join(ROOT, "components/chat/diffview.tsx"),
      "utf8"
    );
    expect(source).toContain("bg-success");
    expect(source).toContain("bg-destructive");
    expect(source).not.toContain("bg-emerald");
    expect(source).not.toContain("bg-red");
  });

  it("référence /music.png comme image de l'article d'actualité introducing-mai-music", () => {
    const meta = JSON.parse(
      readFileSync(
        path.join(
          ROOT,
          "lib/content/site/news/introducing-mai-music/index.json"
        ),
        "utf8"
      )
    ) as { image?: string };
    expect(meta.image).toBe("/music.png");
  });
});
