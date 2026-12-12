import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { putMock, uploadWithFallbackMock, getStorageNodesMock } = vi.hoisted(
  () => ({
    getStorageNodesMock: vi.fn(),
    putMock: vi.fn(),
    uploadWithFallbackMock: vi.fn(),
  })
);

vi.mock("@vercel/blob", () => ({
  put: (...args: unknown[]) => putMock(...args),
}));

vi.mock("@/lib/vibe/server/api/backend/storage", () => ({
  getStorageNodes: (...args: unknown[]) => getStorageNodesMock(...args),
  selectStorageNode: () => ({ id: 1, bucket: "mai-storage-1" }),
  uploadWithFallback: (...args: unknown[]) => uploadWithFallbackMock(...args),
}));

import { persistGeneratedImage } from "@/lib/images/storage";

const SAMPLE_PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);

describe("persistGeneratedImage", () => {
  const originalBlobToken = process.env.BLOB_READ_WRITE_TOKEN;
  const originalOidcToken = process.env.VERCEL_OIDC_TOKEN;

  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.BLOB_READ_WRITE_TOKEN;
    delete process.env.VERCEL_OIDC_TOKEN;
  });

  afterEach(() => {
    if (originalBlobToken === undefined) {
      delete process.env.BLOB_READ_WRITE_TOKEN;
    } else {
      process.env.BLOB_READ_WRITE_TOKEN = originalBlobToken;
    }
    if (originalOidcToken === undefined) {
      delete process.env.VERCEL_OIDC_TOKEN;
    } else {
      process.env.VERCEL_OIDC_TOKEN = originalOidcToken;
    }
  });

  it("refuse un buffer qui n'est pas une image reconnue (BUG-M26)", async () => {
    getStorageNodesMock.mockReturnValue([]);
    const html = new TextEncoder().encode("<html><script>alert(1)</script>");
    const result = await persistGeneratedImage({
      buffer: html,
      contentType: "image/png",
      userId: "user-1",
    });
    expect(result).toEqual({ ok: false, reason: "invalid_image" });
    expect(putMock).not.toHaveBeenCalled();
    expect(uploadWithFallbackMock).not.toHaveBeenCalled();
  });

  it("renvoie no_storage si ni S3/Z1 ni Vercel Blob ne sont configurés", async () => {
    getStorageNodesMock.mockReturnValue([]);
    const result = await persistGeneratedImage({
      buffer: SAMPLE_PNG,
      contentType: "image/png",
      userId: "user-1",
    });
    expect(result).toEqual({ ok: false, reason: "no_storage" });
    expect(uploadWithFallbackMock).not.toHaveBeenCalled();
    expect(putMock).not.toHaveBeenCalled();
  });

  it("utilise Vercel Blob lorsque aucun nœud S3/Z1 n'est configuré", async () => {
    getStorageNodesMock.mockReturnValue([]);
    process.env.BLOB_READ_WRITE_TOKEN = "vercel_blob_rw_test";
    putMock.mockResolvedValue({
      url: "https://abc.public.blob.vercel-storage.com/generations/user-1/img.png",
    });

    const result = await persistGeneratedImage({
      buffer: SAMPLE_PNG,
      contentType: "image/png",
      userId: "user-1",
    });

    expect(result).toEqual({
      ok: true,
      url: "https://abc.public.blob.vercel-storage.com/generations/user-1/img.png",
    });
    expect(uploadWithFallbackMock).not.toHaveBeenCalled();
    expect(putMock).toHaveBeenCalledTimes(1);
  });

  it("bascule sur Vercel Blob si l'envoi S3/Z1 échoue", async () => {
    getStorageNodesMock.mockReturnValue([{ id: 1, bucket: "mai-storage-1" }]);
    uploadWithFallbackMock.mockResolvedValue({
      error: "HTTP 403",
      success: false,
    });
    process.env.BLOB_READ_WRITE_TOKEN = "vercel_blob_rw_test";
    putMock.mockResolvedValue({
      url: "https://abc.public.blob.vercel-storage.com/generations/user-1/fallback.png",
    });

    const result = await persistGeneratedImage({
      buffer: SAMPLE_PNG,
      contentType: "image/png",
      userId: "user-1",
    });

    expect(result).toEqual({
      ok: true,
      url: "https://abc.public.blob.vercel-storage.com/generations/user-1/fallback.png",
    });
    expect(putMock).toHaveBeenCalledTimes(1);
  });
});
