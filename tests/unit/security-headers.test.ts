import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildContentSecurityPolicy } from "@/lib/security/csp";
import {
  buildSecurityHeaders,
  type SecurityHeader,
} from "@/lib/security/headers";
import {
  buildImageRemotePatterns,
  UNBOUNDED_PATH_HOSTS,
} from "@/lib/security/image-hosts";

/**
 * En-têtes de sécurité et politique CSP.
 *
 * Ces valeurs sont lues par le navigateur, pas par le code applicatif : rien
 * dans la suite ne les exerçait. La version précédente lisait le SOURCE de
 * `next.config.ts` par expression régulière — or la CSP a été déplacée dans
 * `lib/security/csp.ts` (le nonce est construit par requête), et le test
 * passait encore en comparant des morceaux de texte qui ne décrivaient plus la
 * politique envoyée.
 *
 * Les tests appellent donc les constructeurs réels. Les seules lectures de
 * fichier restantes portent sur `next.config.ts` pour les réglages `images`
 * (protocoles, tailles), qui y vivent légitimement.
 */

function directive(policy: string, name: string): string[] {
  const entry = policy.split("; ").find((part) => part.startsWith(`${name} `));
  return entry ? entry.slice(name.length + 1).split(" ") : [];
}

function header(headers: SecurityHeader[], key: string): string | undefined {
  return headers.find((entry) => entry.key === key)?.value;
}

const POLICY = buildContentSecurityPolicy({
  nonce: "nonce-test",
  isDev: false,
});
const PROD_HEADERS = buildSecurityHeaders({ isProd: true });
const DEV_HEADERS = buildSecurityHeaders({ isProd: false });

