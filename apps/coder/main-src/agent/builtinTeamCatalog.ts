import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import type {
  BuiltinTeamCatalogPayload,
  BuiltinTeamExpertSummary,
} from "../../src/teamBuiltinCatalogTypes.js";
import type { TeamExpertConfig, TeamRoleType } from "../settingsStore.js";

export const BUILTIN_TEAM_REPO_PATH = "D:\\WebstormProjects\\agency-agents";
export const BUNDLED_BUILTIN_TEAM_REL_PATH = path.join(
  "resources",
  "builtin-team",
  "agency-agents"
);

type ParsedBuiltinAgentDoc = {
  name: string;
  description: string;
  body: string;
  category: string;
  sourceRelPath: string;
  sourceKey: string;
  baseName: string;
};

type BuiltinTeamRuntimeExpert = TeamExpertConfig &
  BuiltinTeamExpertSummary & {
    systemPrompt: string;
  };

const SCAN_SKIP_DIRS = new Set([
  ".git",
  ".github",
  "examples",
  "integrations",
  "node_modules",
  "scripts",
]);

// Bornes de validation du contenu importé (CWE-829). Les prompts viennent d'un
// dépôt tiers épinglé et vérifié par empreinte à la synchronisation : le
// runtime refuse en plus tout fichier non référencé, modifié après la copie,
// ou dont la forme ne correspond pas à un document d'agent.
const INTEGRITY_FILE_NAME = "integrity.json";
const MAX_PROMPT_BYTES = 128 * 1024;
const MAX_PROMPT_CHARS = 100_000;
const MAX_NAME_CHARS = 120;
const MAX_DESCRIPTION_CHARS = 2_000;
const MAX_BUILTIN_DOCS = 500;
const CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

type IntegrityManifest = {
  commit: string;
  files: Map<string, string>;
};

/**
 * Charge le manifeste produit par `scripts/sync-builtin-team-repo.mjs`.
 *
 * Son absence n'est pas tolérée : sans lui, rien ne distingue un prompt revu
 * d'un prompt injecté, et le catalogue chargerait du contenu non vérifié au
 * lieu de le refuser (fail-closed).
 */
function readIntegrityManifest(repoPath: string): IntegrityManifest {
  const manifestPath = path.join(repoPath, INTEGRITY_FILE_NAME);
  if (!fs.existsSync(manifestPath)) {
    throw new Error(
      `Manifeste d'intégrité absent : ${manifestPath}. Resynchroniser les prompts épinglés.`
    );
  }
  const parsed = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as {
    commit?: unknown;
    files?: unknown;
  };
  if (
    typeof parsed.commit !== "string" ||
    !/^[0-9a-f]{40}$/.test(parsed.commit) ||
    !Array.isArray(parsed.files)
  ) {
    throw new Error(`Manifeste d'intégrité invalide : ${manifestPath}`);
  }
  const files = new Map<string, string>();
  for (const entry of parsed.files as Array<{
    path?: unknown;
    sha256?: unknown;
  }>) {
    if (
      typeof entry?.path !== "string" ||
      typeof entry?.sha256 !== "string" ||
      !/^[0-9a-f]{64}$/.test(entry.sha256)
    ) {
      throw new Error(`Entrée de manifeste invalide : ${manifestPath}`);
    }
    files.set(entry.path, entry.sha256);
  }
  if (files.size === 0) {
    throw new Error(`Manifeste d'intégrité vide : ${manifestPath}`);
  }
  return { commit: parsed.commit, files };
}

function sha256(buffer: Buffer): string {
  return createHash("sha256").update(buffer).digest("hex");
}

/**
 * Décode en UTF-8 strict : `Buffer.toString` remplace silencieusement les
 * octets invalides, ce qui laisserait passer un fichier binaire déguisé en
 * Markdown.
 */
function decodeUtf8Strict(buffer: Buffer): string | null {
  const text = buffer.toString("utf8");
  if (!Buffer.from(text, "utf8").equals(buffer)) {
    return null;
  }
  return text;
}

function toPosixPath(value: string): string {
  return value.replace(/\\/g, "/");
}

function isExistingDirectory(dirPath: string): boolean {
  try {
    return fs.existsSync(dirPath) && fs.statSync(dirPath).isDirectory();
  } catch {
    return false;
  }
}

