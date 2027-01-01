import { describe, expect, it } from "vitest";
import {
  decidePublicUpload,
  extensionForMimeType,
  sniffMediaFamily,
  sniffRasterImageMime,
} from "../../lib/vibe/server/api/backend/upload-policy";

const PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02,
]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00]);
const HTML = new TextEncoder().encode(
  "<!DOCTYPE html><script>alert(1)</script>"
);
const SVG = new TextEncoder().encode('<svg onload="alert(1)"></svg>');

describe("Uploads publics — types actifs et MIME mensonger", () => {
  it("accepte une vraie image PNG et sert son type détecté", () => {
    expect(
      decidePublicUpload({ bytes: PNG, declaredType: "image/png", mode: "any" })
    ).toEqual({
      contentType: "image/png",
      disposition: "inline",
      ok: true,
    });
    expect(
      decidePublicUpload({
        bytes: PNG,
        declaredType: "image/jpeg",
        mode: "any",
      })
    ).toMatchObject({ contentType: "image/png", ok: true });
  });

  it("refuse text/html et le SVG même déclarés comme images", () => {
    expect(
      decidePublicUpload({
        bytes: HTML,
        declaredType: "text/html",
        mode: "any",
      }).ok
    ).toBe(false);
    expect(
      decidePublicUpload({
        bytes: SVG,
        declaredType: "image/svg+xml",
        mode: "any",
      }).ok
    ).toBe(false);
    // HTML déguisé en image/png : signature absente.
    expect(
      decidePublicUpload({
        bytes: HTML,
        declaredType: "image/png",
        mode: "any",
      }).ok
    ).toBe(false);
    // SVG déguisé en image/jpeg.
    expect(
      decidePublicUpload({
        bytes: SVG,
        declaredType: "image/jpeg",
        mode: "image",
      }).ok
    ).toBe(false);
  });

  it("refuse un type absent si le contenu n'est pas une image reconnue", () => {
    expect(
      decidePublicUpload({ bytes: HTML, declaredType: "", mode: "any" }).ok
    ).toBe(false);
    expect(
      decidePublicUpload({ bytes: PNG, declaredType: "", mode: "any" })
    ).toMatchObject({ contentType: "image/png", ok: true });
  });

  it("sert les documents en pièce jointe (pas de rendu HTML)", () => {
    const pdf = new TextEncoder().encode("%PDF-1.7...");
    expect(
      decidePublicUpload({
        bytes: pdf,
        declaredType: "application/pdf",
        mode: "any",
      })
    ).toEqual({
      contentType: "application/pdf",
      disposition: "attachment",
      ok: true,
    });
    expect(
      decidePublicUpload({
        bytes: new TextEncoder().encode("bonjour"),
        declaredType: "text/plain",
        mode: "any",
      })
    ).toMatchObject({ disposition: "attachment", ok: true });
  });

  it("refuse les scripts et les types inconnus", () => {
    for (const type of [
      "application/javascript",
      "text/javascript",
      "application/xml",
      "application/octet-stream",
      "application/zip",
    ]) {
      expect(
        decidePublicUpload({
          bytes: new Uint8Array([0x50]),
          declaredType: type,
          mode: "any",
        }).ok,
        type
      ).toBe(false);
    }
  });

  it("le mode image refuse un document", () => {
    expect(
      decidePublicUpload({
        bytes: new TextEncoder().encode("%PDF-1.7"),
        declaredType: "application/pdf",
        mode: "image",
      }).ok
    ).toBe(false);
  });

  it("reconnaît les signatures raster sûres", () => {
    expect(sniffRasterImageMime(PNG)).toBe("image/png");
    expect(sniffRasterImageMime(JPEG)).toBe("image/jpeg");
    expect(sniffRasterImageMime(new TextEncoder().encode("GIF89a...."))).toBe(
      "image/gif"
    );
    expect(sniffRasterImageMime(HTML)).toBeNull();
    expect(sniffRasterImageMime(SVG)).toBeNull();
  });
});

describe("Uploads publics — conteneurs audio/vidéo vérifiés par signature", () => {
  const MP4 = new Uint8Array([
    0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d,
  ]);
  const OGG = new TextEncoder().encode("OggS\u0000\u0002\u0000...");
  const WAV = new Uint8Array([
    0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x41, 0x56, 0x45,
  ]);

  it("accepte un conteneur reconnu dont la famille correspond", () => {
    expect(sniffMediaFamily(MP4)).toBe("mp4");
    expect(
      decidePublicUpload({ bytes: MP4, declaredType: "video/mp4", mode: "any" })
    ).toMatchObject({ contentType: "video/mp4", ok: true });
    expect(
      decidePublicUpload({ bytes: OGG, declaredType: "audio/ogg", mode: "any" })
    ).toMatchObject({ contentType: "audio/ogg", ok: true });
    expect(
      decidePublicUpload({ bytes: WAV, declaredType: "audio/wav", mode: "any" })
    ).toMatchObject({ contentType: "audio/wav", ok: true });
  });

  it("refuse un contenu arbitraire déclaré audio ou vidéo", () => {
    // C'était la faille : SAFE_AUDIO_VIDEO_TYPES acceptait la seule
    // déclaration MIME, donc un HTML/JS/exécutable passait en audio/mpeg.
    expect(
      decidePublicUpload({
        bytes: HTML,
        declaredType: "audio/mpeg",
        mode: "any",
      }).ok
    ).toBe(false);
    expect(
      decidePublicUpload({
        bytes: HTML,
        declaredType: "video/mp4",
        mode: "any",
      }).ok
    ).toBe(false);
    expect(
      decidePublicUpload({
        bytes: SVG,
        declaredType: "audio/webm",
        mode: "any",
      }).ok
    ).toBe(false);
  });

  it("refuse une incohérence entre signature et MIME déclaré", () => {
    // Un MP4 annoncé WebM, un WAV annoncé MP4 : la famille ne correspond pas.
    expect(
      decidePublicUpload({
        bytes: MP4,
        declaredType: "audio/webm",
        mode: "any",
      }).ok
    ).toBe(false);
    expect(
      decidePublicUpload({ bytes: WAV, declaredType: "video/mp4", mode: "any" })
        .ok
    ).toBe(false);
  });

  it("dérive l'extension du type validé, jamais du nom fourni", () => {
    expect(extensionForMimeType("image/png")).toBe("png");
    expect(extensionForMimeType("image/jpeg")).toBe("jpg");
    expect(extensionForMimeType("video/mp4")).toBe("mp4");
    expect(extensionForMimeType("audio/ogg")).toBe("ogg");
    // Un type inconnu ne produit jamais `.html` ni `.exe`.
    expect(extensionForMimeType("application/x-msdownload")).toBe("bin");
  });
});
