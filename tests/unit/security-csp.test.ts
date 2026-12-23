import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  buildContentSecurityPolicy,
  generateCspNonce,
  REACT_STREAMING_SHELL_TIMER_HASH,
} from "@/lib/security/csp";

/** Isole une directive de la politique, pour ne juger que SES sources. */
function directive(csp: string, name: string): string {
  const found = csp
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name} `));
  return found ?? "";
}

function sources(csp: string, name: string): string[] {
  return directive(csp, name).split(" ").slice(1);
}

describe("CSP — script-src durci", () => {
  it("n'autorise aucun script inline arbitraire : le nonce remplace 'unsafe-inline' avec le seul hash du timer React", () => {
    const csp = buildContentSecurityPolicy({ nonce: "nonce-de-test" });
    const scriptSources = sources(csp, "script-src");
    const expectedReactTimerHash = `'sha256-${createHash("sha256")
      .update("requestAnimationFrame(function(){$RT=performance.now()});")
      .digest("base64")}'`;

    expect(REACT_STREAMING_SHELL_TIMER_HASH).toBe(expectedReactTimerHash);
    expect(scriptSources).toContain("'nonce-nonce-de-test'");
    expect(scriptSources).toContain(expectedReactTimerHash);
    expect(scriptSources).not.toContain("'unsafe-inline'");
    // `style-src` conserve `'unsafe-inline'` (styles inline de Next/Tailwind) :
    // la restriction ne porte que sur les scripts.
    expect(sources(csp, "style-src")).toContain("'unsafe-inline'");
  });

  it("ne laisse aucun CDN tiers comme source de script", () => {
    const scriptSources = sources(
      buildContentSecurityPolicy({ nonce: "n" }),
      "script-src"
    );

    expect(scriptSources).not.toContain("https://cdn.jsdelivr.net");
    expect(scriptSources).not.toContain("https://cdn.tailwindcss.com");
    expect(scriptSources).not.toContain("https://unpkg.com");
    // Seule la distribution Pyodide garde une entrée, réduite à son chemin.
    expect(scriptSources).toContain("https://cdn.jsdelivr.net/pyodide/");
  });

  it("conserve la compilation Wasm exigée par Blackline et Pyodide", () => {
    const scriptSources = sources(
      buildContentSecurityPolicy({ nonce: "n" }),
      "script-src"
    );
    expect(scriptSources).toContain("'wasm-unsafe-eval'");
    expect(scriptSources).toContain("'self'");
    // `eval` reste interdit en production (seul le développement l'autorise).
    expect(scriptSources).not.toContain("'unsafe-eval'");
  });

  it("garde les verrous anti-clickjacking et anti-injection", () => {
    const csp = buildContentSecurityPolicy({ nonce: "n" });
    expect(directive(csp, "frame-ancestors")).toBe("frame-ancestors 'none'");
    expect(directive(csp, "object-src")).toBe("object-src 'none'");
    expect(directive(csp, "base-uri")).toBe("base-uri 'self'");
    expect(directive(csp, "report-uri")).toBe(
      "report-uri /api/security/csp-report"
    );
  });

  it("un nonce différent par requête", () => {
    const first = generateCspNonce();
    const second = generateCspNonce();
    expect(first).not.toBe(second);
    // 16 octets en base64 : 22 caractères significatifs + « == ».
    expect(first).toMatch(/^[A-Za-z0-9+/]{22}==$/);

    expect(
      sources(buildContentSecurityPolicy({ nonce: first }), "script-src")
    ).toContain(`'nonce-${first}'`);
    expect(
      sources(buildContentSecurityPolicy({ nonce: second }), "script-src")
    ).not.toContain(`'nonce-${first}'`);
  });
});
