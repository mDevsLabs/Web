import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  blacklistSessionToken,
  revokeAllUserSessions,
} from "@/lib/vibe/server/api/backend/config";

// BUG-L31 : une panne de révocation ne doit jamais être avalée. `token_version`
// est l'autorité : sans son incrément, tous les jetons restent valides.

const ORIGINAL_DATABASE_URL = process.env.DATABASE_URL;

let errorSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  delete process.env.DATABASE_URL;
  errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  errorSpy.mockRestore();
  if (ORIGINAL_DATABASE_URL === undefined) {
    delete process.env.DATABASE_URL;
  } else {
    process.env.DATABASE_URL = ORIGINAL_DATABASE_URL;
  }
});

describe("révocation — échec non silencieux", () => {
  it("remonte l'échec de l'incrément de token_version et le journalise", async () => {
    await expect(revokeAllUserSessions("user-1")).rejects.toThrow(
      /Révocation de toutes les sessions impossible/
    );

    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining("token_version"),
      expect.objectContaining({ message: expect.any(String) })
    );
  });

  it("journalise l'échec d'une autorité de liste noire sans masquer l'autre", async () => {
    // Le stub SQLite réussit, PostgreSQL est absent : la révocation est
    // enregistrée par une autorité, l'échec de l'autre est tracé.
    await expect(blacklistSessionToken("jwt-de-test")).resolves.toBeUndefined();

    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining("PostgreSQL"),
      expect.objectContaining({ message: expect.any(String) })
    );
  });
});
