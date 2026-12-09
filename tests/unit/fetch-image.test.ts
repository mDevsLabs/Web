import { describe, expect, it, vi } from "vitest";

import {
  fetchRemoteImage,
  parseRemoteImageUrl,
  REMOTE_IMAGE_MAX_BYTES,
  sniffImageMime,
} from "@/lib/net/fetch-image";
import type {
  SafeFetchBufferSuccess,
  SafeFetchFailure,
  SafeFetchOptions,
} from "@/lib/web/safe-fetch";

// Garde SSRF : HTTPS strict, hôtes privés interdits, redirections revalidées,
// sniff magic bytes (pas d'extension ni Content-Type seul), taille plafonnée.
//
// Le transport réseau est injecté : ces tests vérifient la politique appliquée
// à `fetchRemoteImage` (codes d'erreur, plafonds, sniff), tandis que
// `tests/unit/ssrf-network.test.ts` couvre la résolution DNS, l'épinglage et la
// revalidation de chaque redirection du client réel.

const PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13,
]);
const SVG_BYTES = new TextEncoder()
  .encode("<svg xmlns='http://www.w3.org/2000/svg'><script/></svg>")
  .slice(0, 32);

function streamResponse(
  body: Uint8Array = PNG_BYTES,
  contentType = "image/png",
  options: { status?: number; truncated?: boolean } = {}
): SafeFetchBufferSuccess {
  const buffer = Buffer.from(body);
  return {
    buffer,
    bytes: buffer.byteLength,
    contentType,
    finalUrl: "https://example.com/a.png",
    ok: true,
    status: options.status ?? 200,
    truncated: options.truncated ?? false,
  };
}

function failedFetch(error: string, status?: number): SafeFetchFailure {
  return { error, ok: false, status };
}

/** Transport factice : aucune connexion réseau dans les tests unitaires. */
function transport(result: SafeFetchBufferSuccess | SafeFetchFailure) {
  return vi.fn(
    async (_url: string, _options: SafeFetchOptions = {}) => result
  );
}

describe("parseRemoteImageUrl (validation statique HTTPS)", () => {
  it("accepte une URL HTTPS publique correctement parsée", () => {
    const result = parseRemoteImageUrl("https://example.com/images/avatar.png");
    expect(result.ok).toBe(true);
  });

  it("refuse HTTP, FTP et tout schéma non HTTPS", () => {
    expect(parseRemoteImageUrl("http://example.com/a.png").ok).toBe(false);
    expect(parseRemoteImageUrl("ftp://example.com/a.png").ok).toBe(false);
    expect(parseRemoteImageUrl("file:///etc/passwd").ok).toBe(false);
  });

  it("refuse localhost, .local, .internal et les littéraux IP", () => {
    expect(parseRemoteImageUrl("https://localhost/a.png").ok).toBe(false);
    expect(parseRemoteImageUrl("https://sub.localhost/a.png").ok).toBe(false);
    expect(parseRemoteImageUrl("https://db.internal/a.png").ok).toBe(false);
    expect(parseRemoteImageUrl("https://127.0.0.1/a.png").ok).toBe(false);
    expect(parseRemoteImageUrl("https://10.0.0.5/a.png").ok).toBe(false);
    expect(
      parseRemoteImageUrl("https://169.254.169.254/latest/meta-data").ok
    ).toBe(false);
    expect(parseRemoteImageUrl("https://[::1]/a.png").ok).toBe(false);
  });

  it("refuse les URL avec identifiants embarqués", () => {
    expect(parseRemoteImageUrl("https://user:pass@example.com/a.png").ok).toBe(
      false
    );
  });

  it("refuse une URL malformée", () => {
    expect(parseRemoteImageUrl("not a url").ok).toBe(false);
  });
});

describe("sniffImageMime (magic bytes, pas de confiance au Content-Type)", () => {
  it("reconnaît PNG, JPEG, GIF et WebP", () => {
    expect(sniffImageMime(PNG_BYTES)).toBe("image/png");
    expect(
      sniffImageMime(
        new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])
      )
    ).toBe("image/jpeg");
    expect(
      sniffImageMime(
        new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0, 0, 0, 0, 0, 0])
      )
    ).toBe("image/gif");
    expect(
      sniffImageMime(
        new Uint8Array([
          0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50,
        ])
      )
    ).toBe("image/webp");
  });

  it("rejette SVG et tout contenu actif ou inconnu", () => {
    expect(sniffImageMime(SVG_BYTES)).toBeNull();
    expect(
      sniffImageMime(new TextEncoder().encode("<html>").slice(0, 12))
    ).toBeNull();
  });

  it("rejette les buffers trop courts", () => {
    expect(sniffImageMime(new Uint8Array(4))).toBeNull();
  });
});

