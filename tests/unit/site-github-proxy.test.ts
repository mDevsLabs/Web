import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  normaliserRepoPublicAutorise,
  PUBLIC_GITHUB_REPOS_AUTORISES,
  REPO_PUBLIC,
} from "@/lib/site/github-data";

const { enforceApiRateLimitMock, fetchPublicJsonMock } = vi.hoisted(() => ({
  enforceApiRateLimitMock: vi.fn(),
  fetchPublicJsonMock: vi.fn(),
}));

vi.mock("@/lib/api/rate-limit", () => ({
  enforceApiRateLimit: enforceApiRateLimitMock,
}));

vi.mock("@/lib/plugins/shared/public-api", () => ({
  fetchPublicJson: fetchPublicJsonMock,
  PUBLIC_API_LARGE_MAX_BYTES: 4 * 1024 * 1024,
}));

import { GET as getActivity } from "@/app/(chat)/api/site/github/activity/route";
import { GET as getReleases } from "@/app/(chat)/api/site/github/releases/route";
import { GET as getStats } from "@/app/(chat)/api/site/github/stats/route";
import {
  CacheGithubBorne,
  lireGithub,
  lireGithubCatalogue,
  reinitialiserCachesGithubPourTests,
} from "@/lib/site/github-fetch";

describe("S-01 — Validation et liste blanche des dépôts GitHub publics", () => {
  it("interdit les segments '.' et '..' et les formes invalides", () => {
    expect(REPO_PUBLIC.test("mDevsLabs/Web")).toBe(true);
    expect(REPO_PUBLIC.test(".github/workflows-public")).toBe(true);

    for (const invalid of [
      "",
      "/",
      "owner/",
      "/repo",
      "./repo",
      "../repo",
      "owner/.",
      "owner/..",
      "./..",
      "a/b/c",
      "owner/repo?x=1",
    ]) {
      expect(REPO_PUBLIC.test(invalid), `devrait rejeter ${invalid}`).toBe(
        false
      );
    }
  });

  it("canonicalise la casse et n'accepte que la liste blanche serveur", () => {
    expect(PUBLIC_GITHUB_REPOS_AUTORISES).toContain("mDevsLabs/Web");
    expect(normaliserRepoPublicAutorise("mDevsLabs/Web")).toBe("mDevsLabs/Web");
    expect(normaliserRepoPublicAutorise("mdevslabs/web")).toBe("mDevsLabs/Web");
    expect(normaliserRepoPublicAutorise("  MDEVSLABS/WEB  ")).toBe(
      "mDevsLabs/Web"
    );
    expect(normaliserRepoPublicAutorise("facebook/react")).toBeNull();
    expect(normaliserRepoPublicAutorise("mDevsLabs/inexistant")).toBeNull();
    expect(normaliserRepoPublicAutorise("../Web")).toBeNull();
  });
});

describe("S-01 — Cache LRU borné (entrées, octets, TTL) et déduplication", () => {
  beforeEach(() => {
    fetchPublicJsonMock.mockReset();
    enforceApiRateLimitMock.mockReset();
    enforceApiRateLimitMock.mockResolvedValue(null);
    reinitialiserCachesGithubPourTests();
  });

  it("évince selon l'ordre LRU quand maxEntries est atteint", () => {
    const cache = new CacheGithubBorne<string>({
      maxBytes: 1024,
      maxEntries: 2,
    });
    expect(cache.set("a", "1", 60_000, 1000)).toBe(true);
    expect(cache.set("b", "2", 60_000, 1000)).toBe(true);
    // Lecture de "a" : "b" devient la moins récemment utilisée.
    expect(cache.get("a", 1000)).toBe("1");
    expect(cache.set("c", "3", 60_000, 1000)).toBe(true);

    expect(cache.size).toBe(2);
    expect(cache.get("a", 1000)).toBe("1");
    expect(cache.get("b", 1000)).toBeUndefined();
    expect(cache.get("c", 1000)).toBe("3");
  });

  it("évince par budget d'octets et refuse de cacher une entrée plus grande que maxBytes", () => {
    const cache = new CacheGithubBorne<string>({
      maxBytes: 40,
      maxEntries: 10,
    });
    expect(cache.set("k1", "a".repeat(16), 60_000, 1000)).toBe(true); // 18 octets JSON
    expect(cache.set("k2", "b".repeat(16), 60_000, 1000)).toBe(true); // 18 octets JSON
    expect(cache.bytes).toBeLessThanOrEqual(40);

    // Ajoute k3 (18 octets) : k1 doit être évincée pour rester <= 40 octets.
    expect(cache.set("k3", "c".repeat(16), 60_000, 1000)).toBe(true);
    expect(cache.bytes).toBeLessThanOrEqual(40);
    expect(cache.get("k1", 1000)).toBeUndefined();
    expect(cache.get("k2", 1000)).toBe("b".repeat(16));
    expect(cache.get("k3", 1000)).toBe("c".repeat(16));

    // Une entrée dépassant maxBytes n'est jamais stockée (aucune amplification mémoire).
    expect(cache.set("trop-gros", "x".repeat(100), 60_000, 1000)).toBe(false);
    expect(cache.get("trop-gros", 1000)).toBeUndefined();
    expect(cache.bytes).toBeLessThanOrEqual(40);
  });

  it("purge les entrées expirées au fil des lectures et écritures", () => {
    const cache = new CacheGithubBorne<string>({
      maxBytes: 1024,
      maxEntries: 5,
    });
    cache.set("expire", "ancien", 1000, 1000);
    cache.set("vivant", "actif", 10_000, 1000);

    expect(cache.get("expire", 2500)).toBeUndefined();
    expect(cache.size).toBe(1);
    expect(cache.purgeExpired(12_000)).toBe(1);
    expect(cache.size).toBe(0);
    expect(cache.bytes).toBe(0);
  });

  it("déduplique les requêtes concurrentes en vol sur une même clé", async () => {
    let resolveFetch: ((value: unknown) => void) | undefined;
    fetchPublicJsonMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve;
        })
    );

    const p1 = lireGithub(
      "stats:mDevsLabs/Web",
      ["https://api.github.com/a"],
      (b) => b[0]
    );
    const p2 = lireGithub(
      "stats:mDevsLabs/Web",
      ["https://api.github.com/a"],
      (b) => b[0]
    );
    const p3 = lireGithub(
      "stats:mDevsLabs/Web",
      ["https://api.github.com/a"],
      (b) => b[0]
    );

    expect(fetchPublicJsonMock).toHaveBeenCalledTimes(1);
    resolveFetch?.({ data: { stars: 42 }, ok: true });

    const [r1, r2, r3] = await Promise.all([p1, p2, p3]);
    expect(r1.data).toEqual({ stars: 42 });
    expect(r2.data).toEqual({ stars: 42 });
    expect(r3.data).toEqual({ stars: 42 });
  });

  it("refuse dans lireGithubCatalogue tout dépôt hors liste blanche sans appel amont", async () => {
    const res = await lireGithubCatalogue("autre/depot");
    expect(res.data).toBeNull();
    expect(res.source).toBe("indisponible");
    expect(fetchPublicJsonMock).not.toHaveBeenCalled();
  });
});

