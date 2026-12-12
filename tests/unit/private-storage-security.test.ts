import { describe, expect, it, vi } from "vitest";
import { inspectSupportFile } from "@/app/(chat)/site/actions/support-utils";
import {
  buildPrivateFileDownloadUrl,
  buildSupportAttachmentDownloadUrl,
  resolveDownloadContentType,
  resolveDownloadDisposition,
} from "@/lib/storage/private-urls";

const PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);
const PDF = new TextEncoder().encode("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n");
const HTML = new TextEncoder().encode(
  "<!DOCTYPE html><html><script>alert(1)</script></html>"
);
const SVG = new TextEncoder().encode('<svg onload="alert(1)"></svg>');
const TEXT = new TextEncoder().encode("Bonjour, ceci est un fichier texte.");

describe("BUG-M10 — URL privées et type servi", () => {
  it("encode les identifiants et n'expose jamais l'URL de stockage", () => {
    expect(buildPrivateFileDownloadUrl("id/avec espaces")).toBe(
      "/api/storage/private?fileId=id%2Favec%20espaces"
    );
    expect(buildSupportAttachmentDownloadUrl("abc")).toBe(
      "/api/storage/private?attachmentId=abc"
    );
  });

  it("rétrograde un type inconnu ou actif en application/octet-stream", () => {
    expect(resolveDownloadContentType("image/png")).toBe("image/png");
    expect(resolveDownloadContentType("application/pdf")).toBe(
      "application/pdf"
    );
    expect(resolveDownloadContentType("text/html")).toBe(
      "application/octet-stream"
    );
    expect(resolveDownloadContentType("image/svg+xml")).toBe(
      "application/octet-stream"
    );
    expect(resolveDownloadContentType(null)).toBe("application/octet-stream");
  });

  it("sert les images en ligne et tout le reste en pièce jointe", () => {
    expect(resolveDownloadDisposition("image/webp", "photo.webp")).toBe(
      'inline; filename="photo.webp"'
    );
    expect(resolveDownloadDisposition("application/pdf", "doc.pdf")).toBe(
      'attachment; filename="doc.pdf"'
    );
    expect(resolveDownloadDisposition("application/octet-stream", "../x")).toBe(
      'attachment; filename=".._x"'
    );
  });
});

describe("BUG-M11 — inspection binaire des uploads support", () => {
  it("accepte un PNG authentique et sert le type détecté", () => {
    const result = inspectSupportFile({
      bytes: PNG,
      declaredType: "image/png",
      fileName: "photo.png",
    });
    expect(result).toEqual({
      contentType: "image/png",
      disposition: "inline",
      ok: true,
    });
  });

  it("accepte un PDF authentique en pièce jointe", () => {
    const result = inspectSupportFile({
      bytes: PDF,
      declaredType: "application/pdf",
      fileName: "facture.pdf",
    });
    expect(result).toEqual({
      contentType: "application/pdf",
      disposition: "attachment",
      ok: true,
    });
  });

  it("refuse un HTML déguisé en PNG", () => {
    const result = inspectSupportFile({
      bytes: HTML,
      declaredType: "image/png",
      fileName: "piege.png",
    });
    expect(result.ok).toBe(false);
  });

  it("refuse un SVG même déclaré image", () => {
    const result = inspectSupportFile({
      bytes: SVG,
      declaredType: "image/svg+xml",
      fileName: "vector.svg",
    });
    expect(result.ok).toBe(false);
  });

  it("accepte un texte UTF-8 et refuse un texte contenant un octet NUL", () => {
    expect(
      inspectSupportFile({
        bytes: TEXT,
        declaredType: "text/plain",
        fileName: "notes.txt",
      })
    ).toEqual({
      contentType: "text/plain",
      disposition: "attachment",
      ok: true,
    });

    const withNull = new Uint8Array([...TEXT, 0x00, 0x01]);
    expect(
      inspectSupportFile({
        bytes: withNull,
        declaredType: "text/plain",
        fileName: "binaire.txt",
      }).ok
    ).toBe(false);
  });

  it("refuse un contenu binaire inconnu", () => {
    const unknown = new Uint8Array([0x00, 0x01, 0x02, 0x03, 0x04, 0x05]);
    expect(
      inspectSupportFile({
        bytes: unknown,
        declaredType: "application/octet-stream",
        fileName: "blob.bin",
      }).ok
    ).toBe(false);
  });
});

describe("BUG-M11 — aucune ACL publique par défaut", () => {
  it("ne pose pas x-amz-acl quand l'appelant n'en demande pas", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response("", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    process.env.S3_ACCESS_KEY_ID = "ak-test";
    process.env.S3_SECRET_ACCESS_KEY = "sk-test";
    process.env.S3_BUCKET_1 = "mai-storage-1";
    try {
      const { uploadWithFallback } = await import(
        "@/lib/vibe/server/api/backend/storage"
      );
      const result = await uploadWithFallback(
        {
          accessKeyId: "ak-test",
          bucket: "mai-storage-1",
          endpoint: "https://s3.z1storage.com",
          id: 1,
          publicUrl: "https://s3.z1storage.com/mai-storage-1",
          region: "auto",
          secretAccessKey: "sk-test",
        },
        "support/pending/user/doc.pdf",
        new Uint8Array([1, 2, 3]),
        {
          contentDisposition: "attachment",
          contentType: "application/pdf",
        }
      );
      expect(result.success).toBe(true);
      const init = fetchMock.mock.calls[0][1] as RequestInit;
      expect(new Headers(init.headers).get("x-amz-acl")).toBeNull();
    } finally {
      vi.unstubAllGlobals();
      delete process.env.S3_ACCESS_KEY_ID;
      delete process.env.S3_SECRET_ACCESS_KEY;
      delete process.env.S3_BUCKET_1;
    }
  });
});