describe("fetchRemoteImage (garde SSRF à l'exécution)", () => {
  it("récupère une image PNG valide et renvoie le MIME sniffé", async () => {
    const fetchBuffer = transport(streamResponse());

    const result = await fetchRemoteImage("https://example.com/a.png", {
      fetchBuffer,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.contentType).toBe("image/png");
    }
    // Le transport reçoit l'URL validée et la politique : HTTPS seul, plafond
    // de taille, 3 redirections, aucun en-tête porteur de secret.
    const call = fetchBuffer.mock.calls[0];
    expect(call?.[0]).toBe("https://example.com/a.png");
    expect(call?.[1]).toMatchObject({
      allowedProtocols: ["https:"],
      maxBytes: REMOTE_IMAGE_MAX_BYTES,
      maxRedirects: 3,
      timeoutMs: 8000,
    });
    expect(call?.[1]?.headers).toEqual({
      Accept: "image/jpeg,image/png,image/webp,image/gif",
    });
  });

  it("transmet le résolveur injecté (résolution DNS obligatoire)", async () => {
    const resolver = vi.fn(async () => ["93.184.216.34"]);
    const fetchBuffer = transport(streamResponse());

    await fetchRemoteImage("https://example.com/a.png", {
      fetchBuffer,
      resolver,
    });

    expect(fetchBuffer.mock.calls[0]?.[1]?.resolver).toBe(resolver);
  });

  it("refuse un SVG servi avec un Content-Type image (arbitre = magic bytes)", async () => {
    const result = await fetchRemoteImage("https://example.com/a.svg", {
      fetchBuffer: transport(streamResponse(SVG_BYTES, "image/svg+xml")),
    });
    expect(!result.ok && result.error.code).toBe("not_an_image");
  });

  it("refuse un SVG déguisé en PNG (magic bytes non conformes)", async () => {
    const result = await fetchRemoteImage("https://example.com/a.png", {
      fetchBuffer: transport(streamResponse(SVG_BYTES, "image/png")),
    });
    expect(!result.ok && result.error.code).toBe("not_an_image");
  });

  it("refuse un Content-Type déclaré non image (text/html)", async () => {
    const result = await fetchRemoteImage("https://example.com/a.png", {
      fetchBuffer: transport(streamResponse(PNG_BYTES, "text/html")),
    });
    expect(!result.ok && result.error.code).toBe("not_an_image");
  });

  it("refuse un contenu dépassant la limite de taille", async () => {
    const result = await fetchRemoteImage("https://example.com/big.png", {
      fetchBuffer: transport(
        streamResponse(PNG_BYTES, "image/png", { truncated: true })
      ),
    });
    expect(!result.ok && result.error.code).toBe("too_large");
  });

  it("revalide chaque redirection : http et hôte privé restent interdits", async () => {
    const httpRedirect = await fetchRemoteImage("https://example.com/a.png", {
      fetchBuffer: transport(
        failedFetch("Redirection vers un protocole non autorisé.", 302)
      ),
    });
    expect(!httpRedirect.ok && httpRedirect.error.code).toBe("invalid_url");

    const ssrfRedirect = await fetchRemoteImage("https://example.com/a.png", {
      fetchBuffer: transport(
        failedFetch(
          "Hôte 127.0.0.1 résolu vers une adresse interdite (loopback).",
          302
        )
      ),
    });
    expect(!ssrfRedirect.ok && ssrfRedirect.error.code).toBe("blocked_host");
  });

  it("borne le nombre de redirections (max 3)", async () => {
    const result = await fetchRemoteImage("https://example.com/a.png", {
      fetchBuffer: transport(failedFetch("Trop de redirections (max 3).", 302)),
    });
    expect(!result.ok && result.error.code).toBe("too_many_redirects");
  });

  it("renvoie timeout sur dépassement et network sur échec de connexion", async () => {
    const timeout = await fetchRemoteImage("https://example.com/a.png", {
      fetchBuffer: transport(failedFetch("Délai dépassé (8000 ms).")),
    });
    expect(!timeout.ok && timeout.error.code).toBe("timeout");

    const network = await fetchRemoteImage("https://example.com/a.png", {
      fetchBuffer: transport(failedFetch("Requête impossible : ECONNREFUSED.")),
    });
    expect(!network.ok && network.error.code).toBe("network");
  });

  it("refuse un statut 404 avec une erreur réseau explicite", async () => {
    const result = await fetchRemoteImage("https://example.com/gone.png", {
      fetchBuffer: transport(failedFetch("HTTP 404", 404)),
    });
    expect(!result.ok && result.error.code).toBe("network");
  });

  it("refuse une URL non HTTPS avant tout appel réseau", async () => {
    const fetchBuffer = transport(streamResponse());

    const result = await fetchRemoteImage("http://example.com/a.png", {
      fetchBuffer,
    });

    expect(!result.ok && result.error.code).toBe("invalid_url");
    expect(fetchBuffer).not.toHaveBeenCalled();
  });
});
