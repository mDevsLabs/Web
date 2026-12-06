/**
 * Politique de validation des fichiers importés dans la Bibliothèque / Cloud mAI.
 *
 * Réutilise `decidePublicUpload` pour les images, médias et documents standards,
 * tout en autorisant les fichiers texte/code et archives non actifs attendus par
 * l'interface de la Bibliothèque (servis avec `Content-Disposition: attachment`).
 * HTML, SVG, XML et scripts exécutables restent strictement refusés.
 */

import {
  decidePublicUpload,
  sniffRasterImageMime,
  type UploadDecision,
} from "@/lib/vibe/server/api/backend/upload-policy";

const BLOCKED_ACTIVE_EXTENSIONS = new Set([
  "bat",
  "cmd",
  "dll",
  "exe",
  "htm",
  "html",
  "msi",
  "ps1",
  "svg",
  "svgz",
  "vbs",
  "xhtml",
  "xml",
]);

const BLOCKED_ACTIVE_MIMES = new Set([
  "application/ecmascript",
  "application/javascript",
  "application/x-bat",
  "application/x-javascript",
  "application/x-msdownload",
  "application/x-sh",
  "application/xhtml+xml",
  "application/xml",
  "image/svg+xml",
  "text/html",
  "text/javascript",
  "text/xml",
]);

const TEXT_ATTACHMENT_BY_EXT: Record<string, string> = {
  c: "text/plain",
  conf: "text/plain",
  cpp: "text/plain",
  css: "text/plain",
  csv: "text/csv",
  go: "text/plain",
  h: "text/plain",
  hpp: "text/plain",
  ini: "text/plain",
  java: "text/plain",
  json: "application/json",
  jsx: "text/plain",
  kt: "text/plain",
  log: "text/plain",
  markdown: "text/markdown",
  md: "text/markdown",
  php: "text/plain",
  py: "text/plain",
  rb: "text/plain",
  rs: "text/plain",
  rtf: "text/plain",
  scss: "text/plain",
  sh: "text/plain",
  sql: "text/plain",
  swift: "text/plain",
  toml: "text/plain",
  ts: "text/plain",
  tsx: "text/plain",
  txt: "text/plain",
  yaml: "text/plain",
  yml: "text/plain",
};

const OFFICE_MIME_BY_EXT: Record<string, string> = {
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  odp: "application/vnd.oasis.opendocument.presentation",
  ods: "application/vnd.oasis.opendocument.spreadsheet",
  odt: "application/vnd.oasis.opendocument.text",
  pdf: "application/pdf",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

const ARCHIVE_MIME_BY_EXT: Record<string, string> = {
  "7z": "application/x-7z-compressed",
  bz2: "application/x-bzip2",
  gz: "application/gzip",
  rar: "application/vnd.rar",
  tar: "application/x-tar",
  tgz: "application/gzip",
  zip: "application/zip",
};

const ARCHIVE_MIMES = new Set([
  "application/gzip",
  "application/vnd.rar",
  "application/x-7z-compressed",
  "application/x-bzip2",
  "application/x-gzip",
  "application/x-rar-compressed",
  "application/x-tar",
  "application/x-zip-compressed",
  "application/zip",
]);

function extractExtension(filename: string): string {
  const dot = filename.lastIndexOf(".");
  if (dot < 0 || dot === filename.length - 1) {
    return "";
  }
  return filename
    .slice(dot + 1)
    .trim()
    .toLowerCase();
}

export function decideCloudUpload(params: {
  bytes: Uint8Array;
  declaredType: string;
  filename: string;
}): UploadDecision {
  const declared = String(params.declaredType || "")
    .split(";")[0]
    .trim()
    .toLowerCase();
  const ext = extractExtension(params.filename || "");

  if (
    BLOCKED_ACTIVE_MIMES.has(declared) ||
    BLOCKED_ACTIVE_EXTENSIONS.has(ext)
  ) {
    return { error: "Type de fichier actif non autorisé.", ok: false };
  }

  const base = decidePublicUpload({
    bytes: params.bytes,
    declaredType: declared,
    mode: "any",
  });
  if (base.ok) {
    return base;
  }

  // Image dont le MIME déclaré était absent ou générique (`application/octet-stream`) :
  // la signature binaire fait foi.
  const sniffedImage = sniffRasterImageMime(params.bytes);
  if (sniffedImage && (!declared || declared === "application/octet-stream")) {
    return { contentType: sniffedImage, disposition: "inline", ok: true };
  }

  // Jamais d'acceptation par extension si le client déclare une image invalide.
  if (declared.startsWith("image/")) {
    return base;
  }

  // Les navigateurs renvoient parfois `video/mp2t` pour les fichiers TypeScript `.ts`,
  // `text/x-*` pour le code ou un MIME vide pour `.md`, `.sql`, etc.
  const isGenericOrTextMime =
    !declared ||
    declared === "application/octet-stream" ||
    declared.startsWith("text/") ||
    (ext === "ts" && declared === "video/mp2t");

  if (isGenericOrTextMime && ext in TEXT_ATTACHMENT_BY_EXT) {
    return {
      contentType: TEXT_ATTACHMENT_BY_EXT[ext],
      disposition: "attachment",
      ok: true,
    };
  }

  if (
    (!declared || declared === "application/octet-stream") &&
    ext in OFFICE_MIME_BY_EXT
  ) {
    return {
      contentType: OFFICE_MIME_BY_EXT[ext],
      disposition: "attachment",
      ok: true,
    };
  }

  if (
    (ARCHIVE_MIMES.has(declared) ||
      !declared ||
      declared === "application/octet-stream") &&
    ext in ARCHIVE_MIME_BY_EXT
  ) {
    return {
      contentType: ARCHIVE_MIME_BY_EXT[ext],
      disposition: "attachment",
      ok: true,
    };
  }

  return base;
}
