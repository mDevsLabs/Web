import type { BundledLanguage } from "shiki";

export type ResolvedFileLanguage = {
  isJson: boolean;
  isMarkdown: boolean;
  label: string;
  shikiLang: BundledLanguage | null;
};

const EXACT_FILENAME_MAP: Record<
  string,
  { label: string; shikiLang: BundledLanguage }
> = {
  dockerfile: { label: "Dockerfile", shikiLang: "dockerfile" },
  makefile: { label: "Makefile", shikiLang: "makefile" },
  "bunfig.toml": { label: "TOML", shikiLang: "toml" },
  "cargo.toml": { label: "TOML", shikiLang: "toml" },
  "cmakelists.txt": { label: "CMake", shikiLang: "cmake" },
};

const EXTENSION_MAP: Record<
  string,
  {
    isJson?: boolean;
    isMarkdown?: boolean;
    label: string;
    shikiLang: BundledLanguage;
  }
> = {
  bash: { label: "Bash", shikiLang: "bash" },
  c: { label: "C", shikiLang: "c" },
  cjs: { label: "JavaScript", shikiLang: "javascript" },
  cpp: { label: "C++", shikiLang: "cpp" },
  cs: { label: "C#", shikiLang: "csharp" },
  css: { label: "CSS", shikiLang: "css" },
  cts: { label: "TypeScript", shikiLang: "typescript" },
  diff: { label: "Diff", shikiLang: "diff" },
  go: { label: "Go", shikiLang: "go" },
  gql: { label: "GraphQL", shikiLang: "graphql" },
  graphql: { label: "GraphQL", shikiLang: "graphql" },
  h: { label: "C/C++", shikiLang: "c" },
  hpp: { label: "C++", shikiLang: "cpp" },
  htm: { label: "HTML", shikiLang: "html" },
  html: { label: "HTML", shikiLang: "html" },
  ini: { label: "INI", shikiLang: "ini" },
  java: { label: "Java", shikiLang: "java" },
  js: { label: "JavaScript", shikiLang: "javascript" },
  json: { isJson: true, label: "JSON", shikiLang: "json" },
  jsonc: { label: "JSONC", shikiLang: "jsonc" },
  jsx: { label: "JSX", shikiLang: "jsx" },
  kt: { label: "Kotlin", shikiLang: "kotlin" },
  less: { label: "Less", shikiLang: "less" },
  lua: { label: "Lua", shikiLang: "lua" },
  md: { isMarkdown: true, label: "Markdown", shikiLang: "markdown" },
  mdx: { isMarkdown: true, label: "MDX", shikiLang: "mdx" },
  mjs: { label: "JavaScript", shikiLang: "javascript" },
  mts: { label: "TypeScript", shikiLang: "typescript" },
  patch: { label: "Diff", shikiLang: "diff" },
  php: { label: "PHP", shikiLang: "php" },
  prisma: { label: "Prisma", shikiLang: "prisma" },
  ps1: { label: "PowerShell", shikiLang: "powershell" },
  py: { label: "Python", shikiLang: "python" },
  rb: { label: "Ruby", shikiLang: "ruby" },
  rs: { label: "Rust", shikiLang: "rust" },
  sass: { label: "Sass", shikiLang: "sass" },
  scss: { label: "SCSS", shikiLang: "scss" },
  sh: { label: "Shell", shikiLang: "bash" },
  sql: { label: "SQL", shikiLang: "sql" },
  svelte: { label: "Svelte", shikiLang: "svelte" },
  svg: { label: "SVG", shikiLang: "xml" },
  swift: { label: "Swift", shikiLang: "swift" },
  toml: { label: "TOML", shikiLang: "toml" },
  ts: { label: "TypeScript", shikiLang: "typescript" },
  tsx: { label: "TSX", shikiLang: "tsx" },
  vue: { label: "Vue", shikiLang: "vue" },
  xml: { label: "XML", shikiLang: "xml" },
  yaml: { label: "YAML", shikiLang: "yaml" },
  yml: { label: "YAML", shikiLang: "yaml" },
  zsh: { label: "Zsh", shikiLang: "bash" },
};

