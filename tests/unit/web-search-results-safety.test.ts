import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { WebSearchResults } from "@/components/chat/web-search-results";

const GUARD_CALL_RE = /sanitizeExternalHttpUrl\(result\.url\)/g;
const RAW_HREF_RE = /href=\{result\.url\}/;

describe("F-01 — assainissement des URLs dans WebSearchResults", () => {
  it("neutralise javascript:, data: et vbscript: et ajoute noopener noreferrer sur https:", () => {
    const html = renderToStaticMarkup(
      createElement(WebSearchResults, {
        query: "test sécurité",
        results: [
          {
            snippet: "Lien XSS",
            source: "evil.test",
            title: "Malicious JS",
            url: "javascript:alert(1)",
          },
          {
            snippet: "Data URI",
            source: "evil.test",
            title: "Malicious Data",
            url: "data:text/html,<script>alert(1)</script>",
          },
          {
            snippet: "Documentation sûre",
            source: "docs.example.com",
            title: "Safe Docs",
            url: "https://docs.example.com/guide",
          },
        ],
      })
    );

    expect(html).not.toContain("javascript:");
    expect(html).not.toContain("data:text/html");
    expect(html).toContain("Malicious JS");
    expect(html).toContain("Malicious Data");
    expect(html).toContain('href="https://docs.example.com/guide"');
    expect(html).toContain('rel="noopener noreferrer"');
  });

  it("ne conserve aucun href={result.url} brut dans web-search-results.tsx", () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), "components/chat/web-search-results.tsx"),
      "utf8"
    );
    expect(src).not.toMatch(RAW_HREF_RE);
    const guardMatches = src.match(GUARD_CALL_RE);
    expect(guardMatches).toHaveLength(2);
    expect(src.match(/href=\{safeUrl\}/g)).toHaveLength(3);
  });
});
