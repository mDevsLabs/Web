import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getStorageNodes,
  type StorageNode,
  uploadWithFallback,
} from "@/lib/vibe/server/api/backend/storage";

describe("S3 / Z1 uploadWithFallback — Content-Length explicite", () => {
  const savedEnv = { ...process.env };
  const fetchMock = vi.fn();

  const primaryNode: StorageNode = {
    accessKeyId: "ak-test",
    bucket: "mai-storage-1",
    endpoint: "https://s3.z1storage.com",
    id: 1,
    publicUrl: "https://s3.z1storage.com/mai-storage-1",
    region: "auto",
    secretAccessKey: "sk-test",
  };

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
    process.env.S3_ACCESS_KEY_ID = "ak-test";
    process.env.S3_SECRET_ACCESS_KEY = "sk-test";
    process.env.S3_BUCKET_1 = "mai-storage-1";
    process.env.S3_BUCKET_2 = "mai-storage-2";
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    process.env = { ...savedEnv };
  });

  it("envoie Content-Length explicite et un corps binaire brut (jamais chunked sans longueur)", async () => {
    fetchMock.mockResolvedValue(new Response("", { status: 200 }));
    const payload = new Uint8Array([1, 2, 3, 4, 5, 6, 7]);

    const res = await uploadWithFallback(
      primaryNode,
      "generations/u1/img.png",
      payload,
      {
        acl: "public-read",
        contentDisposition: "inline",
        contentType: "image/png",
      }
    );

    expect(res.success).toBe(true);
    expect(res.publicUrl).toBe(
      "https://s3.z1storage.com/mai-storage-1/generations/u1/img.png"
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(typeof url).toBe("string");
    expect(url).toBe(
      "https://s3.z1storage.com/mai-storage-1/generations/u1/img.png"
    );
    expect(init.method).toBe("PUT");
    expect(init.body).toBeInstanceOf(Uint8Array);
    expect((init.body as Uint8Array).byteLength).toBe(7);

    const headers = new Headers(init.headers);
    expect(headers.get("content-length")).toBe("7");
    expect(headers.get("content-type")).toBe("image/png");
    expect(headers.get("content-disposition")).toBe("inline");
    expect(headers.get("x-amz-acl")).toBe("public-read");
    expect(headers.get("authorization")).toContain("AWS4-HMAC-SHA256");
  });

  it("calcule Content-Length pour ArrayBuffer et bascule sur le bucket suivant en cas d'échec", async () => {
    fetchMock
      .mockResolvedValueOnce(
        new Response("<Error><Code>MissingContentLength</Code></Error>", {
          status: 411,
        })
      )
      .mockResolvedValueOnce(new Response("", { status: 200 }));

    const ab = new Uint8Array([10, 20, 30, 40]).buffer;
    const res = await uploadWithFallback(primaryNode, "cloud/u1/doc.pdf", ab, {
      acl: "public-read",
      contentDisposition: "attachment",
      contentType: "application/pdf",
    });

    expect(res.success).toBe(true);
    expect(res.activeNode.bucket).toBe("mai-storage-2");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const secondHeaders = new Headers(
      (fetchMock.mock.calls[1] as [string, RequestInit])[1].headers
    );
    expect(secondHeaders.get("content-length")).toBe("4");
  });

  it("n'envoie aucune ACL publique quand l'appelant n'en demande pas", async () => {
    fetchMock.mockResolvedValue(new Response("", { status: 200 }));

    const res = await uploadWithFallback(
      primaryNode,
      "cloud/u1/doc.pdf",
      new Uint8Array([1, 2, 3]),
      { contentType: "application/pdf" }
    );

    expect(res.success).toBe(true);
    const headers = new Headers(
      (fetchMock.mock.calls[0] as [string, RequestInit])[1].headers
    );
    // Défaut privé : seul un `acl` explicite doit poser l'en-tête.
    expect(headers.get("x-amz-acl")).toBeNull();
  });

  it("n'invente pas les buckets 6..10 lorsque seuls 5 buckets sont configurés", () => {
    process.env.S3_BUCKET_1 = "mai-storage-1";
    process.env.S3_BUCKET_2 = "john-smith";
    process.env.S3_BUCKET_3 = "mathilde";
    process.env.S3_BUCKET_4 = "mai-storage-4";
    process.env.S3_BUCKET_5 = "mai-storage-5";
    delete process.env.S3_BUCKET_6;
    delete process.env.S3_BUCKET_7;
    delete process.env.S3_BUCKET_8;
    delete process.env.S3_BUCKET_9;
    delete process.env.S3_BUCKET_10;
    delete process.env.Z1_FALLBACK_BUCKETS;
    delete process.env.S3_FALLBACK_BUCKETS;

    const nodes = getStorageNodes();
    expect(nodes.map((n) => n.bucket)).toEqual([
      "mai-storage-1",
      "john-smith",
      "mathilde",
      "mai-storage-4",
      "mai-storage-5",
    ]);
  });
});
