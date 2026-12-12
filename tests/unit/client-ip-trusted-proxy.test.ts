import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_TRUSTED_PROXY_COUNT,
  getClientIp,
  normalizeIp,
  resolveTrustedProxyCount,
} from "@/lib/net/client-ip";

// BUG-L09 : la topologie proxy est explicite. La k-ième entrée en partant de la
// fin de `x-forwarded-for` est la seule que l'on peut tenir pour vraie.

const headers = (values: Record<string, string>) => ({
  get: (name: string) => values[name.toLowerCase()] ?? null,
});

const CHAIN = "203.0.113.7, 198.51.100.1, 192.0.2.9";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("getClientIp — topologie explicite", () => {
  it.each([
    [1, "192.0.2.9"],
    [2, "198.51.100.1"],
    [3, "203.0.113.7"],
  ])("sélectionne la %i-ième entrée depuis la fin", (count, expected) => {
    expect(getClientIp(headers({ "x-forwarded-for": CHAIN }), count)).toBe(
      expected
    );
  });

  it("lit TRUSTED_PROXY_COUNT quand le compte n'est pas fourni", () => {
    vi.stubEnv("TRUSTED_PROXY_COUNT", "2");
    expect(getClientIp(headers({ "x-forwarded-for": CHAIN }))).toBe(
      "198.51.100.1"
    );
  });

  it("par défaut, un seul proxy de confiance (Vercel)", () => {
    vi.stubEnv("TRUSTED_PROXY_COUNT", "");
    expect(DEFAULT_TRUSTED_PROXY_COUNT).toBe(1);
    expect(getClientIp(headers({ "x-forwarded-for": CHAIN }))).toBe(
      "192.0.2.9"
    );
  });

  it.each(["0", "-1", "deux", "1.5", " "])(
    "retombe sur 1 pour une valeur invalide (%j)",
    (raw) => {
      expect(resolveTrustedProxyCount(raw)).toBe(1);
    }
  );

  it("rejette tout l'en-tête si une entrée n'est pas une IP valide", () => {
    expect(
      getClientIp(
        headers({
          "x-forwarded-for": "203.0.113.7, pas-une-ip, 192.0.2.9",
          "x-real-ip": "198.51.100.5",
        }),
        2
      )
    ).toBe("198.51.100.5");
  });

  it("rejette un en-tête plus court que la topologie annoncée", () => {
    expect(
      getClientIp(
        headers({
          "x-forwarded-for": "203.0.113.7, 198.51.100.1",
          "x-real-ip": "198.51.100.5",
        }),
        3
      )
    ).toBe("198.51.100.5");
  });

  it("retombe sur « unknown » sans en-tête exploitable", () => {
    expect(getClientIp(headers({}), 1)).toBe("unknown");
    expect(
      getClientIp(headers({ "x-forwarded-for": "", "x-real-ip": "" }), 1)
    ).toBe("unknown");
    expect(getClientIp(headers({ "x-forwarded-for": " , , " }), 2)).toBe(
      "unknown"
    );
  });

  it("normalise les ports et l'IPv6 entre crochets", () => {
    expect(
      getClientIp(
        headers({ "x-forwarded-for": "203.0.113.7, [2001:DB8::1]:443" }),
        1
      )
    ).toBe("2001:db8::1");
    expect(normalizeIp("203.0.113.7:8080")).toBe("203.0.113.7");
  });
});