describe("En-têtes de sécurité", () => {
  it("interdit l'intégration en iframe", () => {
    // `'none'` et non `'self'` : l'application n'a aucune raison d'être
    // intégrable dans une iframe tierce, et autoriser sa propre origine
    // laissait le clickjacking possible.
    expect(directive(POLICY, "frame-ancestors")).toEqual(["'none'"]);
    expect(header(DEV_HEADERS, "X-Frame-Options")).toBe("DENY");
  });

  it("neutralise les vecteurs d'injection classiques", () => {
    expect(directive(POLICY, "object-src")).toEqual(["'none'"]);
    expect(directive(POLICY, "base-uri")).toEqual(["'self'"]);
    expect(directive(POLICY, "form-action")).toEqual(["'self'"]);
  });

  it("déclare un point de rapport CSP exploitable", () => {
    // Sans `report-uri`, `CSP_REPORT_ONLY=1` bascule la politique en
    // observation sans qu'aucune violation ne puisse être reçue.
    expect(directive(POLICY, "report-uri")).toEqual([
      "/api/security/csp-report",
    ]);
  });

  it("n'autorise jamais `data:` dans frame-src", () => {
    // Une iframe `data:` est un document fabriqué par la page : l'autoriser
    // élargit la surface d'injection de cadres sans aucun usage produit.
    expect(directive(POLICY, "frame-src")).not.toContain("data:");
    expect(directive(POLICY, "frame-src")).toContain("'self'");
    expect(directive(POLICY, "frame-src")).toContain("blob:");
  });

  it("aligne exactement img-src sur images.remotePatterns", () => {
    const apiOrigin = (() => {
      try {
        return new URL(
          process.env.NEXT_PUBLIC_MAI_API_URL || "https://mai.val.run"
        ).origin;
      } catch {
        return "https://mai.val.run";
      }
    })();

    const cspHosts = new Set(
      directive(POLICY, "img-src").filter((source) => source.startsWith("http"))
    );
    const patternHosts = new Set(
      buildImageRemotePatterns(apiOrigin).map(
        (pattern) => `${pattern.protocol}://${pattern.hostname}`
      )
    );

    // Assertion BIDIRECTIONNELLE : un hôte ajouté d'un seul côté échoue ici.
    // La version précédente ne vérifiait qu'un sens, ce qui laissait
    // `upload.fs.fr` accepté par la CSP et absent de l'optimiseur.
    expect([...cspHosts].sort()).toEqual([...patternHosts].sort());
  });

  it("borne le chemin de chaque motif distant", () => {
    const apiHost = (() => {
      try {
        return new URL(
          process.env.NEXT_PUBLIC_MAI_API_URL || "https://mai.val.run"
        ).hostname;
      } catch {
        return "mai.val.run";
      }
    })();

    for (const pattern of buildImageRemotePatterns(
      process.env.NEXT_PUBLIC_MAI_API_URL || "https://mai.val.run"
    )) {
      // Un `pathname` omis vaut `**` : c'est exactement le défaut corrigé.
      expect(pattern.pathname, pattern.hostname).toBeTruthy();
      expect(pattern.pathname, pattern.hostname).toMatch(/^\//);
      if (
        !UNBOUNDED_PATH_HOSTS.has(pattern.hostname) &&
        pattern.hostname !== apiHost
      ) {
        expect(pattern.pathname, pattern.hostname).not.toBe("/**");
      }
    }
  });

  it("fait construire remotePatterns par la source partagée", () => {
    const config = readConfig();
    // Une entrée littérale réintroduirait la dérive que le test ci-dessus ne
    // peut pas voir (elle compare la CSP au module, pas à next.config.ts).
    expect(config).toContain("remotePatterns: buildImageRemotePatterns(");
    expect(config).not.toMatch(/hostname:\s*"/);
  });

  it("négocie AVIF, pas seulement webp", () => {
    // Sans `formats`, le défaut est `['image/webp']` : le format le plus
    // efficace n'est jamais proposé au navigateur.
    expect(readConfig()).toMatch(
      /formats:\s*\["image\/avif",\s*"image\/webp"\]/
    );
  });

  it("déclare des tailles d'image adaptées aux usages réels", () => {
    const config = readConfig();
    // Les valeurs par défaut démarrent à 640 px, ce qui fait télécharger une
    // image de 500 Ko pour un logo de 24 px.
    const small = config.match(/imageSizes:\s*\[([^\]]+)\]/)?.[1] ?? "";
    const sizes = small.split(",").map((value) => Number(value.trim()));
    expect(sizes).toContain(16);
    expect(sizes).toContain(24);
    expect(sizes).toContain(32);
  });
});

describe("En-têtes d'isolation et de transport (F-44)", () => {
  it("isole l'origine sans couper les popups OAuth", () => {
    // `same-origin-allow-popups` conserve `window.opener` sur les fenêtres
    // ouvertes par l'application — les retours OAuth (intégrations, MCP) en
    // dépendent. `same-origin` les laisserait sans moyen de rendre leur
    // résultat.
    expect(header(DEV_HEADERS, "Cross-Origin-Opener-Policy")).toBe(
      "same-origin-allow-popups"
    );
    expect(header(DEV_HEADERS, "Cross-Origin-Resource-Policy")).toBe(
      "same-origin"
    );
  });

  it("demande le preload HSTS uniquement en production", () => {
    expect(header(PROD_HEADERS, "Strict-Transport-Security")).toBe(
      "max-age=63072000; includeSubDomains; preload"
    );
    expect(header(DEV_HEADERS, "Strict-Transport-Security")).toBeUndefined();
  });

  it("ferme les permissions non utilisées et ouvre les autres", () => {
    const policy = header(PROD_HEADERS, "Permissions-Policy") ?? "";
    for (const closed of [
      "geolocation=()",
      "payment=()",
      "usb=()",
      "serial=()",
      "display-capture=()",
    ]) {
      expect(policy).toContain(closed);
    }
    // Le produit exerce ces capacités (messages vocaux, appareil photo des
    // stories, boutons « copier ») : les fermer casserait l'interface.
    for (const open of [
      "camera=(self)",
      "microphone=(self)",
      "clipboard-write=(self)",
    ]) {
      expect(policy).toContain(open);
    }
  });

  it("aligne apps/site sur l'application hôte", () => {
    const site = readFileSync(
      path.resolve(
        import.meta.dirname,
        "..",
        "..",
        "apps",
        "site",
        "next.config.ts"
      ),
      "utf8"
    );
    expect(site).toMatch(
      /Cross-Origin-Opener-Policy[^}]*same-origin-allow-popups/
    );
    expect(site).toMatch(/Cross-Origin-Resource-Policy[^}]*same-origin/);
    expect(site).toMatch(/Strict-Transport-Security[^}]*preload/);
    expect(site).toMatch(/camera=\(self\)/);
    expect(site).toMatch(/usb=\(\)/);
  });
});

function readConfig(): string {
  return readFileSync(
    path.resolve(import.meta.dirname, "..", "..", "next.config.ts"),
    "utf8"
  );
}
