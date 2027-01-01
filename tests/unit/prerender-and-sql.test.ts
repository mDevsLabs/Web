import { readFileSync } from "node:fs";
import path from "node:path";
import { isValidElement, type ReactElement, Suspense } from "react";
import { describe, expect, it, vi } from "vitest";
import { rethrowIfPrerenderError } from "@/lib/next/prerender";

function FakeMusicShareClient() {
  return null;
}

describe("app/layout.tsx — frontière Suspense autour de GlobalMusicPlayerBar", () => {
  it("enveloppe GlobalMusicPlayerBar dans <Suspense fallback={null}> pour usePathname()", () => {
    const layout = readFileSync(
      path.join(process.cwd(), "app/layout.tsx"),
      "utf8"
    );
    expect(layout).toMatch(
      /<Suspense\s+fallback=\{null\}>\s*<GlobalMusicPlayerBar\s*\/>\s*<\/Suspense>/
    );
  });
});

describe("app/music/share/[token]/page.tsx — frontière Suspense pour cacheComponents", () => {
  it("isole connection(), params et la lecture DB sous <Suspense> et gère les jetons invalides/absents", async () => {
    vi.resetModules();
    const connectionSpy = vi.fn(async () => undefined);
    const notFoundErr = new Error("NEXT_NOT_FOUND");
    const notFoundSpy = vi.fn(() => {
      throw notFoundErr;
    });
    const fakePlaylist = { id: "pl-1", title: "Mix partagé", tracks: [] };
    const getSharedPlaylistSpy = vi.fn(async (token: string) =>
      token === "AbCdEfGhIjKlMnOpQrSt1234" ? fakePlaylist : null
    );

    vi.doMock("next/server", () => ({ connection: connectionSpy }));
    vi.doMock("next/navigation", () => ({ notFound: notFoundSpy }));
    vi.doMock("@/lib/music/queries", () => ({
      getSharedPlaylistByToken: getSharedPlaylistSpy,
    }));
    vi.doMock("@/components/music/music-share-client", () => ({
      MusicShareClient: FakeMusicShareClient,
    }));

    try {
      const { default: MusicSharePage } = await import(
        "@/app/music/share/[token]/page"
      );
      const validToken = "AbCdEfGhIjKlMnOpQrSt1234";
      const pageElement = await MusicSharePage({
        params: Promise.resolve({ token: validToken }),
      });

      expect(isValidElement(pageElement)).toBe(true);
      expect(pageElement.type).toBe(Suspense);
      expect(connectionSpy).not.toHaveBeenCalled();
      expect(getSharedPlaylistSpy).not.toHaveBeenCalled();

      const innerElement = (
        pageElement as ReactElement<{
          children: ReactElement<{ params: Promise<{ token: string }> }>;
          fallback: unknown;
        }>
      ).props.children;
      expect(isValidElement(innerElement)).toBe(true);
      const renderInner = innerElement.type as (props: {
        params: Promise<{ token: string }>;
      }) => Promise<ReactElement>;

      const rendered = await renderInner({
        params: Promise.resolve({ token: validToken }),
      });
      expect(connectionSpy).toHaveBeenCalledTimes(1);
      expect(getSharedPlaylistSpy).toHaveBeenCalledWith(validToken);
      expect(rendered.type).toBe(FakeMusicShareClient);
      expect(rendered.props).toEqual({
        playlist: fakePlaylist,
        shareToken: validToken,
      });

      await expect(
        renderInner({ params: Promise.resolve({ token: "court" }) })
      ).rejects.toBe(notFoundErr);
      expect(getSharedPlaylistSpy).toHaveBeenCalledTimes(1);

      await expect(
        renderInner({
          params: Promise.resolve({ token: "ZyXwVuTsRqPoNmLkJiHg5678" }),
        })
      ).rejects.toBe(notFoundErr);
      expect(getSharedPlaylistSpy).toHaveBeenCalledTimes(2);
    } finally {
      vi.doUnmock("next/server");
      vi.doUnmock("next/navigation");
      vi.doUnmock("@/lib/music/queries");
      vi.doUnmock("@/components/music/music-share-client");
    }
  });
});

describe("GET /api/forms — propagation des rejets de pré-rendu Next.js", () => {
  it("re-lance HANGING_PROMISE_REJECTION sans journaliser ni retourner 500", async () => {
    vi.resetModules();
    const prerenderErr = Object.assign(
      new Error("During prerendering, `io()` rejects"),
      { digest: "HANGING_PROMISE_REJECTION" }
    );
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    vi.doMock("@/lib/auth/session", () => ({
      getMaiUser: async () => {
        throw prerenderErr;
      },
    }));
    vi.doMock("@/lib/forms/queries", () => ({
      getActiveForms: async () => [],
    }));

    try {
      const { GET } = await import("@/app/(chat)/api/forms/route");
      await expect(GET()).rejects.toBe(prerenderErr);
      expect(consoleErrorSpy).not.toHaveBeenCalled();
    } finally {
      consoleErrorSpy.mockRestore();
      vi.doUnmock("@/lib/auth/session");
      vi.doUnmock("@/lib/forms/queries");
    }
  });

  it("retourne une erreur 500 normalisée pour une panne ordinaire", async () => {
    vi.resetModules();
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    vi.doMock("@/lib/auth/session", () => ({
      getMaiUser: async () => {
        throw new Error("db_unavailable");
      },
    }));
    vi.doMock("@/lib/forms/queries", () => ({
      getActiveForms: async () => [],
    }));

    try {
      const { GET } = await import("@/app/(chat)/api/forms/route");
      const response = await GET();
      expect(response.status).toBe(500);
      expect(consoleErrorSpy).toHaveBeenCalledOnce();
    } finally {
      consoleErrorSpy.mockRestore();
      vi.doUnmock("@/lib/auth/session");
      vi.doUnmock("@/lib/forms/queries");
    }
  });
});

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
