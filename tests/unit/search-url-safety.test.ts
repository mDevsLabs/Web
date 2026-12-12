import { describe, expect, it } from "vitest";
import { sanitizeExternalHttpUrl } from "@/lib/search/url-safety";

// BUG-M16 : un résultat de recherche est injecté dans `<a href>`. Seuls
// `http:` et `https:` doivent sortir du filtre.

describe("sanitizeExternalHttpUrl", () => {
  it.each([
    "javascript:alert(1)",
    "JavaScript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "vbscript:msgbox(1)",
    "file:///etc/passwd",
    "mailto:contact@exemple.fr",
    "chrome://settings",
    "  ",
    "",
    "pas une url",
    "https://",
    "://exemple.fr",
  ])("rejette %j", (raw) => {
    expect(sanitizeExternalHttpUrl(raw)).toBeNull();
  });

  it("rejette les caractères de contrôle et les URL malformées", () => {
    expect(sanitizeExternalHttpUrl("https://exemple.fr/\u0000abc")).toBeNull();
    expect(sanitizeExternalHttpUrl("java\nscript:alert(1)")).toBeNull();
    expect(sanitizeExternalHttpUrl("https://exemple.fr/\u007f")).toBeNull();
    expect(sanitizeExternalHttpUrl(42)).toBeNull();
    expect(sanitizeExternalHttpUrl(null)).toBeNull();
  });

  it("accepte une URL HTTP(S) absolue et la normalise", () => {
    expect(sanitizeExternalHttpUrl("https://exemple.fr/a?b=1")).toBe(
      "https://exemple.fr/a?b=1"
    );
    expect(sanitizeExternalHttpUrl("  http://exemple.fr/a  ")).toBe(
      "http://exemple.fr/a"
    );
  });

  it("retire les espaces de bord sans accepter un protocole déguisé", () => {
    expect(sanitizeExternalHttpUrl("  javascript:alert(1)  ")).toBeNull();
  });
});
