import "server-only";

import { segmentMarkdownToSlides } from "@/lib/export/presentation-slides";
import { isCloudflareRuntime } from "@/lib/runtime/platform";

/**
 * Rendu PDF paysage 16:9 (`960 × 540 pt`) d'une Page mAI segmentée en
 * diapositives, réutilisant `pdfkit` déjà présent dans le dépôt (zéro nouvelle
 * dépendance). Palette achromatique du design system (`#0a0a0a`, `#fafafa`,
 * `#71717a`).
 */

function pdfSafeText(input: string): string {
  // pdfkit utilise WinAnsi avec les polices standard Helvetica/Courier : on
  // normalise les espaces insécables et remplace les glyphes hors Latin-1.
  return input
    .replace(/\u202f|\u00a0/g, " ")
    .replace(/[«»]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[–—]/g, "-")
    .replace(/…/g, "...")
    .replace(/[^\x20-\x7e\xa0-\xff\n\t]/g, "");
}

export async function markdownToPresentationPdf(
  markdown: string,
  title = "Présentation"
): Promise<Uint8Array> {
  if (isCloudflareRuntime()) {
    throw new Error(
      "L'export PDF de présentation n'est pas disponible sur cet environnement Cloudflare Workers."
    );
  }
  const slides = segmentMarkdownToSlides(markdown, title);
  const { default: PDFDocument } = await import("pdfkit");

  return await new Promise<Uint8Array>((resolve, reject) => {
    const doc = new PDFDocument({
      autoFirstPage: false,
      info: {
        Creator: "mAI Web",
        Title: pdfSafeText(title),
      },
      margin: 56,
      size: [960, 540],
    });

    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(new Uint8Array(Buffer.concat(chunks))));
    doc.on("error", reject);

    const total = slides.length;

    for (const slide of slides) {
      doc.addPage({ margin: 56, size: [960, 540] });

      if (slide.index === 0) {
        // Diapositive de titre achromatique sombre (design system mAI)
        doc.rect(0, 0, 960, 540).fill("#0a0a0a");
        doc
          .fillColor("#fafafa")
          .font("Helvetica-Bold")
          .fontSize(34)
          .text(pdfSafeText(slide.title), 72, 160, { width: 816 });

        if (slide.blocks.length > 0) {
          const lead = slide.blocks
            .slice(0, 2)
            .map((b) =>
              b.kind === "list"
                ? b.items
                    .slice(0, 4)
                    .map((it) => `• ${it}`)
                    .join("\n")
                : b.text
            )
            .join("\n\n");
          doc
            .moveDown(1)
            .fillColor("#a1a1aa")
            .font("Helvetica")
            .fontSize(15)
            .text(pdfSafeText(lead.slice(0, 480)), 72, undefined, {
              width: 816,
            });
        }

        doc
          .fillColor("#71717a")
          .font("Helvetica")
          .fontSize(11)
          .text(`mAI Pages  •  1 / ${total}`, 72, 492, {
            align: "right",
            width: 816,
          });
        continue;
      }

      // Diapositive de contenu claire achromatique
      doc.rect(0, 0, 960, 540).fill("#fafafa");
      doc
        .fillColor("#0a0a0a")
        .font("Helvetica-Bold")
        .fontSize(slide.level === 1 ? 26 : 22)
        .text(pdfSafeText(slide.title), 64, 48, { width: 832 });

      doc
        .moveTo(64, 92)
        .lineTo(896, 92)
        .strokeColor("#e4e4e7")
        .lineWidth(1)
        .stroke();

      let cursorY = 112;
      const maxY = 468;

      for (const block of slide.blocks) {
        if (cursorY >= maxY) {
          break;
        }
        if (block.kind === "code") {
          const codeText = pdfSafeText(block.text.slice(0, 900));
          const boxHeight = Math.min(
            maxY - cursorY,
            Math.max(48, codeText.split("\n").length * 14 + 20)
          );
          doc.roundedRect(64, cursorY, 832, boxHeight, 8).fill("#18181b");
          doc
            .fillColor("#f4f4f5")
            .font("Courier")
            .fontSize(11)
            .text(codeText, 78, cursorY + 10, {
              height: boxHeight - 16,
              width: 804,
            });
          cursorY += boxHeight + 14;
        } else if (block.kind === "list") {
          doc.fillColor("#18181b").font("Helvetica").fontSize(14);
          for (const item of block.items) {
            if (cursorY >= maxY) break;
            const safeItem = pdfSafeText(`•  ${item}`);
            doc.text(safeItem, 72, cursorY, { width: 816 });
            cursorY = doc.y + 6;
          }
          cursorY += 8;
        } else {
          doc
            .fillColor("#27272a")
            .font("Helvetica")
            .fontSize(14)
            .text(pdfSafeText(block.text.slice(0, 1200)), 64, cursorY, {
              height: maxY - cursorY,
              width: 832,
            });
          cursorY = doc.y + 12;
        }
      }

      doc
        .fillColor("#71717a")
        .font("Helvetica")
        .fontSize(11)
        .text(`${slide.index + 1} / ${total}`, 64, 492, {
          align: "right",
          width: 832,
        });
    }

    doc.end();
  });
}