function candidateBuiltinTeamRepoPaths(): string[] {
  const candidates: string[] = [];
  // `process.resourcesPath` n'existe que dans le processus Electron ; le type
  // Node du projet ne le déclare pas.
  const resourcesPathRaw = (
    process as NodeJS.Process & { resourcesPath?: unknown }
  ).resourcesPath;
  const resourcesPath =
    typeof resourcesPathRaw === "string" ? resourcesPathRaw.trim() : "";
  if (resourcesPath) {
    candidates.push(
      path.join(resourcesPath, "app.asar", BUNDLED_BUILTIN_TEAM_REL_PATH)
    );
    candidates.push(path.join(resourcesPath, BUNDLED_BUILTIN_TEAM_REL_PATH));
    candidates.push(path.join(resourcesPath, "builtin-team", "agency-agents"));
  }
  const moduleDir =
    typeof import.meta.dirname === "string" ? import.meta.dirname : "";
  if (moduleDir) {
    candidates.push(
      path.resolve(moduleDir, "..", BUNDLED_BUILTIN_TEAM_REL_PATH)
    );
    candidates.push(
      path.resolve(moduleDir, "..", "..", BUNDLED_BUILTIN_TEAM_REL_PATH)
    );
  }
  candidates.push(path.resolve(process.cwd(), BUNDLED_BUILTIN_TEAM_REL_PATH));
  candidates.push(path.resolve(BUILTIN_TEAM_REPO_PATH));
  return [...new Set(candidates.map((candidate) => path.resolve(candidate)))];
}

export function resolveBuiltinTeamRepoPath(
  preferredPath = BUILTIN_TEAM_REPO_PATH
): string {
  const preferred = path.resolve(preferredPath);
  const defaultExternal = path.resolve(BUILTIN_TEAM_REPO_PATH);
  const candidates =
    preferred === defaultExternal
      ? [...candidateBuiltinTeamRepoPaths(), preferred]
      : [preferred, ...candidateBuiltinTeamRepoPaths()];
  return (
    candidates.find((candidate) => isExistingDirectory(candidate)) ?? preferred
  );
}

