// Les régressions de la preview touchent la connexion et les redirections du proxy.
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readAuthentication } from "@/lib/client/authentication";
import { proxy } from "@/proxy";

afterEach(() => vi.unstubAllGlobals());

describe("connexion vérifiée par le serveur", () => {
  it.each([true, false])(
    "lit l’état %s sans cookie lisible",
    async (authenticated) => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(Response.json({ authenticated }))
      );
      await expect(readAuthentication("/api/user/me")).resolves.toBe(
        authenticated
      );
      expect(fetch).toHaveBeenCalledWith("/api/user/me", {
        cache: "no-store",
        credentials: "same-origin",
      });
    }
  );
  it("reconnaît un refus de session", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(null, { status: 401 }))
    );
    await expect(readAuthentication("/api/user/me")).resolves.toBe(false);
  });
  it.each([503, 500])(
    "ne transforme pas HTTP %s en déconnexion",
    async (status) => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(new Response(null, { status }))
      );
      await expect(readAuthentication("/api/user/me")).rejects.toThrow();
    }
  );
  it("ne transforme pas une coupure réseau en déconnexion", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new TypeError("Réseau indisponible"))
    );
    await expect(readAuthentication("/api/user/me")).rejects.toThrow();
  });
  it("refuse un payload incomplet", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({})));
    await expect(readAuthentication("/api/user/me")).rejects.toThrow();
  });
});

describe("accueil public sans session", () => {
  it.each(["/", "/projects", "/settings?tab=memory"])(
    "envoie %s vers le site avec retour conservé",
    async (path) => {
      const response = await proxy(
        new NextRequest(`https://mai.example${path}`)
      );
      const destination = new URL(response.headers.get("location")!);
      expect(destination.pathname).toBe("/site");
      expect(destination.searchParams.get("connexion")).toBe("1");
      expect(destination.searchParams.get("redirectUrl")).toBe(path);
    }
  );
  it.each(["/site", "/site/support", "/login", "/register"])(
    "laisse %s accessible",
    async (path) => {
      const response = await proxy(
        new NextRequest(`https://mai.example${path}`)
      );
      expect(response.headers.get("location")).toBeNull();
    }
  );
  it("préserve le refus JSON des API privées", async () => {
    const response = await proxy(
      new NextRequest("https://mai.example/api/chats")
    );
    expect(response.status).toBe(401);
    expect(response.headers.get("location")).toBeNull();
  });
});
