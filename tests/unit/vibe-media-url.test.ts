import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MediaCarousel } from "@/components/vibe/feed/MediaCarousel";
import {
  isAllowedVibeMediaUrl,
  resolveVibeMediaHosts,
  VIBE_MEDIA_DEFAULT_HOSTS,
} from "@/lib/vibe/media-url";

// BUG-L03 : une URL de `media_assets` devient un `src` chez tous les lecteurs.
// Elle doit pointer vers notre stockage, jamais vers un hôte tiers ni un
// `data:`/`javascript:`.

const HOSTS = resolveVibeMediaHosts("cdn.vibe.test, https://media.example.org");

describe("Validation des URLs média Vibe (BUG-L03)", () => {
  it("accepte le stockage S3/R2 et le CDN configuré", () => {
    expect(isAllowedVibeMediaUrl("https://s3.z1storage.com/a/photo.jpg")).toBe(
      true
    );
    expect(isAllowedVibeMediaUrl("https://bucket.r2.dev/photo.webp")).toBe(
      true
    );
    // Les hôtes CDN viennent de la configuration : la liste résolue est
    // transmise explicitement (la variable d'environnement du build n'est pas
    // posée dans les tests).
    expect(
      isAllowedVibeMediaUrl("https://cdn.vibe.test/video.mp4", HOSTS)
    ).toBe(true);
    expect(
      isAllowedVibeMediaUrl("https://media.example.org/a.png?cache=1", HOSTS)
    ).toBe(true);
    // Chemin relatif à l'origine.
    expect(isAllowedVibeMediaUrl("/uploads/a.webp")).toBe(true);
  });

  it("refuse data:, javascript:, http: et les hôtes inconnus", () => {
    expect(isAllowedVibeMediaUrl("data:image/svg+xml;base64,PHN2Zz4=")).toBe(
      false
    );
    expect(isAllowedVibeMediaUrl("javascript:alert(1)")).toBe(false);
    expect(isAllowedVibeMediaUrl("http://s3.z1storage.com/a.jpg")).toBe(false);
    expect(isAllowedVibeMediaUrl("https://attaquant.example/pixel.gif")).toBe(
      false
    );
    // Protocol-relative : sort du domaine sans schéma explicite.
    expect(isAllowedVibeMediaUrl("//attaquant.example/a.jpg")).toBe(false);
  });

  it("refuse les SVG, les identifiants et les ports non standard", () => {
    expect(isAllowedVibeMediaUrl("https://s3.z1storage.com/actif.svg")).toBe(
      false
    );
    expect(
      isAllowedVibeMediaUrl("https://s3.z1storage.com/actif.SVG?x=1")
    ).toBe(false);
    expect(
      isAllowedVibeMediaUrl("https://user:pass@s3.z1storage.com/a.jpg")
    ).toBe(false);
    expect(isAllowedVibeMediaUrl("https://s3.z1storage.com:8443/a.jpg")).toBe(
      false
    );
  });

  it("ne rend jamais une URL non autorisée dans le carrousel", () => {
    const html = renderToStaticMarkup(
      React.createElement(MediaCarousel, {
        images: [
          { alt_text: "trace", url: "https://attaquant.example/pixel.gif" },
          { alt_text: "saine", url: "https://s3.z1storage.com/a/photo.jpg" },
        ],
        onOpen: () => undefined,
      })
    );

    expect(html).toContain("https://s3.z1storage.com/a/photo.jpg");
    expect(html).not.toContain("attaquant.example");
  });

  it("ne rend rien quand aucun média n'est autorisé", () => {
    const html = renderToStaticMarkup(
      React.createElement(MediaCarousel, {
        images: [{ url: "data:image/svg+xml;base64,PHN2Zz4=" }],
        onOpen: () => undefined,
      })
    );
    expect(html).toBe("");
  });

  it("garde des valeurs par défaut explicites et ne les perd pas", () => {
    expect(HOSTS).toEqual(
      expect.arrayContaining([...VIBE_MEDIA_DEFAULT_HOSTS])
    );
    expect(HOSTS).toContain("cdn.vibe.test");
    expect(HOSTS).toContain("media.example.org");
  });
});
