import { deflateSync, gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";

import { readBoundedBody, readBoundedJson } from "@/lib/api/bounded-body";

describe("readBoundedBody", () => {
  it("lit un corps JSON brut sans compression", async () => {
    const payload = JSON.stringify({ message: "Salut", model: "mai-2.5-opal" });
    const req = new Request(
      "https://example.test/api/code/v1/chat/completions",
      {
        body: payload,
        headers: { "content-type": "application/json" },
        method: "POST",
      }
    );

    const result = await readBoundedBody(req, 1024);
    expect(result).toEqual({ ok: true, text: payload });
  });

  it("décompresse un corps JSON encodé en gzip", async () => {
    const payload = JSON.stringify({ message: "Salut", tokens: 42 });
    const compressed = gzipSync(Buffer.from(payload, "utf-8"));
    const req = new Request(
      "https://example.test/api/code/v1/chat/completions",
      {
        body: compressed,
        headers: {
          "content-encoding": "gzip",
          "content-type": "application/json",
        },
        method: "POST",
      }
    );

    const result = await readBoundedBody(req, 1024);
    expect(result).toEqual({ ok: true, text: payload });
  });

  it("décompresse un corps JSON encodé en deflate", async () => {
    const payload = JSON.stringify({ ok: true, prompt: "Bonjour" });
    const compressed = deflateSync(Buffer.from(payload, "utf-8"));
    const req = new Request(
      "https://example.test/api/code/v1/chat/completions",
      {
        body: compressed,
        headers: {
          "content-encoding": "deflate",
          "content-type": "application/json",
        },
        method: "POST",
      }
    );

    const result = await readBoundedBody(req, 1024);
    expect(result).toEqual({ ok: true, text: payload });
  });

  it("rejette un corps gzip qui dépasse maxBytes après décompression", async () => {
    const repetitive = JSON.stringify({ padding: "a".repeat(8192) });
    const compressed = gzipSync(Buffer.from(repetitive, "utf-8"));
    expect(compressed.byteLength).toBeLessThan(256);

    const req = new Request(
      "https://example.test/api/code/v1/chat/completions",
      {
        body: compressed,
        headers: {
          "content-encoding": "gzip",
          "content-type": "application/json",
        },
        method: "POST",
      }
    );

    const result = await readBoundedBody(req, 512);
    expect(result).toEqual({ ok: false, reason: "too_large" });
  });

  it("renvoie read_error sur un flux gzip corrompu ou un encodage inconnu", async () => {
    const corrupt = new Request(
      "https://example.test/api/code/v1/chat/completions",
      {
        body: new Uint8Array([1, 2, 3, 4]),
        headers: { "content-encoding": "gzip" },
        method: "POST",
      }
    );
    expect(await readBoundedBody(corrupt, 1024)).toEqual({
      ok: false,
      reason: "read_error",
    });

    const unsupported = new Request(
      "https://example.test/api/code/v1/chat/completions",
      {
        body: "hello",
        headers: { "content-encoding": "zstd" },
        method: "POST",
      }
    );
    expect(await readBoundedBody(unsupported, 1024)).toEqual({
      ok: false,
      reason: "read_error",
    });
  });

  it("rejette une séquence d'octets UTF-8 invalide en mode strict", async () => {
    const invalidUtf8 = new Uint8Array([0x7b, 0x22, 0xc3, 0x28, 0x22, 0x7d]);
    const req = new Request(
      "https://example.test/api/code/v1/chat/completions",
      {
        body: invalidUtf8,
        headers: { "content-type": "application/json" },
        method: "POST",
      }
    );
    expect(await readBoundedBody(req, 1024)).toEqual({
      ok: false,
      reason: "read_error",
    });

    const jsonReq = new Request(
      "https://example.test/api/code/v1/chat/completions",
      {
        body: new Uint8Array([0xff, 0xfe]),
        headers: { "content-type": "application/json" },
        method: "POST",
      }
    );
    expect(await readBoundedJson(jsonReq, 1024)).toEqual({
      ok: false,
      reason: "read_error",
    });
  });

  it("accepte les caractères UTF-8 valides (accents français)", async () => {
    const payload = JSON.stringify({ message: "Été à Québec — déjà prêt" });
    const req = new Request(
      "https://example.test/api/code/v1/chat/completions",
      {
        body: new TextEncoder().encode(payload),
        headers: { "content-type": "application/json" },
        method: "POST",
      }
    );
    expect(await readBoundedBody(req, 1024)).toEqual({
      ok: true,
      text: payload,
    });
  });
});
