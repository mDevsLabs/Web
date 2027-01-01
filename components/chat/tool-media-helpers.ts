/**
 * Utilitaires purs et sûrs côté client pour le rendu isolé (<img>) et
 * l'export SVG/PNG des cartes d'outils (graphiques, codes QR).
 *
 * Aucun `dangerouslySetInnerHTML` n'est utilisé dans ces cartes : les SVG sont
 * assainis par `sanitizeSvg` (DOMPurify) puis chargés via une URL `data:` dans
 * une balise `<img>`, ce qui empêche toute exécution de script et toute fuite
 * de style dans la page.
 */

const SAFE_DATA_IMAGE_RE =
  /^data:image\/(?:png|svg\+xml);base64,[A-Za-z0-9+/=]+$/;

export function isSafeDataImageUrl(raw: unknown): raw is string {
  if (typeof raw !== "string") {
    return false;
  }
  const trimmed = raw.trim();
  return SAFE_DATA_IMAGE_RE.test(trimmed);
}

export function slugifyFilename(value: string, fallback = "visuel"): string {
  return (
    value
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "")
      .slice(0, 60) || fallback
  );
}

export function readSvgDimensions(
  svg: string,
  fallback = { height: 360, width: 600 }
): { height: number; width: number } {
  const viewBox = svg.match(
    /\bviewBox\s*=\s*["']\s*[-\d.]+\s+[-\d.]+\s+([\d.]+)\s+([\d.]+)\s*["']/i
  );
  if (viewBox) {
    const w = Number(viewBox[1]);
    const h = Number(viewBox[2]);
    if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
      return { height: Math.round(h), width: Math.round(w) };
    }
  }
  const widthMatch = svg.match(/\bwidth\s*=\s*["']([\d.]+)(?:px)?["']/i);
  const heightMatch = svg.match(/\bheight\s*=\s*["']([\d.]+)(?:px)?["']/i);
  const w = widthMatch ? Number(widthMatch[1]) : Number.NaN;
  const h = heightMatch ? Number(heightMatch[1]) : Number.NaN;
  if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
    return { height: Math.round(h), width: Math.round(w) };
  }
  return fallback;
}

export function ensureSvgXmlns(sanitizedSvg: string): string {
  const trimmed = sanitizedSvg.trim();
  if (!trimmed || !/<svg\b/i.test(trimmed)) {
    return "";
  }
  return trimmed.replace(/<svg\b([^>]*)>/i, (full, attrs: string) =>
    /\bxmlns\s*=/.test(attrs)
      ? full
      : `<svg xmlns="http://www.w3.org/2000/svg"${attrs}>`
  );
}

export function svgToDataUrl(sanitizedSvg: string): string | null {
  const withXmlns = ensureSvgXmlns(sanitizedSvg);
  if (!withXmlns) {
    return null;
  }
  const utf8Bytes = new TextEncoder().encode(withXmlns);
  let binary = "";
  for (const byte of utf8Bytes) {
    binary += String.fromCharCode(byte);
  }
  const base64 = btoa(binary);
  return `data:image/svg+xml;base64,${base64}`;
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function exportSvgAsPng(params: {
  fallbackDimensions?: { height: number; width: number };
  filename: string;
  sanitizedSvg: string;
  scale?: number;
}): Promise<void> {
  const dataUrl = svgToDataUrl(params.sanitizedSvg);
  if (!dataUrl) {
    throw new Error("SVG invalide ou vide.");
  }
  const dims = readSvgDimensions(
    params.sanitizedSvg,
    params.fallbackDimensions
  );
  const scale = params.scale ?? 2;
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error("Rendu PNG impossible."));
    img.src = dataUrl;
  });

  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, dims.width * scale);
  canvas.height = Math.max(1, dims.height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas indisponible.");
  }
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/png")
  );
  if (!blob) {
    throw new Error("Export PNG impossible.");
  }
  downloadBlob(blob, params.filename);
}

export async function downloadDataUrlAsFile(
  dataUrl: string,
  filename: string
): Promise<void> {
  if (!isSafeDataImageUrl(dataUrl)) {
    throw new Error("Format d'image non autorisé.");
  }
  const response = await fetch(dataUrl);
  const blob = await response.blob();
  downloadBlob(blob, filename);
}
