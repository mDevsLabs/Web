import { afterEach, describe, expect, it, vi } from "vitest";

const { cookieStore } = vi.hoisted(() => ({
  cookieStore: {
    delete: vi.fn(),
    get: vi.fn(),
    set: vi.fn(),
  },
}));

vi.mock("next/headers", () => ({
  cookies: async () => cookieStore,
}));

import {
  clearSessionCookie,
  MAI_SESSION_COOKIE,
  setSessionCookie,
} from "@/lib/session-cookie";

const initialNodeEnv = process.env.NODE_ENV;

afterEach(() => {
  cookieStore.set.mockClear();
  process.env.NODE_ENV = initialNodeEnv;
});

describe("cookie de session httpOnly (BUG-M08)", () => {
  it("pose le jeton avec HttpOnly, SameSite=Lax, Path=/ et Secure en production", async () => {
    process.env.NODE_ENV = "production";

    await setSessionCookie("jwt-signé");

    expect(cookieStore.set).toHaveBeenCalledTimes(1);
    const [name, value, options] = cookieStore.set.mock.calls[0];
    expect(name).toBe(MAI_SESSION_COOKIE);
    expect(value).toBe("jwt-signé");
    expect(options).toMatchObject({
      httpOnly: true,
      path: "/",
      sameSite: "lax",
      secure: true,
    });
    expect(options.maxAge).toBeGreaterThan(0);
  });

  it("n'ajoute pas Secure en développement (HTTP local)", async () => {
    process.env.NODE_ENV = "development";

    await setSessionCookie("jwt-dev");

    expect(cookieStore.set.mock.calls[0][2]).toMatchObject({
      httpOnly: true,
      secure: false,
    });
  });

  it("efface le cookie à la déconnexion", async () => {
    await clearSessionCookie();

    const [name, value, options] = cookieStore.set.mock.calls[0];
    expect(name).toBe(MAI_SESSION_COOKIE);
    expect(value).toBe("");
    expect(options).toMatchObject({ httpOnly: true, maxAge: 0, path: "/" });
  });
});
