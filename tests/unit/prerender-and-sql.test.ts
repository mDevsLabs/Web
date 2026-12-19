import { describe, expect, it, vi } from "vitest";
import { rethrowIfPrerenderError } from "@/lib/next/prerender";

describe("rethrowIfPrerenderError — abandon de pré-rendu encapsulé par Neon/Drizzle", () => {
  it("re-lance HANGING_PROMISE_REJECTION imbriqué dans cause -> sourceError", () => {
    const prerenderErr = Object.assign(new Error("During prerendering..."), {
      digest: "HANGING_PROMISE_REJECTION",
    });
    const neonErr = Object.assign(new Error("NeonDbError"), {
      sourceError: prerenderErr,
    });
    const drizzleErr = Object.assign(new Error("Failed query"), {
      cause: neonErr,
    });

    expect(() => rethrowIfPrerenderError(drizzleErr)).toThrow(prerenderErr);
  });

  it("laisse passer une erreur SQL ordinaire sans bloquer le fallback", () => {
    const dbErr = Object.assign(new Error("Failed query"), {
      cause: { code: "42P01", sourceError: new Error("relation missing") },
    });

    expect(() => rethrowIfPrerenderError(dbErr)).not.toThrow();
  });
});

describe("getOrCreateMayChat — paramètres SQL compatibles Neon HTTP", () => {
  it("n'injecte aucune instance Date brute dans db.execute(sql)", async () => {
    vi.resetModules();
    const capturedParams: unknown[] = [];

    vi.doMock("server-only", () => ({}));
    vi.doMock("@/lib/db/queries/connection", () => ({
      dbReady: async () => ({
        execute: async (query: { queryChunks?: unknown[] }) => {
          const walk = (chunks: unknown[]) => {
            for (const c of chunks) {
              if (c instanceof Date) {
                capturedParams.push(c);
              } else if (
                c &&
                typeof c === "object" &&
                "queryChunks" in c &&
                Array.isArray((c as { queryChunks: unknown[] }).queryChunks)
              ) {
                walk((c as { queryChunks: unknown[] }).queryChunks);
              }
            }
          };
          walk(query.queryChunks ?? []);
          return { rows: [] };
        },
        select: () => ({
          from: () => ({
            where: () => ({
              limit: async () => [
                {
                  createdAt: new Date(),
                  id: "00000000-0000-0000-0000-000000000001",
                  lastMessageAt: new Date(),
                  mode: "may",
                  title: "May",
                  userId: "1",
                  visibility: "private",
                },
              ],
            }),
          }),
        }),
      }),
    }));

    const { getOrCreateMayChat } = await import("@/lib/may/thread");
    const created = await getOrCreateMayChat("1");
    expect(created.mode).toBe("may");
    expect(capturedParams).toEqual([]);
  });
});
