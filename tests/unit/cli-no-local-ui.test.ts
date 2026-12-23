import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { resolveChatExperience } from "@/lib/agent/mode-gate";

vi.mock("@/lib/chat/auth", () => ({
  resolveEffectiveUserTier: vi.fn(async (user: { tier?: string }) => ({
    ok: true as const,
    tier: (user.tier ?? "free").toLowerCase(),
  })),
}));

import {
  REMOTE_CONTROL_PLAN_MESSAGE,
  requireRemoteControlAccess,
} from "@/lib/code/remote-gate";

/**
 * Tests de non-régression Phase 8 (DEL-1 / DEL-2 / CLI-D1 / CLI-D15 / CLI-D16)
 * et vérification des forfaits (CLI-D13 / CLI-D41).
 */

const REPO_ROOT = process.cwd();

describe("Phase 8 — Non-régression retrait des interfaces Web/GUI locales & commande mai serve", () => {
  const removedWebGuiPackages = [
    "app",
    "gui-plugins",
    "session-ui",
    "patchmark",
    "locale",
    "nav-menus",
  ];

  it("garantit que les interfaces Web/GUI locales supprimées ne reviennent pas dans apps/code/packages/", () => {
    for (const pkg of removedWebGuiPackages) {
      const fullPath = path.join(REPO_ROOT, "apps/code/packages", pkg);
      expect(fs.existsSync(fullPath), `${pkg} doit rester supprimé`).toBe(
        false
      );
    }
  });

  it("conserve l'interface CLI adaptée (@mdevs/mai-tui) avec appareils/exécutions, retire web-ui et mai serve, et conserve ACP, Desktop Web et Pulse", () => {
    // Interface CLI TUI conservée et adaptée (appareils, exécutions) ; May retiré du TUI
    expect(
      fs.existsSync(
        path.join(
          REPO_ROOT,
          "apps/code/packages/tui/src/component/dialog-devices.tsx"
        )
      )
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(
          REPO_ROOT,
          "apps/code/packages/tui/src/component/dialog-execution.tsx"
        )
      )
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(
          REPO_ROOT,
          "apps/code/packages/tui/src/component/dialog-may.tsx"
        )
      )
    ).toBe(false);

    // Interfaces Web/GUI locales et commande `mai serve` retirées
    expect(
      fs.existsSync(
        path.join(REPO_ROOT, "apps/code/packages/cli/src/services/web-ui.ts")
      )
    ).toBe(false);
    expect(
      fs.existsSync(
        path.join(
          REPO_ROOT,
          "apps/code/packages/cli/src/commands/handlers/serve.ts"
        )
      )
    ).toBe(false);
    expect(
      fs.existsSync(
        path.join(REPO_ROOT, "apps/desktop/src/local-runtime-view.ts")
      )
    ).toBe(false);

    const commandsSource = fs.readFileSync(
      path.join(REPO_ROOT, "apps/code/packages/cli/src/commands/commands.ts"),
      "utf8"
    );
    expect(commandsSource).not.toContain('Spec.make("serve"');

    // Préservations obligatoires (CLI-D15 / CLI-D16)
    expect(
      fs.existsSync(
        path.join(REPO_ROOT, "apps/code/packages/cli/src/acp/agent.ts")
      )
    ).toBe(true);
    expect(
      fs.existsSync(path.join(REPO_ROOT, "apps/desktop/src/main.ts"))
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(REPO_ROOT, "content/site-docs/documentation/app-pulse.md")
      )
    ).toBe(true);

    // Denylist upstream protège contre le retour des interfaces Web/GUI locales
    const denylist = fs.readFileSync(
      path.join(REPO_ROOT, "tools/mai-rename/denylist.json"),
      "utf8"
    );
    expect(denylist).toContain("packages/app/**");
    expect(denylist).toContain("packages/gui-plugins/**");
    expect(denylist).not.toContain("packages/tui/**");
  });

  it("vérifie que le contrôle à distance ainsi que les modes Plan et Agent sont refusés en Free et autorisés en Plus/Pro/Max", async () => {
    // Le forfait Free n'a droit qu'au mode Chat parmi les modes (Web et Desktop).
    for (const isDesktop of [false, true]) {
      expect(
        resolveChatExperience({
          agentEnabled: true,
          isDesktop,
          mode: "plan",
          tier: "free",
        })
      ).toEqual({ reason: "plan", status: "blocked" });
      expect(
        resolveChatExperience({
          agentEnabled: true,
          isDesktop,
          mode: "agent",
          tier: "free",
        })
      ).toEqual({ reason: "plan", status: "blocked" });
    }

    // Contrôle à distance refusé quand le feature flag est off
    const prevRemote = process.env.FEATURE_CLI_REMOTE_CONTROL;
    try {
      process.env.FEATURE_CLI_REMOTE_CONTROL = "false";
      const flagOff = await requireRemoteControlAccess({
        user: {
          email: "plus@example.com",
          id: "u1",
          limit: 40_000_000,
          tier: "Plus",
          tokensUsed: 0,
          username: "plus_user",
        },
        userId: "u1",
      });
      expect(flagOff.allowed).toBe(false);

      // Flag actif + compte Free -> refusé (403 plan_required)
      process.env.FEATURE_CLI_REMOTE_CONTROL = "true";
      const freeDenied = await requireRemoteControlAccess({
        user: {
          email: "free@example.com",
          id: "u2",
          limit: 20_000_000,
          tier: "Free",
          tokensUsed: 0,
          username: "free_user",
        },
        userId: "u2",
      });
      expect(freeDenied.allowed).toBe(false);
      if (!freeDenied.allowed) {
        const body = (await freeDenied.response.json()) as { message?: string };
        expect(body.message).toBe(REMOTE_CONTROL_PLAN_MESSAGE);
      }

      // Flag actif + comptes Plus / Pro / Max -> autorisé
      for (const tier of ["Plus", "Pro", "Max"] as const) {
        const allowed = await requireRemoteControlAccess({
          user: {
            email: `${tier.toLowerCase()}@example.com`,
            id: `u-${tier}`,
            limit: 40_000_000,
            tier,
            tokensUsed: 0,
            username: `user_${tier.toLowerCase()}`,
          },
          userId: `u-${tier}`,
        });
        expect(allowed.allowed, tier).toBe(true);
      }
    } finally {
      if (prevRemote === undefined) {
        delete process.env.FEATURE_CLI_REMOTE_CONTROL;
      } else {
        process.env.FEATURE_CLI_REMOTE_CONTROL = prevRemote;
      }
    }
  });
});