describe("S-01 — Limitation de débit et liste blanche sur les routes /api/site/github/*", () => {
  beforeEach(() => {
    fetchPublicJsonMock.mockReset();
    enforceApiRateLimitMock.mockReset();
    enforceApiRateLimitMock.mockResolvedValue(null);
    reinitialiserCachesGithubPourTests();
  });

  it("renvoie 429 avant tout appel amont quand le quota est dépassé", async () => {
    enforceApiRateLimitMock.mockResolvedValue(
      new Response(JSON.stringify({ error: "rate_limited" }), {
        headers: { "Retry-After": "120" },
        status: 429,
      })
    );

    const responses = await Promise.all([
      getStats(
        new NextRequest(
          "https://mai.example/api/site/github/stats?repo=mDevsLabs/Web"
        )
      ),
      getReleases(
        new NextRequest(
          "https://mai.example/api/site/github/releases?repo=mDevsLabs/Web&mode=catalog"
        )
      ),
      getActivity(
        new NextRequest("https://mai.example/api/site/github/activity")
      ),
    ]);

    for (const res of responses) {
      expect(res.status).toBe(429);
      expect(res.headers.get("Retry-After")).toBe("120");
    }
    expect(enforceApiRateLimitMock).toHaveBeenCalledTimes(3);
    for (const call of enforceApiRateLimitMock.mock.calls) {
      expect(call[0]?.action).toBe("github_proxy");
    }
    expect(fetchPublicJsonMock).not.toHaveBeenCalled();
  });

  it("rejette en 400 les dépôts avec traversée et en 403 les dépôts non autorisés", async () => {
    expect(
      (
        await getStats(
          new NextRequest(
            "https://mai.example/api/site/github/stats?repo=../Web"
          )
        )
      ).status
    ).toBe(400);
    expect(
      (
        await getReleases(
          new NextRequest(
            "https://mai.example/api/site/github/releases?repo=owner/.."
          )
        )
      ).status
    ).toBe(400);
    expect(
      (
        await getActivity(
          new NextRequest(
            "https://mai.example/api/site/github/activity?repo=./repo"
          )
        )
      ).status
    ).toBe(400);

    expect(
      (
        await getStats(
          new NextRequest(
            "https://mai.example/api/site/github/stats?repo=facebook/react"
          )
        )
      ).status
    ).toBe(403);
    expect(
      (
        await getReleases(
          new NextRequest(
            "https://mai.example/api/site/github/releases?repo=facebook/react&mode=catalog"
          )
        )
      ).status
    ).toBe(403);
    expect(
      (
        await getActivity(
          new NextRequest(
            "https://mai.example/api/site/github/activity?repo=facebook/react"
          )
        )
      ).status
    ).toBe(403);

    expect(fetchPublicJsonMock).not.toHaveBeenCalled();
  });

  it("autorise mDevsLabs/Web (insensible à la casse) et activity sans dépôt", async () => {
    fetchPublicJsonMock.mockImplementation(async (url: string) => {
      if (url.endsWith("/releases/latest")) {
        return { data: { tag_name: "stable.1.0.0" }, ok: true };
      }
      if (url.includes("/events/public")) {
        return { data: [], ok: true };
      }
      return { data: { stargazers_count: 12 }, ok: true };
    });

    const statsRes = await getStats(
      new NextRequest(
        "https://mai.example/api/site/github/stats?repo=mdevslabs/web"
      )
    );
    expect(statsRes.status).toBe(200);
    expect((await statsRes.json()).data).toEqual({
      release: "stable.1.0.0",
      stars: 12,
    });

    const activityRes = await getActivity(
      new NextRequest("https://mai.example/api/site/github/activity")
    );
    expect(activityRes.status).toBe(200);
    expect((await activityRes.json()).data).toEqual([]);
  });
});
