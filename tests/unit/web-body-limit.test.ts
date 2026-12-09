import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import {
  readBodyWithLimit,
  WEB_SEARCH_BODY_MAX_BYTES,
} from "@/lib/net/body-limit";
import { registerWebRoutes } from "@/lib/vibe/server/api/backend/web";

// BUG-L29 : `Content-Length` est absent en `Transfer-Encoding: chunked`. La
// limite doit être appliquée au flux RÉEL, et la lecture interrompue.

function byteStream(
  chunks: Uint8Array[],
  onPull?: (index: number) => void
): ReadableStream<Uint8Array> {
  let index = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (index >= chunks.length) {
        controller.close();
        return;
      }
      onPull?.(index);
      controller.enqueue(chunks[index]);
      index += 1;
    },
  });
}

const decoder = new TextEncoder();

describe("readBodyWithLimit", () => {
  it("rejette un corps chunked qui dépasse la limite sans lire le reste", async () => {
    let pulls = 0;
    const stream = byteStream(
      [
        new Uint8Array(10_000).fill(0x61),
        new Uint8Array(10_000).fill(0x62),
        new Uint8Array(10_000).fill(0x63),
      ],
      () => {
        pulls += 1;
      }
    );

    const result = await readBodyWithLimit(stream, WEB_SEARCH_BODY_MAX_BYTES);

    expect(result).toEqual({ ok: false, reason: "too_large" });
    // Seuls les deux premiers morceaux ont été tirés : le troisième n'est
    // jamais lu ni conservé.
    expect(pulls).toBeLessThanOrEqual(2);
  });

  it("lit et décode un corps sous la limite", async () => {
    const payload = JSON.stringify({ query: "météo à Paris" });
    const stream = byteStream([
      decoder.encode(payload.slice(0, 7)),
      decoder.encode(payload.slice(7)),
    ]);

    const result = await readBodyWithLimit(stream, WEB_SEARCH_BODY_MAX_BYTES);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(JSON.parse(result.text)).toEqual({ query: "météo à Paris" });
    }
  });

  it("accepte un corps exactement à la limite", async () => {
    const result = await readBodyWithLimit(
      byteStream([new Uint8Array(WEB_SEARCH_BODY_MAX_BYTES).fill(0x20)]),
      WEB_SEARCH_BODY_MAX_BYTES
    );
    expect(result.ok).toBe(true);
  });

  it("traite un flux absent comme un corps vide", async () => {
    expect(await readBodyWithLimit(null, 10)).toEqual({ ok: true, text: "" });
  });
});

describe("POST /v1/web/search — corps chunked", () => {
  it("rejette en 413 un corps chunked sans Content-Length", async () => {
    const app = new Hono();
    registerWebRoutes(app as never);

    // `fetch` reçoit directement la Request : aucune perte de l'option
    // `duplex`, nécessaire pour un corps en flux sous Node.
    const request = new Request("http://localhost/v1/web/search", {
      body: byteStream([
        new Uint8Array(12_000).fill(0x61),
        new Uint8Array(12_000).fill(0x62),
      ]),
      duplex: "half",
      headers: { "content-type": "application/json" },
      method: "POST",
    } as RequestInit & { duplex: "half" });
    const res = await app.fetch(request);

    expect(res.status).toBe(413);
    await expect(res.json()).resolves.toEqual({
      error: "Corps de requête trop volumineux.",
    });
  });
});