/**
 * Résout le langage Shiki et les capacités d'aperçu (Markdown, JSON) à partir
 * du nom d'un fichier dans l'explorateur distant.
 */
export function resolveFileLanguage(fileName: string): ResolvedFileLanguage {
  const base = fileName.split("/").at(-1)?.trim() ?? "";
  const lower = base.toLowerCase();

  const exact = EXACT_FILENAME_MAP[lower];
  if (exact) {
    return {
      isJson: false,
      isMarkdown: false,
      label: exact.label,
      shikiLang: exact.shikiLang,
    };
  }

  if (lower.startsWith("dockerfile.")) {
    return {
      isJson: false,
      isMarkdown: false,
      label: "Dockerfile",
      shikiLang: "dockerfile",
    };
  }

  const dotIdx = lower.lastIndexOf(".");
  if (dotIdx > 0 && dotIdx < lower.length - 1) {
    const ext = lower.slice(dotIdx + 1);
    const mapped = EXTENSION_MAP[ext];
    if (mapped) {
      return {
        isJson: Boolean(mapped.isJson),
        isMarkdown: Boolean(mapped.isMarkdown),
        label: mapped.label,
        shikiLang: mapped.shikiLang,
      };
    }
  }

  return {
    isJson: false,
    isMarkdown: false,
    label: "Texte",
    shikiLang: null,
  };
}

/**
 * Détecte heuristiquement un contenu binaire (présence d'octets nuls ou forte
 * proportion de caractères de contrôle non imprimables dans l'en-tête).
 */
export function isLikelyBinaryContent(content: string): boolean {
  if (!content) return false;
  const sampleLength = Math.min(content.length, 4096);
  let suspicious = 0;
  for (let i = 0; i < sampleLength; i += 1) {
    const code = content.charCodeAt(i);
    if (code === 0) {
      return true;
    }
    if (code < 32 && code !== 9 && code !== 10 && code !== 13 && code !== 12) {
      suspicious += 1;
    }
  }
  return suspicious / sampleLength > 0.1;
}

/**
 * Formate une taille en octets en français lisible (`o`, `Ko`, `Mo`).
 */
export function formatExplorerBytes(bytes?: number | null): string {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes < 0) {
    return "";
  }
  if (bytes < 1024) {
    return `${bytes} o`;
  }
  if (bytes < 1024 * 1024) {
    const kb = bytes / 1024;
    return `${kb >= 100 ? Math.round(kb) : kb.toFixed(1).replace(".", ",")} Ko`;
  }
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(2).replace(".", ",")} Mo`;
}

export type InFileMatch = {
  end: number;
  lineIndex: number;
  start: number;
};

/**
 * Recherche insensible à la casse dans un fichier texte découpé par lignes.
 * Plafonne à 500 occurrences pour garder l'interface fluide sur les gros logs.
 */
export function findInFileMatches(
  lines: readonly string[],
  query: string,
  maxMatches = 500
): InFileMatch[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const matches: InFileMatch[] = [];
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const lowerLine = lines[lineIndex].toLowerCase();
    let offset = 0;
    while (offset <= lowerLine.length - needle.length) {
      const idx = lowerLine.indexOf(needle, offset);
      if (idx === -1) break;
      matches.push({ end: idx + needle.length, lineIndex, start: idx });
      if (matches.length >= maxMatches) {
        return matches;
      }
      offset = idx + needle.length;
    }
  }
  return matches;
}

/**
 * Tente de reformater un contenu JSON valide avec indentation lisible.
 */
export function tryPrettyFormatJson(content: string): string | null {
  try {
    const parsed: unknown = JSON.parse(content);
    return JSON.stringify(parsed, null, 2);
  } catch {
    return null;
  }
}
