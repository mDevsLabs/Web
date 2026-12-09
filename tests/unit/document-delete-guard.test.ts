// BUG-L12 — `DELETE /api/document` doit être fail-closed : un document absent
// vaut 404 (jamais « probablement le mien ») et un document d'autrui vaut 403
// SANS exécuter la suppression.
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { requireUser } = vi.hoisted(() => ({ requireUser: vi.fn() }));
vi.mock("@/lib/auth/require-user", () => ({ requireUser }));

const { getDocumentsById, deleteDocumentsByIdAfterTimestamp } = vi.hoisted(
  () => ({
    deleteDocumentsByIdAfterTimestamp: vi.fn(),
    getDocumentsById: vi.fn(),
  })
);
vi.mock("@/lib/db/queries", () => ({
  deleteDocumentsByIdAfterTimestamp,
  getDocumentsById,
  saveDocument: vi.fn(),
  updateDocumentContent: vi.fn(),
}));

import { DELETE } from "@/app/(chat)/api/document/route";

function deleteRequest(id = "doc-1", timestamp = "2026-01-01T00:00:00.000Z") {
  return new Request(
    `https://m-ai.fr/api/document?id=${id}&timestamp=${encodeURIComponent(timestamp)}`,
    { method: "DELETE" }
  );
}

describe("DELETE /api/document — garde fail-closed", () => {
  beforeEach(() => {
    requireUser.mockReset();
    getDocumentsById.mockReset();
    deleteDocumentsByIdAfterTimestamp.mockReset();
    requireUser.mockResolvedValue({
      user: {
        email: "owner@example.com",
        id: "u-1",
        tier: "Free",
        username: "owner",
      },
      userId: "u-1",
    });
  });

  it("renvoie 404 quand le document n'existe pas, sans supprimer", async () => {
    getDocumentsById.mockResolvedValue([]);

    const response = await DELETE(deleteRequest());

    expect(response.status).toBe(404);
    expect(deleteDocumentsByIdAfterTimestamp).not.toHaveBeenCalled();
  });

  it("renvoie 403 pour le document d'un autre utilisateur, sans supprimer", async () => {
    getDocumentsById.mockResolvedValue([
      { content: "", id: "doc-1", userId: "u-2" },
    ]);

    const response = await DELETE(deleteRequest());

    expect(response.status).toBe(403);
    expect(deleteDocumentsByIdAfterTimestamp).not.toHaveBeenCalled();
  });

  it("supprime en transmettant le prédicat de propriété au SQL", async () => {
    getDocumentsById.mockResolvedValue([
      { content: "", id: "doc-1", userId: "u-1" },
    ]);
    deleteDocumentsByIdAfterTimestamp.mockResolvedValue([{ id: "doc-1" }]);

    const response = await DELETE(deleteRequest());

    expect(response.status).toBe(200);
    expect(deleteDocumentsByIdAfterTimestamp).toHaveBeenCalledWith(
      expect.objectContaining({ id: "doc-1", userId: "u-1" })
    );
  });

  it("refuse une identité héritée (e-mail) quand le mode legacy est désactivé", async () => {
    getDocumentsById.mockResolvedValue([
      { content: "", id: "doc-1", userId: "owner@example.com" },
    ]);

    const response = await DELETE(deleteRequest());

    expect(response.status).toBe(403);
    expect(deleteDocumentsByIdAfterTimestamp).not.toHaveBeenCalled();
  });
});