function slugify(value: string): string {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function parseFrontmatterDocument(
  text: string
): { meta: Record<string, string>; body: string } | null {
  if (!text.startsWith("---")) {
    return null;
  }
  const endMarker = "\n---";
  const end = text.indexOf(endMarker, 3);
  if (end < 0) {
    return null;
  }
  const rawMeta = text.slice(3, end).trim();
  const body = text.slice(end + endMarker.length).trim();
  const meta: Record<string, string> = {};
  for (const line of rawMeta.split(/\r?\n/)) {
    const match = /^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/.exec(line.trim());
    if (!match) {
      continue;
    }
    meta[match[1]!] = match[2]!.replace(/^["']|["']$/g, "").trim();
  }
  return { body, meta };
}

function listMarkdownFiles(root: string, currentDir = root): string[] {
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (SCAN_SKIP_DIRS.has(entry.name)) {
        continue;
      }
      files.push(...listMarkdownFiles(root, path.join(currentDir, entry.name)));
      continue;
    }
    if (!entry.isFile() || path.extname(entry.name).toLowerCase() !== ".md") {
      continue;
    }
    files.push(path.join(currentDir, entry.name));
  }
  return files;
}

function readBuiltinAgentDocs(repoPath: string): ParsedBuiltinAgentDoc[] {
  if (!fs.existsSync(repoPath) || !fs.statSync(repoPath).isDirectory()) {
    throw new Error(`Built-in team repository not found: ${repoPath}`);
  }
  const integrity = readIntegrityManifest(repoPath);
  const docs: ParsedBuiltinAgentDoc[] = [];
  for (const fullPath of listMarkdownFiles(repoPath)) {
    if (docs.length >= MAX_BUILTIN_DOCS) {
      throw new Error(
        `Catalogue intégré trop volumineux (> ${MAX_BUILTIN_DOCS} documents).`
      );
    }
    const relPath = toPosixPath(path.relative(repoPath, fullPath));
    const expectedDigest = integrity.files.get(relPath);
    if (!expectedDigest) {
      console.warn(
        `[builtin-team] fichier ignoré (absent du manifeste) : ${relPath}`
      );
      continue;
    }
    const buffer = fs.readFileSync(fullPath);
    if (buffer.length === 0 || buffer.length > MAX_PROMPT_BYTES) {
      console.warn(
        `[builtin-team] fichier ignoré (taille ${buffer.length} octets) : ${relPath}`
      );
      continue;
    }
    if (sha256(buffer) !== expectedDigest) {
      console.warn(
        `[builtin-team] fichier ignoré (empreinte divergente) : ${relPath}`
      );
      continue;
    }
    const text = decodeUtf8Strict(buffer);
    if (text === null) {
      console.warn(
        `[builtin-team] fichier ignoré (UTF-8 invalide) : ${relPath}`
      );
      continue;
    }
    if (CONTROL_CHARS.test(text)) {
      console.warn(
        `[builtin-team] fichier ignoré (caractères de contrôle) : ${relPath}`
      );
      continue;
    }
    const parsed = parseFrontmatterDocument(text);
    if (!parsed) {
      continue;
    }
    const name = String(parsed.meta.name ?? "").trim();
    const description = String(parsed.meta.description ?? "").trim();
    const body = String(parsed.body ?? "").trim();
    if (!name || !description || !body) {
      continue;
    }
    if (
      name.length > MAX_NAME_CHARS ||
      description.length > MAX_DESCRIPTION_CHARS ||
      body.length > MAX_PROMPT_CHARS
    ) {
      console.warn(
        `[builtin-team] fichier ignoré (métadonnées hors bornes) : ${relPath}`
      );
      continue;
    }
    docs.push({
      baseName: path.basename(relPath, ".md"),
      body,
      category: toPosixPath(path.dirname(relPath)),
      description,
      name,
      sourceKey: relPath.replace(/\.md$/i, ""),
      sourceRelPath: relPath,
    });
  }
  return docs;
}

function classifyBuiltinRole(doc: ParsedBuiltinAgentDoc): TeamRoleType {
  if (doc.baseName === "agents-orchestrator") {
    return "team_lead";
  }
  if (doc.baseName === "engineering-frontend-developer") {
    return "frontend";
  }
  if (doc.baseName === "engineering-backend-architect") {
    return "backend";
  }
  if (
    doc.baseName === "engineering-code-reviewer" ||
    doc.baseName === "testing-reality-checker"
  ) {
    return "reviewer";
  }
  if (
    doc.category.startsWith("testing") ||
    doc.baseName.includes("qa") ||
    doc.baseName.includes("tester") ||
    /\bqa\b|tester|testing/i.test(doc.name)
  ) {
    return "qa";
  }
  return "custom";
}

function preferredAssignmentKey(doc: ParsedBuiltinAgentDoc): string {
  switch (doc.baseName) {
    case "agents-orchestrator":
      return "team_lead";
    case "engineering-frontend-developer":
      return "frontend";
    case "engineering-backend-architect":
      return "backend";
    case "engineering-code-reviewer":
      return "code_reviewer";
    case "testing-reality-checker":
      return "reality_checker";
    default:
      return slugify(doc.baseName);
  }
}

function buildBuiltinExperts(repoPath: string): BuiltinTeamRuntimeExpert[] {
  const docs = readBuiltinAgentDocs(repoPath);
  const usedAssignmentKeys = new Set<string>();
  const experts = docs.map((doc) => {
    const roleType = classifyBuiltinRole(doc);
    const preferredKey = preferredAssignmentKey(doc);
    let assignmentKey = preferredKey;
    if (usedAssignmentKeys.has(assignmentKey)) {
      assignmentKey = slugify(doc.sourceKey);
    }
    usedAssignmentKeys.add(assignmentKey);
    return {
      assignmentKey,
      category: doc.category,
      enabled: true,
      id: `builtin-${slugify(doc.sourceKey)}`,
      name: doc.name,
      roleType,
      sourceRelPath: doc.sourceRelPath,
      summary: doc.description,
      systemPrompt: doc.body,
    };
  });

  const roleOrder: Record<TeamRoleType, number> = {
    backend: 2,
    custom: 5,
    frontend: 1,
    qa: 3,
    reviewer: 4,
    team_lead: 0,
  };

  return experts.sort((left, right) => {
    const roleDiff = roleOrder[left.roleType] - roleOrder[right.roleType];
    if (roleDiff !== 0) {
      return roleDiff;
    }
    return left.name.localeCompare(right.name);
  });
}

export function listBuiltinTeamExperts(
  repoPath = BUILTIN_TEAM_REPO_PATH
): BuiltinTeamRuntimeExpert[] {
  try {
    return buildBuiltinExperts(resolveBuiltinTeamRepoPath(repoPath));
  } catch (error) {
    // Fail-closed : un catalogue non vérifiable ne doit jamais alimenter les
    // `systemPrompt` des agents. Le détail est journalisé pour le diagnostic.
    console.error(
      "[builtin-team] catalogue intégré indisponible:",
      error instanceof Error ? error.message : error
    );
    return [];
  }
}

export function getBuiltinTeamCatalogPayload(
  repoPath = BUILTIN_TEAM_REPO_PATH
): BuiltinTeamCatalogPayload {
  const resolvedRepoPath = resolveBuiltinTeamRepoPath(repoPath);
  try {
    // Appel direct : contrairement à `listBuiltinTeamExperts`, le diagnostic du
    // catalogue doit remonter l'erreur au lieu de renvoyer une liste vide.
    const experts = buildBuiltinExperts(resolvedRepoPath);
    return {
      experts: experts.map<BuiltinTeamExpertSummary>((expert) => ({
        assignmentKey: expert.assignmentKey ?? "",
        category: expert.category,
        id: expert.id,
        name: expert.name,
        roleType: expert.roleType,
        sourceRelPath: expert.sourceRelPath,
        summary: expert.summary,
      })),
      loadedAt: Date.now(),
      ok: true,
      repoPath: resolvedRepoPath,
    };
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : String(error),
      experts: [],
      loadedAt: Date.now(),
      ok: false,
      repoPath: resolvedRepoPath,
    };
  }
}
