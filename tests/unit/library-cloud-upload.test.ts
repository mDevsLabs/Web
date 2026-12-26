import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { decideCloudUpload } from "@/lib/storage/cloud-upload-policy";

const {
  deleteUserCloudFileMock,
  getMaiSessionTokenMock,
  getMaiUserMock,
  getUserCloudFilesMock,
  getUserCloudStorageMock,
  renameUserCloudFileMock,
  uploadUserCloudFileMock,
} = vi.hoisted(() => ({
  deleteUserCloudFileMock: vi.fn(),
  getMaiSessionTokenMock: vi.fn(),
  getMaiUserMock: vi.fn(),
  getUserCloudFilesMock: vi.fn(),
  getUserCloudStorageMock: vi.fn(),
  renameUserCloudFileMock: vi.fn(),
  uploadUserCloudFileMock: vi.fn(),
}));

vi.mock("@/lib/db/users", () => ({
  getPersistedTier: async () => ({
    ok: true as const,
    tier: "free" as const,
  }),
}));

vi.mock("@/lib/auth/session", () => ({
  getMaiSessionToken: () => getMaiSessionTokenMock(),
  getMaiUser: (...args: unknown[]) => getMaiUserMock(...args),
}));

vi.mock("@/lib/db/queries/storage", () => ({
  deleteUserCloudFile: (...args: unknown[]) => deleteUserCloudFileMock(...args),
  getUserCloudFiles: (...args: unknown[]) => getUserCloudFilesMock(...args),
  getUserCloudStorage: (...args: unknown[]) => getUserCloudStorageMock(...args),
  renameUserCloudFile: (...args: unknown[]) => renameUserCloudFileMock(...args),
  uploadUserCloudFile: (...args: unknown[]) => uploadUserCloudFileMock(...args),
}));

import { POST as libraryPost } from "@/app/(chat)/api/library/route";
import { syncUploadedImageToLibrary } from "@/lib/files/library-sync";

const PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02,
]);
const HTML = new TextEncoder().encode(
  "<!DOCTYPE html><script>alert(1)</script>"
);
const SVG = new TextEncoder().encode('<svg onload="alert(1)"></svg>');

describe("Politique d'import Bibliothèque (decideCloudUpload)", () => {
  it("accepte images, documents, code et archives sans passer par l'API externe", () => {
    expect(
      decideCloudUpload({
        bytes: PNG,
        declaredType: "image/png",
        filename: "photo.png",
      })
    ).toEqual({
      contentType: "image/png",
      disposition: "inline",
      ok: true,
    });

    expect(
      decideCloudUpload({
        bytes: new TextEncoder().encode("# Titre"),
        declaredType: "",
        filename: "notes.md",
      })
    ).toEqual({
      contentType: "text/markdown",
      disposition: "attachment",
      ok: true,
    });

    expect(
      decideCloudUpload({
        bytes: new TextEncoder().encode("export const x = 1;"),
        declaredType: "video/mp2t",
        filename: "index.ts",
      })
    ).toEqual({
      contentType: "text/plain",
      disposition: "attachment",
      ok: true,
    });

    expect(
      decideCloudUpload({
        bytes: new Uint8Array([0x50, 0x4b, 0x03, 0x04]),
        declaredType: "application/zip",
        filename: "archive.zip",
      })
    ).toEqual({
      contentType: "application/zip",
      disposition: "attachment",
      ok: true,
    });
  });

  it("refuse toujours HTML, SVG, scripts actifs et fausses images", () => {
    expect(
      decideCloudUpload({
        bytes: HTML,
        declaredType: "text/html",
        filename: "page.html",
      }).ok
    ).toBe(false);
    expect(
      decideCloudUpload({
        bytes: SVG,
        declaredType: "image/svg+xml",
        filename: "vector.svg",
      }).ok
    ).toBe(false);
    expect(
      decideCloudUpload({
        bytes: new TextEncoder().encode("alert(1)"),
        declaredType: "text/javascript",
        filename: "app.js",
      }).ok
    ).toBe(false);
    expect(
      decideCloudUpload({
        bytes: HTML,
        declaredType: "image/png",
        filename: "piege.png",
      }).ok
    ).toBe(false);
  });
});

describe("Routes Bibliothèque directes sans appel API externe", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getMaiSessionTokenMock.mockResolvedValue("session-token");
    getMaiUserMock.mockResolvedValue({
      email: "user@example.com",
      id: "42",
      tier: "Pro",
    });
  });

  it("POST /api/library téléverse directement sans appeler upstreamForm", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    try {
      uploadUserCloudFileMock.mockResolvedValue({
        data: {
          file: {
            filename: "abc.png",
            id: "f-1",
            mime_type: "image/png",
            original_name: "photo.png",
            size_bytes: PNG.byteLength,
            uploaded_at: "2026-12-06T15:00:00.000Z",
            url: "https://s3.z1storage.com/mai-storage-1/cloud/42/abc.png",
          },
          percent_used: 0.01,
          storage: {
            bytes_limit: 40_000_000_000,
            bytes_used: PNG.byteLength,
            files_count: 1,
            over_limit: false,
            percent_used: 0.01,
            tier: "Pro",
          },
          success: true,
        },
        ok: true,
        status: 200,
      });

      const form = new FormData();
      form.append(
        "file",
        new File([PNG as unknown as BlobPart], "photo.png", {
          type: "image/png",
        })
      );
      const req = new NextRequest("https://mai.test/api/library", {
        body: form,
        method: "POST",
      });

      const res = await libraryPost(req);
      expect(res.status).toBe(200);
      const json = (await res.json()) as {
        file: { id: string; url: string };
        success: boolean;
      };
      expect(json.success).toBe(true);
      expect(json.file.id).toBe("f-1");
      expect(uploadUserCloudFileMock).toHaveBeenCalledTimes(1);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("syncUploadedImageToLibrary persiste directement et propage quota_exceeded", async () => {
    uploadUserCloudFileMock.mockResolvedValueOnce({
      data: {
        file: {
          filename: "img.png",
          id: "cloud-1",
          mime_type: "image/png",
          original_name: "img.png",
          size_bytes: PNG.byteLength,
          uploaded_at: "2026-12-06T15:00:00.000Z",
          url: "https://s3.z1storage.com/mai-storage-1/cloud/42/img.png",
        },
        percent_used: 0.01,
        storage: {
          bytes_limit: 40_000_000_000,
          bytes_used: PNG.byteLength,
          files_count: 1,
          over_limit: false,
          percent_used: 0.01,
          tier: "Pro",
        },
        success: true,
      },
      ok: true,
      status: 200,
    });

    const okResult = await syncUploadedImageToLibrary({
      buffer: PNG.buffer,
      contentType: "image/png",
      filename: "img.png",
      size: PNG.byteLength,
    });
    expect(okResult).toEqual({
      fileId: "cloud-1",
      saved: true,
      url: "https://s3.z1storage.com/mai-storage-1/cloud/42/img.png",
    });

    uploadUserCloudFileMock.mockResolvedValueOnce({
      ok: false,
      payload: {
        code: "quota_exceeded",
        message: "Le quota de la Bibliothèque est atteint.",
        status: 409,
      },
    });
    const fullResult = await syncUploadedImageToLibrary({
      buffer: PNG.buffer,
      contentType: "image/png",
      filename: "img.png",
      size: PNG.byteLength,
    });
    expect(fullResult).toEqual({
      reason: "quota_exceeded",
      saved: false,
    });
  });
});
