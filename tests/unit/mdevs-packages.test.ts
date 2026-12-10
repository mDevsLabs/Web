import fs from "node:fs";
import path from "node:path";
import { type ComponentType, createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { createIcon } from "../../packages/icons/src/create-icon";
import { SearchIcon } from "../../packages/icons/src/icons/controls/search";
import { Layers2Icon } from "../../packages/icons/src/icons/misc/layers-2";
import { Trash2Icon } from "../../packages/icons/src/icons/objects/trash-2";
import { DataTable } from "../../packages/ui/src/primitives/data-table";
import { Field } from "../../packages/ui/src/primitives/field";
import { FileDropzone } from "../../packages/ui/src/primitives/file-dropzone";
import { KeyValueEditor } from "../../packages/ui/src/primitives/key-value-editor";
import { Tabs } from "../../packages/ui/src/primitives/tabs";
import {
  Tooltip,
  TooltipProvider,
} from "../../packages/ui/src/primitives/tooltip";

describe("Paquets @mdevs/icons & @mdevs/ui — correctifs et contrats", () => {
  it("expose les alias canoniques et Lucide dans les index générés", () => {
    const srcIndex = fs.readFileSync(
      path.join(process.cwd(), "packages/icons/src/index.ts"),
      "utf8"
    );
    const distDts = fs.readFileSync(
      path.join(process.cwd(), "packages/icons/dist/index.d.ts"),
      "utf8"
    );
    expect(srcIndex).toContain("SearchIcon as Search");
    expect(distDts).toContain("SearchIcon as Search");
    expect(distDts).toContain("Trash2Icon as Trash");
    expect(distDts).toContain("Layers2Icon as Layers");
    expect(typeof SearchIcon).toBe("object");
    expect(typeof Trash2Icon).toBe("object");
    expect(typeof Layers2Icon).toBe("object");
  });

  it("createIcon ignore un title blanc et préserve aria-labelledby contre undefined", () => {
    const BlankTitle = createIcon("BlankTitleIcon", [
      ["path", { d: "M0 0h24v24" }],
    ]);
    const blankMarkup = renderToStaticMarkup(
      createElement(BlankTitle, { title: "   " })
    );
    expect(blankMarkup).not.toContain("<title");
    expect(blankMarkup).toContain('aria-hidden="true"');

    const ValidTitle = createIcon("ValidTitleIcon", [
      ["path", { d: "M0 0h24v24" }],
    ]);
    const titledMarkup = renderToStaticMarkup(
      createElement(ValidTitle, {
        "aria-labelledby": undefined,
        absoluteStrokeWidth: true,
        title: "Recherche",
      })
    );
    expect(titledMarkup).toContain("<title");
    expect(titledMarkup).toContain('role="img"');
    expect(titledMarkup).toContain("aria-labelledby=");
    expect(titledMarkup).toContain('vector-effect="non-scaling-stroke"');
  });

  it("Field fusionne aria-describedby existant avec hint et error", () => {
    const html = renderToStaticMarkup(
      createElement(
        Field,
        { error: "Requis", hint: "Aide", htmlFor: "email", label: "E-mail" },
        createElement("input", {
          "aria-describedby": "ext-hint",
          id: "email",
        })
      )
    );
    expect(html).toContain(
      'aria-describedby="ext-hint email-hint email-error"'
    );
    expect(html).toContain('class="md-error"');
  });

  it("FileDropzone et KeyValueEditor utilisent la classe md-error existante", () => {
    const dropHtml = renderToStaticMarkup(
      createElement(FileDropzone, {
        label: "Pièce jointe",
        onFiles: vi.fn(),
      })
    );
    expect(dropHtml).not.toContain("md-field-error");

    const kvHtml = renderToStaticMarkup(
      createElement(KeyValueEditor, {
        label: "Variables",
        onValueChange: vi.fn(),
        value: [
          { id: "1", key: "API_KEY", value: "a" },
          { id: "2", key: "API_KEY", value: "b" },
        ],
      })
    );
    expect(kvHtml).toContain('class="md-error"');
    expect(kvHtml).not.toContain("md-field-error");
  });

  it("Tabs et DataTable rendent proprement leur état contrôlé et tri", () => {
    const tabsHtml = renderToStaticMarkup(
      createElement(Tabs, {
        items: [
          { content: "Un", id: "a", label: "Onglet A" },
          { content: "Deux", id: "b", label: "Onglet B" },
        ],
        label: "Navigation test",
        value: "b",
      })
    );
    expect(tabsHtml).toContain('data-state="active"');

    const tableHtml = renderToStaticMarkup(
      createElement(DataTable<{ id: string; nom: string | null }>, {
        caption: "Utilisateurs",
        columns: [{ key: "nom", label: "Nom", sortable: true }],
        getRowKey: (row) => row.id,
        rows: [
          { id: "1", nom: "Alice" },
          { id: "2", nom: null },
        ],
      })
    );
    expect(tableHtml).toContain('aria-sort="none"');
    expect(tableHtml).toContain("↕");
  });

  it("TooltipProvider et Tooltip s'imbriquent sans erreur", () => {
    const TooltipCompat = Tooltip as ComponentType<{
      children?: ReactNode;
      content: ReactNode;
    }>;
    const html = renderToStaticMarkup(
      createElement(
        TooltipProvider,
        null,
        createElement(
          TooltipCompat,
          { content: "Info" },
          createElement("button", { type: "button" }, "Action")
        )
      )
    );
    expect(html).toContain("Action");
  });

  it("préserve la directive 'use client' en tête de chaque module ESM et CommonJS généré", () => {
    const collectJsFiles = (dir: string): string[] => {
      const out: string[] = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          out.push(...collectJsFiles(full));
        } else if (entry.isFile() && /\.(js|cjs)$/.test(entry.name)) {
          out.push(full);
        }
      }
      return out;
    };

    for (const relDist of ["packages/icons/dist", "packages/ui/dist"]) {
      const distDir = path.join(process.cwd(), relDist);
      const files = collectJsFiles(distDir);
      expect(files.length).toBeGreaterThan(0);

      for (const file of files) {
        const lines = fs.readFileSync(file, "utf8").split("\n");
        expect(lines[0], `${file} doit commencer par "use client";`).toBe(
          '"use client";'
        );
        const duplicateDirectives = lines
          .slice(0, 5)
          .filter((line) => line.trim() === '"use client";').length;
        expect(
          duplicateDirectives,
          `${file} ne doit pas dupliquer "use client";`
        ).toBe(1);
        if (file.endsWith(".cjs")) {
          expect(
            lines[1],
            `${file} doit conserver "use strict"; en ligne 2`
          ).toBe('"use strict";');
        }
      }
    }
  });
});
