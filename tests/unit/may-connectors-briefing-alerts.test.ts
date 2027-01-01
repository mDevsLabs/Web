import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const seenKeys = new Set<string>();
let mockSettings: {
  connectorAlertPrefs: Record<string, boolean>;
  lifecycleState: string;
} | null = {
  connectorAlertPrefs: {
    calendar_conflict: true,
    github_pr_review_requested: true,
    github_workflow_failed: false,
    vercel_deploy_failed: true,
  },
  lifecycleState: "active",
};

const insertedCards: unknown[] = [];

vi.mock("@/lib/may/settings", () => ({
  getMaySettings: async () => mockSettings,
}));
vi.mock("@/lib/may/thread", () => ({
  getMayChat: async () => ({ id: "chat-may-1" }),
  insertIdempotentMayMessage: async (args: { parts: unknown[] }) => {
    insertedCards.push(args.parts);
    return { messageId: `msg-${insertedCards.length}` };
  },
}));
vi.mock("@/lib/may/realtime", () => ({
  publishMayRealtimeEvent: async () => {},
}));
vi.mock("@/lib/may/notifications", () => ({
  dispatchMayNotification: async () => {},
}));
vi.mock("@/lib/db/queries/connection", () => ({
  dbReady: async () => ({
    insert: () => ({
      values: (vals: {
        externalKey: string;
        alertType: string;
        userId: string;
      }) => ({
        onConflictDoNothing: () => ({
          returning: async () => {
            const k = `${vals.userId}:${vals.alertType}:${vals.externalKey}`;
            if (seenKeys.has(k)) return [];
            seenKeys.add(k);
            return [{ externalKey: vals.externalKey }];
          },
        }),
      }),
    }),
    select: () => ({
      from: () => ({
        where: () => ({
          orderBy: () => ({
            limit: async () => [
              {
                excerpt: "CI build rouge",
                itemType: "workflow_run",
                metadata: {},
                provider: "github",
                sourceUpdatedAt: new Date(),
                title: "Build canary",
                url: "https://github.com/org/repo/actions/runs/1",
              },
              {
                excerpt: "URL non HTTPS ignorée",
                itemType: "email",
                metadata: {},
                provider: "google",
                sourceUpdatedAt: new Date(),
                title: "Mail suspect",
                url: "javascript:alert(1)",
              },
            ],
          }),
        }),
      }),
    }),
  }),
}));

import { emitMayConnectorAlert } from "@/lib/may/connector-alerts";
import { collectMayConnectorBriefingHighlights } from "@/lib/may/connector-briefing";

describe("May — alertes proactives dédupliquées et briefing connecteurs", () => {
  beforeEach(() => {
    seenKeys.clear();
    insertedCards.length = 0;
    mockSettings = {
      connectorAlertPrefs: {
        calendar_conflict: true,
        github_pr_review_requested: true,
        github_workflow_failed: false,
        vercel_deploy_failed: true,
      },
      lifecycleState: "active",
    };
  });

  it("émet une alerte active puis déduplique la même clé externe", async () => {
    const first = await emitMayConnectorAlert({
      alertType: "vercel_deploy_failed",
      body: "Le déploiement prod a échoué.",
      externalKey: "dep-123",
      link: "https://vercel.com/proj/dep-123",
      provider: "vercel",
      title: "Échec Vercel",
      userId: "user-1",
    });
    expect(first).toEqual({ emitted: true });
    expect(insertedCards).toHaveLength(1);

    const second = await emitMayConnectorAlert({
      alertType: "vercel_deploy_failed",
      body: "Le déploiement prod a échoué.",
      externalKey: "dep-123",
      link: "https://vercel.com/proj/dep-123",
      provider: "vercel",
      title: "Échec Vercel",
      userId: "user-1",
    });
    expect(second).toEqual({ emitted: false, reason: "duplicate" });
    expect(insertedCards).toHaveLength(1);
  });

  it("respecte la désactivation par type d'alerte", async () => {
    const res = await emitMayConnectorAlert({
      alertType: "github_workflow_failed",
      body: "CI rouge",
      externalKey: "run-9",
      provider: "github",
      title: "Workflow en échec",
      userId: "user-1",
    });
    expect(res).toEqual({ emitted: false, reason: "disabled_by_user" });
    expect(insertedCards).toHaveLength(0);
  });

  it("conserve uniquement les liens HTTPS et confine le contenu non fiable dans le briefing", async () => {
    const highlights = await collectMayConnectorBriefingHighlights("user-1");
    expect(highlights).toHaveLength(1);
    expect(highlights[0].category).toBe("workflow_failed");
    expect(highlights[0].url).toBe(
      "https://github.com/org/repo/actions/runs/1"
    );
    expect(highlights[0].subtitle).toContain("CI build rouge");
  });
});
