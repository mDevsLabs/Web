import { describe, expect, it } from "vitest";
import { parseInternalSearchOperators } from "@/lib/search/types";
import { findCommandByFlagOrCmd } from "../../scripts/admin-navigation";
import { resolveVerifyProfile } from "../../scripts/admin-verify";

describe("Opérateurs de recherche interne (Cmd+K)", () => {
  it("extrait in:music, in:chat, in:settings et conserve le texte libre", () => {
    expect(parseInternalSearchOperators("in:music synthwave nuit")).toEqual({
      query: "synthwave nuit",
      sources: ["music"],
    });

    expect(
      parseInternalSearchOperators("in:projets in:fichiers architecture")
    ).toEqual({
      query: "architecture",
      sources: ["project", "file", "doc"],
    });

    expect(parseInternalSearchOperators("in:parametres theme sombre")).toEqual({
      query: "theme sombre",
      sources: ["settings"],
    });
  });

  it("laisse passer les tokens inconnus sans les supprimer", () => {
    expect(parseInternalSearchOperators("in:inconnu test")).toEqual({
      query: "in:inconnu test",
      sources: [],
    });
  });
});

describe("Intégration verify & diagnostic dans scripts/admin.ts", () => {
  it("résout les commandes verify et diagnostic sans collision", () => {
    expect(findCommandByFlagOrCmd(["verify", "lint"])).toMatchObject({
      command: { flag: "--verify", id: "27" },
      params: ["lint"],
    });
    expect(findCommandByFlagOrCmd(["--verify", "--dry-run"])).toMatchObject({
      command: { flag: "--verify", id: "27" },
      params: ["--dry-run"],
    });
    expect(findCommandByFlagOrCmd(["dev", "diagnostic"])).toMatchObject({
      command: { flag: "--diagnostic", id: "28" },
      params: [],
    });
  });

  it("résout les profils de vérification", () => {
    expect(resolveVerifyProfile()).toBe("all");
    expect(resolveVerifyProfile("lint")).toBe("lint");
    expect(resolveVerifyProfile("tsc")).toBe("typecheck");
    expect(resolveVerifyProfile("vitest")).toBe("tests");
    expect(resolveVerifyProfile("migrations")).toBe("db");
    expect(resolveVerifyProfile("invalide")).toBeNull();
  });
});
