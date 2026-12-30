import { describe, expect, it } from "vitest";
import {
  formatShortcutKeys,
  isAppNavigationShortcutAllowed,
  isEditableTarget,
  matchGlobalShortcut,
  SHORTCUT_CATALOG,
} from "@/lib/shortcuts/catalog";

describe("Catalogue des raccourcis Ctrl", () => {
  it("garantit l'unicité de chaque combinaison (mod + shift + touche)", () => {
    const combos = new Set<string>();
    for (const item of SHORTCUT_CATALOG) {
      const signature = `${item.mod ? "mod" : ""}:${item.shift ? "shift" : ""}:${item.key}`;
      expect(combos.has(signature)).toBe(false);
      combos.add(signature);
    }
  });

  it("n'écrase aucun raccourci critique du navigateur (Ctrl+T/W/R/L/P/F/N sans Shift)", () => {
    const reservedBrowserKeys = new Set(["t", "w", "r", "l", "p", "f", "n"]);
    for (const item of SHORTCUT_CATALOG) {
      if (item.action.kind === "contextual") {
        continue;
      }
      if (!item.shift) {
        expect(reservedBrowserKeys.has(item.key)).toBe(false);
      }
    }
  });

  it("résout Ctrl+K, Ctrl+/ et les commandes Ctrl+Shift+… hors champ texte", () => {
    expect(matchGlobalShortcut({ ctrlKey: true, key: "k" }, "/")?.id).toBe(
      "command-bar"
    );
    expect(matchGlobalShortcut({ ctrlKey: true, key: "/" }, "/")?.id).toBe(
      "shortcuts-help"
    );
    expect(
      matchGlobalShortcut({ ctrlKey: true, key: "P", shiftKey: true }, "/")?.id
    ).toBe("nav-projects");
    expect(
      matchGlobalShortcut({ ctrlKey: true, key: "A", shiftKey: true }, "/")?.id
    ).toBe("nav-planning");
    expect(
      matchGlobalShortcut({ ctrlKey: true, key: "M", shiftKey: true }, "/")?.id
    ).toBe("nav-may");
    expect(matchGlobalShortcut({ ctrlKey: true, key: "," }, "/")?.id).toBe(
      "nav-settings"
    );
  });

  it("suspend les raccourcis de navigation dans un champ éditable mais garde Ctrl+K actif", () => {
    const inputTarget = {
      isContentEditable: false,
      tagName: "TEXTAREA",
    } as unknown as EventTarget;
    expect(isEditableTarget(inputTarget)).toBe(true);

    expect(
      matchGlobalShortcut({ ctrlKey: true, key: "k", target: inputTarget }, "/")
        ?.id
    ).toBe("command-bar");

    expect(
      matchGlobalShortcut(
        { ctrlKey: true, key: "p", shiftKey: true, target: inputTarget },
        "/"
      )
    ).toBeNull();
  });

  it("neutralise les raccourcis de navigation applicative sur /login et /site", () => {
    expect(isAppNavigationShortcutAllowed("/login")).toBe(false);
    expect(isAppNavigationShortcutAllowed("/site/docs")).toBe(false);
    expect(isAppNavigationShortcutAllowed("/projects")).toBe(true);

    expect(
      matchGlobalShortcut({ ctrlKey: true, key: "p", shiftKey: true }, "/login")
    ).toBeNull();
    expect(matchGlobalShortcut({ ctrlKey: true, key: "k" }, "/site")?.id).toBe(
      "command-bar"
    );
  });

  it("formate correctement les raccourcis pour Windows/Linux et macOS", () => {
    expect(formatShortcutKeys({ key: "p", shift: true }, false)).toBe(
      "Ctrl+Shift+P"
    );
    expect(formatShortcutKeys({ key: "p", shift: true }, true)).toBe("⌘⇧P");
    expect(formatShortcutKeys({ key: "/" }, false)).toBe("Ctrl+/");
    expect(formatShortcutKeys({ key: "," }, true)).toBe("⌘,");
  });
});
