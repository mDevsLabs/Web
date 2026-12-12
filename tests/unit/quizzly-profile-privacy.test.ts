import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  quizzlyLeagueSeat,
  quizzlyProfile,
  quizzlyQuizProgress,
} from "@/lib/db/schema";

const { sessionState } = vi.hoisted(() => ({
  sessionState: { userId: "user-b" },
}));

vi.mock("@/lib/auth/require-user", () => ({
  requireUser: async () => ({
    user: {
      email: `${sessionState.userId}@test.local`,
      id: sessionState.userId,
      tier: "Free",
      username: sessionState.userId,
    },
    userId: sessionState.userId,
  }),
}));

vi.mock("@/lib/quizzly/portraits", () => ({
  portraitsPour: async (ids: string[]) =>
    new Map(
      ids.map((id) => [
        id,
        { avatarUrl: null, displayName: `Élève ${id}`, username: id },
      ])
    ),
}));

vi.mock("@/lib/db/queries", () => ({
  dbReady: async () => true,
  getDb: () => {
    let activeTable: unknown = null;
    const rowsFor = () => {
      if (activeTable === quizzlyProfile) {
        return [
          {
            cosmetics: {},
            league: "bronze",
            schoolYear: "3e",
            streakBest: 5,
            streakCount: 3,
            streakFreezes: 1,
            streakLastDay: null,
            xp: 420,
          },
        ];
      }
      if (activeTable === quizzlyLeagueSeat) {
        return [{ weeklyXp: 120 }];
      }
      if (activeTable === quizzlyQuizProgress) {
        return [{ quizId: "3e/maths/01/q01" }];
      }
      return [];
    };
    const builder = {
      from: (table: unknown) => {
        activeTable = table;
        return builder;
      },
      select: () => builder,
      where: () => ({
        limit: () => Promise.resolve(rowsFor()),
        // biome-ignore lint/suspicious/noThenProperty: Drizzle supporte `await db.select().from().where()` sans `.limit()`.
        then: (
          onFulfilled: (rows: unknown[]) => unknown,
          onRejected?: (err: unknown) => unknown
        ) => Promise.resolve(rowsFor()).then(onFulfilled, onRejected),
      }),
    };
    return builder;
  },
}));

import { GET } from "@/app/(chat)/api/quizzly/profil/[userId]/route";

describe("I-01 — /api/quizzly/profil/[userId] masque schoolYear aux tiers", () => {
  beforeEach(() => {
    sessionState.userId = "user-b";
  });

  it("omet schoolYear lorsqu'un autre utilisateur (B) lit le profil de A", async () => {
    sessionState.userId = "user-b";
    const res = await GET(
      new Request("https://test.local/api/quizzly/profil/user-a"),
      { params: Promise.resolve({ userId: "user-a" }) }
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.isMe).toBe(false);
    expect("schoolYear" in body).toBe(false);
    expect(body.schoolYear).toBeUndefined();
    expect(body.xp).toBe(420);
  });

  it("inclut schoolYear uniquement lorsque le propriétaire (A) lit son propre profil", async () => {
    sessionState.userId = "user-a";
    const res = await GET(
      new Request("https://test.local/api/quizzly/profil/user-a"),
      { params: Promise.resolve({ userId: "user-a" }) }
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.isMe).toBe(true);
    expect(body.schoolYear).toBe("3e");
  });

  it("components/quizzly/ligues.tsx garde l'affichage de schoolYear derrière profil.isMe && profil.schoolYear", () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), "components/quizzly/ligues.tsx"),
      "utf8"
    );
    expect(src).toContain("schoolYear?: SchoolYear");
    expect(src).toContain("profil.isMe && profil.schoolYear");
  });
});
