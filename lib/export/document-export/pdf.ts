/**
 * Export PDF (via `pdfkit`, importé dynamiquement) depuis du Markdown.
 */

import { PAGE_TONE_HEX, pdfFontName } from "@/lib/pages/style";
import { isCloudflareRuntime } from "@/lib/runtime/platform";
import { type InlineRun, markdownBlocks } from "./shared";

/** Polices standard PDF (WinAnsi) : les accents français passent, pas les emoji. */
function pdfSafe(value: string): string {
  let out = "";
  for (const char of value) {
    if (char === "œ") {
      out += "oe";
      continue;
    }
    if (char === "Œ") {
      out += "OE";
      continue;
    }
    if (char === "æ") {
      out += "ae";
      continue;
    }
    if (char === "Æ") {
      out += "AE";
      continue;
    }
    if (char === "«" || char === "»") {
      out += '"';
      continue;
    }
    const code = char.codePointAt(0) ?? 0;
    if (code === 0x20_18 || code === 0x20_19) {
      out += "'";
      continue;
    }
    if (code === 0x20_1c || code === 0x20_1d) {
      out += '"';
      continue;
    }
    if (code === 0x20_13 || code === 0x20_14) {
      out += "-";
      continue;
    }
    if (code === 0x20_26) {
      out += "...";
      continue;
    }
    if (code === 0x00_a0) {
      out += " ";
      continue;
    }
    if (code === 10 || code === 13 || (code >= 32 && code <= 255)) {
      out += char;
      continue;
    }
    out += "·";
  }
  return out;
}

type PdfDoc = {
  end: () => void;
  fillColor: (color: string) => PdfDoc;
  font: (name: string) => PdfDoc;
  fontSize: (size: number) => PdfDoc;
  info: { Title?: string };
  moveDown: (lines?: number) => PdfDoc;
  on: (event: string, listener: (...args: never[]) => void) => PdfDoc;
  text: (
    value: string,
    options?: {
      continued?: boolean;
      indent?: number;
      link?: string;
      underline?: boolean;
    }
  ) => PdfDoc;
};

function writePdfRuns(
  doc: PdfDoc,
  runs: InlineRun[],
  size: number,
  weight: "bold" | "italic" | "regular",
  options?: { indent?: number }
) {
  const visible = runs.filter((run) => run.text.length > 0);
  if (visible.length === 0) {
    doc
      .fillColor("#1A1A1A")
      .font(pdfFontName(null, weight))
      .fontSize(size)
      .text("");
    return;
  }
  visible.forEach((run, index) => {
    const effectiveWeight: "bold" | "italic" | "regular" = run.bold
      ? "bold"
      : run.italic
        ? "italic"
        : weight;
    doc
      .fillColor(run.tone ? `#${PAGE_TONE_HEX[run.tone]}` : "#1A1A1A")
      .font(pdfFontName(run.font, effectiveWeight))
      .fontSize(size)
      .text(pdfSafe(run.text), {
        continued: index < visible.length - 1,
        indent: index === 0 ? options?.indent : undefined,
        ...(run.link ? { link: run.link, underline: true } : {}),
      });
  });
}

export async function markdownToPdf(
  markdown: string,
  title?: string
): Promise<Uint8Array> {
  if (isCloudflareRuntime()) {
    throw new Error(
      "L'export PDF n'est pas disponible sur cet environnement Cloudflare Workers."
    );
  }
  const imported = (await import("pdfkit")) as unknown as {
    default?: new (options?: { margin?: number; size?: string }) => PdfDoc;
  };
  const Ctor =
    imported.default ??
    (imported as unknown as new (options?: {
      margin?: number;
      size?: string;
    }) => PdfDoc);
  const doc = new Ctor({ margin: 56, size: "A4" });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (chunk) => {
      chunks.push(chunk);
    });
    doc.on("end", () => {
      resolve(Buffer.concat(chunks));
    });
    doc.on("error", (error) => {
      reject(error);
    });
  });

  const headingMatch = /^#\s+(.+)$/m.exec(markdown ?? "");
  const docTitle =
    title ?? (headingMatch ? headingMatch[1].trim() : "Document");
  doc.info.Title = pdfSafe(docTitle);

  const blocks = markdownBlocks(markdown);
  if (blocks.length === 0) {
    doc.font("Helvetica").fontSize(11).text("");
  }
  for (const block of blocks) {
    if (block.type === "heading") {
      const size = block.level === 1 ? 20 : block.level === 2 ? 16 : 13;
      writePdfRuns(doc, block.runs, size, "bold");
      doc.moveDown(0.4);
    } else if (block.type === "paragraph") {
      writePdfRuns(doc, block.runs, 11, "regular");
      doc.moveDown(0.6);
    } else if (block.type === "quote") {
      writePdfRuns(doc, block.runs, 11, "italic", { indent: 16 });
      doc.moveDown(0.6);
    } else if (block.type === "code") {
      doc
        .fillColor("#1A1A1A")
        .font("Courier")
        .fontSize(9)
        .text(pdfSafe(block.text));
      doc.moveDown(0.6);
    } else if (block.type === "list") {
      block.items.forEach((item, index) => {
        const prefix = block.ordered ? `${index + 1}. ` : "• ";
        writePdfRuns(
          doc,
          [{ font: null, text: prefix, tone: null }, ...item],
          11,
          "regular",
          { indent: 12 }
        );
      });
      doc.moveDown(0.6);
    } else if (block.type === "table") {
      for (const row of block.rows) {
        const cells = row.flatMap((cell, index) => [
          ...(index > 0
            ? [{ font: null, text: "  |  ", tone: null } satisfies InlineRun]
            : []),
          ...cell,
        ]);
        writePdfRuns(doc, cells, 10, "regular");
      }
      doc.moveDown(0.6);
    } else if (block.type === "hr") {
      doc.moveDown(0.3);
      doc.font("Helvetica").fontSize(11).text("―");
      doc.moveDown(0.3);
    }
  }

  doc.end();
  const buffer = await done;
  return new Uint8Array(
    buffer.buffer.slice(
      buffer.byteOffset,
      buffer.byteOffset + buffer.byteLength
    ) as ArrayBuffer
  );
}
