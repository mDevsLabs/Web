/**
 * Stub léger utilisé uniquement sur cible Cloudflare Workers
 * (`BUILD_TARGET=cloudflare`) via `turbopack.resolveAlias` dans `next.config.ts`
 * pour empêcher OpenNext/esbuild d'embarquer des modules natifs ou lourds
 * inactifs sur Workers (`pdfkit`, `pdf-parse`, `nodemailer`, `sharp`).
 */

function unsupportedOnCloudflare(): never {
  throw new Error(
    "Ce module natif n'est pas disponible sur Cloudflare Workers."
  );
}

export const PDFParse = function PdfParseStub(): never {
  return unsupportedOnCloudflare();
};

export function createTransport(): never {
  return unsupportedOnCloudflare();
}

export default unsupportedOnCloudflare;
