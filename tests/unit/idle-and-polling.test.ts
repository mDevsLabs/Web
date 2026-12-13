import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();

describe("Hooks & rafraîchissements côté client — pause onglet masqué / inactivité / SSE", () => {
  it("useIdle et usePageVisible nettoient leurs écouteurs et gèrent visibilityState + throttle", () => {
    const source = readFileSync(join(ROOT, "hooks/use-idle.ts"), "utf8");
    expect(source).toContain("export function usePageVisible");
    expect(source).toContain("export function useIdle");
    expect(source).toContain("visibilitychange");
    expect(source).toContain("mousemove");
    expect(source).toContain("keydown");
    expect(source).toContain("scroll");
    expect(source).toContain("touchstart");
    expect(source).toContain("removeEventListener");
    expect(source).toContain("clearTimeout");
    expect(source).toContain("ACTIVITY_THROTTLE_MS");
  });

  it("use-notifications.ts suspend le polling sur inactivité/masquage et garde revalidateOnFocus: false", () => {
    const source = readFileSync(
      join(ROOT, "hooks/use-notifications.ts"),
      "utf8"
    );
    expect(source).toContain("useIdle");
    expect(source).toContain("usePageVisible");
    expect(source).toContain("revalidateOnFocus: false");
    expect(source).toContain("refreshInterval: isActive ? 900_000 : 0");
  });

  it("use-native-app-update.ts passe à 15 minutes (900_000 ms)", () => {
    const source = readFileSync(
      join(ROOT, "hooks/use-native-app-update.ts"),
      "utf8"
    );
    expect(source).toContain("900_000");
    expect(source).not.toContain("setInterval(resume, 60_000)");
  });

  it("les pages Vibe et hôtes respectent useIdle, usePageVisible et useRealtimeConnected", () => {
    const files = [
      "app/(chat)/planning/planning-client.tsx",
      "app/(chat)/mcp/mcp-client.tsx",
      "components/vibe/vibe-app.tsx",
      "components/vibe/pages/HomePage.tsx",
      "components/vibe/pages/MessagesPage.tsx",
      "components/vibe/pages/NotificationsPage.tsx",
      "components/vibe/pages/BooksPage.tsx",
    ];
    for (const file of files) {
      const sourceFile = file.endsWith("MessagesPage.tsx")
        ? "components/vibe/messages/page/useMessagesPageData.ts"
        : file;
      const src = readFileSync(join(ROOT, sourceFile), "utf8");
      expect(src, `${sourceFile} doit utiliser useIdle`).toContain("useIdle");
      expect(src, `${file} doit utiliser usePageVisible`).toContain(
        "usePageVisible"
      );
      if (file.includes("vibe")) {
        expect(
          src,
          `${file} doit couper si RealtimeService connecté`
        ).toContain("useRealtimeConnected");
      }
    }

    const booksSrc = readFileSync(
      join(ROOT, "components/vibe/pages/BooksPage.tsx"),
      "utf8"
    );
    expect(booksSrc).toContain("120 s");
    expect(booksSrc).not.toContain("30 s");
  });
});
