import fs from "node:fs";
import path from "node:path";
import { Hono } from "hono";
import { createElement, type ReactNode, type RefObject } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { sqlLog } = vi.hoisted(() => ({
  sqlLog: [] as string[],
}));

vi.mock("@/lib/vibe/server/api/backend/config", () => ({
  extractToken: () => "tok-vibe-test",
  getDb: () => {
    const sql = (strings: TemplateStringsArray, ..._values: unknown[]) => {
      const query = strings.join("?");
      sqlLog.push(query);
      if (
        query.includes("FROM users u") &&
        query.includes("LEFT JOIN profiles")
      ) {
        return Promise.resolve([
          {
            avatar_url: "https://s3.z1storage.com/vibe-bucket/avatars/7.png",
            banner_url: null,
            bio: "Bio",
            display_name: "Alice",
            followers_count: 0,
            following_count: 0,
            interests: "[]",
            is_verified: false,
            location: null,
            posts_count: 0,
            username: "alice",
            website: null,
          },
        ]);
      }
      if (query.includes("FROM users")) {
        return Promise.resolve([{ tier: "Plus" }]);
      }
      if (query.includes("SELECT images_generated")) {
        return Promise.resolve([{ images_generated: 0 }]);
      }
      return Promise.resolve([]);
    };
    return sql;
  },
  getTierDailyImageLimit: () => 5,
  getTierMaiTokenLimit: () => 10_000,
  getWeekData: () => ({ weekKey: "2026-W50" }),
  rateLimit: () => true,
  verifyToken: async () => ({ sub: "7" }),
}));

vi.mock("@/lib/vibe/server/api/backend/storage", () => ({
  selectStorageNode: () => ({ id: "node-1" }),
  uploadWithFallback: async () => ({
    url: "https://s3.z1storage.com/vibe-bucket/test.png",
  }),
}));

vi.mock("@/lib/vibe/server/api/backend/upload-policy", () => ({
  decidePublicUpload: () => ({ ok: true }),
  extensionForMimeType: () => "png",
}));

vi.mock("@/lib/vibe/server/api/backend/vibe-circle", () => ({
  ensureCircleTable: async () => {},
}));

vi.mock("@/lib/vibe/server/api/backend/vibe-posts-core", () => ({
  attachBookRefs: async () => {},
  attachPollsAndCollabs: async () => {},
  attachQuotedPosts: async () => {},
  canInteractWithPost: async () => true,
  canViewPost: async () => true,
  ensureProfilePinnedPostsTable: async () => {},
  publishDuePosts: async () => {},
  visibilityFilter: () => "",
}));

vi.mock("@/lib/vibe/server/api/backend/vibe-dms-core", () => ({
  assertDmRecipientAllowed: async () => {},
}));

vi.mock("@/lib/vibe/server/api/backend/vibe-mai-creative", () => ({
  executeCreativeTool: async () => null,
}));

vi.mock("@/lib/vibe/server/api/backend/openrouter-fetch", () => ({
  fetchOpenRouter: async () => new Response("{}"),
}));

vi.mock("@/lib/vibe/server/api/backend/web", () => ({
  executeWebSearch: async () => [],
}));

vi.mock("@/components/vibe/stories/ProfileStoryRing", () => ({
  ProfileStoryRing: ({ children }: { children: ReactNode }) =>
    createElement("div", { "data-testid": "story-ring" }, children),
}));

vi.mock("@/components/vibe/router", () => ({
  isSafeVibeInternalPath: () => true,
  toVibeHref: (p: string) => p,
  useNavigate: () => () => {},
}));

import { ProfileAvatar } from "@/components/vibe/common/ProfileAvatar";
import { ProfileHeroSection } from "@/components/vibe/profile/ProfileHeroSection";
import { createRegisterMulti } from "@/lib/vibe/server/api/backend/vibe-common";
import { MAIAgentFleet } from "@/lib/vibe/server/api/backend/vibe-mai-fleet";
import { registerVibeUsersRoutes } from "@/lib/vibe/server/api/backend/vibe-users";
import { isAllowedVibeMediaUrlServer } from "@/lib/vibe/server/media-url";

function buildVibeUsersApp() {
  const app = new Hono();
  registerVibeUsersRoutes(app, createRegisterMulti(app));
  return app;
}

describe("S-16 — validation avatar/bannière Vibe à l'écriture et au rendu", () => {
  beforeEach(() => {
    sqlLog.length = 0;
  });

  it("rejette data:image/svg+xml et domaine tiers tracker.evil sur /v1/profile/update (400)", async () => {
    const app = buildVibeUsersApp();

    for (const payload of [
      { avatarUrl: "data:image/svg+xml,<svg onload=alert(1)/>" },
      { avatarUrl: "https://tracker.evil/p.gif" },
      { bannerUrl: "https://tracker.evil/b.jpg" },
      { bannerUrl: "javascript:alert(1)" },
    ]) {
      const res = await app.request("http://localhost/v1/profile/update", {
        body: JSON.stringify(payload),
        headers: {
          Authorization: "Bearer tok-vibe-test",
          "Content-Type": "application/json",
        },
        method: "POST",
      });
      expect(res.status).toBe(400);
      expect(
        sqlLog.some((q) => q.includes("UPDATE") || q.includes("INSERT"))
      ).toBe(false);
    }
  });

  it("autorise la suppression (null) et une URL S3 validée sur /v1/profile/update (200)", async () => {
    const app = buildVibeUsersApp();

    const clearRes = await app.request("http://localhost/v1/profile/update", {
      body: JSON.stringify({ avatarUrl: null, bannerUrl: null }),
      headers: {
        Authorization: "Bearer tok-vibe-test",
        "Content-Type": "application/json",
      },
      method: "POST",
    });
    expect(clearRes.status).toBe(200);

    const validRes = await app.request("http://localhost/v1/profile/update", {
      body: JSON.stringify({
        avatarUrl: "https://s3.z1storage.com/vibe-bucket/avatars/7.png",
        bannerUrl: "/images/vibe/vibe-sample-1.png",
      }),
      headers: {
        Authorization: "Bearer tok-vibe-test",
        "Content-Type": "application/json",
      },
      method: "POST",
    });
    expect(validRes.status).toBe(200);
  });

  it("filtre les URLs dangereuses au rendu dans ProfileAvatar et ProfileHeroSection tout en gardant DiceBear @mAI", () => {
    const unsafeAvatar = renderToStaticMarkup(
      createElement(ProfileAvatar, {
        fallbackName: "Alice",
        src: "data:image/svg+xml,<svg onload=alert(1)/>",
      })
    );
    expect(unsafeAvatar).not.toContain("data:image/svg+xml");
    expect(unsafeAvatar).not.toContain("<img");

    const trackerAvatar = renderToStaticMarkup(
      createElement(ProfileAvatar, {
        fallbackName: "Alice",
        src: "https://tracker.evil/p.gif",
      })
    );
    expect(trackerAvatar).not.toContain("tracker.evil");
    expect(trackerAvatar).not.toContain("<img");

    const maiBotAvatar = renderToStaticMarkup(
      createElement(ProfileAvatar, {
        fallbackName: "mAI",
        src: "https://api.dicebear.com/7.x/bottts/svg?seed=mai-vibe",
      })
    );
    expect(maiBotAvatar).toContain(
      "https://api.dicebear.com/7.x/bottts/svg?seed=mai-vibe"
    );

    const refStub = { current: null } as RefObject<HTMLInputElement | null>;
    const heroHtml = renderToStaticMarkup(
      createElement(ProfileHeroSection, {
        activeAvatar: "https://tracker.evil/avatar.png",
        avatarInputRef: refStub,
        bannerInputRef: refStub,
        blockedByMe: false,
        blockedMe: false,
        handleCircleToggle: () => {},
        handleFollowToggle: () => {},
        handlePostNotifToggle: () => {},
        handleToggleBlock: () => {},
        hideVerifiedBadge: false,
        isFollowing: false,
        isInCircle: false,
        isLoadingProfile: false,
        isPostNotifOn: false,
        isSelf: false,
        isUploadingAvatar: false,
        isUploadingBanner: false,
        isVerified: false,
        mutedByMe: false,
        openFollowModal: () => {},
        profile: {
          avatarUrl: "https://tracker.evil/avatar.png",
          bannerUrl: "data:image/svg+xml,<svg/>",
          bio: "Bio",
          displayName: "Alice",
          followersCount: 0,
          followingCount: 0,
          id: "7",
          interests: [],
          postsCount: 0,
          user_id: "7",
          username: "alice",
        },
        setIsEditOpen: () => {},
        setIsShareOpen: () => {},
        targetUsername: "alice",
        user: null,
      })
    );
    expect(heroHtml).not.toContain("tracker.evil");
    expect(heroHtml).not.toContain("data:image/svg+xml");
  });
});

describe("F-35 — generate_vibe_image sans images.unsplash.com", () => {
  it("retourne un asset auto-hébergé validé par isAllowedVibeMediaUrlServer", async () => {
    const out = await MAIAgentFleet.executeTool(
      "generate_vibe_image",
      { prompt: "Paysage géométrique" },
      42
    );
    expect(out.success).toBe(true);
    const imageUrl = String(out.result?.imageUrl ?? "");
    expect(imageUrl).toMatch(/^\/images\/vibe\/vibe-sample-[1-4]\.png$/);
    expect(imageUrl).not.toContain("unsplash.com");
    expect(isAllowedVibeMediaUrlServer(imageUrl)).toBe(true);
    expect(
      fs.existsSync(path.join(process.cwd(), "public", imageUrl.slice(1)))
    ).toBe(true);
  });
});
