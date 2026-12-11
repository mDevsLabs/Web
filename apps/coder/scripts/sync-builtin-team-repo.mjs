import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Le dépôt tiers `agency-agents` alimente les `systemPrompt` des agents Coder :
// une compromission de sa branche par défaut injecterait des instructions
// arbitraires dans chaque installateur distribué (CWE-829). La source est donc
// épinglée sur un commit immuable ET sur les empreintes SHA-256 des fichiers
// Markdown revus : le build échoue dès qu'un octet diffère. Le manifeste est
// versionné (builtin-team-integrity.json), pas généré depuis la source, sinon
// il n'attesterait rien.

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, "..");
const manifestPath = path.join(__dirname, "builtin-team-integrity.json");
const configuredSource = (process.env.ASYNC_BUILTIN_TEAM_SOURCE ?? "").trim();
const allowUnpinned = process.env.ASYNC_BUILTIN_TEAM_ALLOW_UNPINNED === "true";
const fallbackSourceRoots = [
  path.resolve(projectRoot, "..", "agency-agents"),
  path.resolve(projectRoot, "..", "..", "agency-agents"),
  path.resolve(projectRoot, "..", "..", "..", "agency-agents"),
  path.resolve("D:\\WebstormProjects\\agency-agents"),
];
const sourceCandidates = configuredSource
  ? [path.resolve(configuredSource)]
  : fallbackSourceRoots;

const targetRoot = path.join(
  projectRoot,
  "resources",
  "builtin-team",
  "agency-agents"
);

const SKIP_DIRS = new Set([
  ".git",
  ".github",
  "examples",
  "integrations",
  "node_modules",
  "scripts",
]);

function fail(message) {
  console.error(`[builtin-team] ${message}`);
  process.exit(1);
}

function readManifest() {
  let raw;
  try {
    raw = fs.readFileSync(manifestPath, "utf8");
  } catch {
    fail(`manifeste d'intégrité introuvable : ${manifestPath}`);
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    fail(`manifeste d'intégrité illisible : ${manifestPath}`);
  }
  if (
    typeof parsed?.repository !== "string" ||
    !/^[0-9a-f]{40}$/.test(String(parsed?.commit ?? "")) ||
    !Array.isArray(parsed?.files)
  ) {
    fail("manifeste d'intégrité invalide (repository, commit 40 hex, files)");
  }
  const expected = new Map();
  for (const entry of parsed.files) {
    if (
      typeof entry?.path !== "string" ||
      !/^[0-9a-f]{64}$/.test(String(entry?.sha256 ?? ""))
    ) {
      fail("entrée de manifeste invalide : chemin ou empreinte SHA-256");
    }
    expected.set(entry.path, entry.sha256);
  }
  if (expected.size === 0) {
    fail("manifeste d'intégrité vide : aucun prompt revu");
  }
  return { commit: parsed.commit, expected, repository: parsed.repository };
}

function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

function cleanDir(dirPath) {
  fs.rmSync(dirPath, { force: true, recursive: true });
  fs.mkdirSync(dirPath, { recursive: true });
}

function shouldCopyFile(fullPath) {
  return path.extname(fullPath).toLowerCase() === ".md";
}

function sha256(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

function verifyPinnedCommit(sourceRoot, pinnedCommit) {
  let head = "";
  try {
    head = execFileSync("git", ["-C", sourceRoot, "rev-parse", "HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    if (allowUnpinned) {
      console.warn(
        `[builtin-team] AVERTISSEMENT : source non versionnée (${sourceRoot}) acceptée car ASYNC_BUILTIN_TEAM_ALLOW_UNPINNED=true. Aucun installateur ne doit être distribué depuis cette copie.`
      );
      return;
    }
    fail(
      `impossible de vérifier le commit de ${sourceRoot}. Le build exige un checkout git épinglé sur ${pinnedCommit}.`
    );
  }
  if (head !== pinnedCommit) {
    if (allowUnpinned) {
      console.warn(
        `[builtin-team] AVERTISSEMENT : commit ${head} != ${pinnedCommit} accepté car ASYNC_BUILTIN_TEAM_ALLOW_UNPINNED=true (développement local uniquement).`
      );
      return;
    }
    fail(
      `commit récupéré ${head} != commit épinglé ${pinnedCommit}. Refus d'injecter des prompts non revus.`
    );
  }
}

function copyDocs(sourceDir, destDir, expected, copied, errors) {
  ensureDir(destDir);
  for (const entry of fs.readdirSync(sourceDir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) {
        continue;
      }
      copyDocs(
        path.join(sourceDir, entry.name),
        path.join(destDir, entry.name),
        expected,
        copied,
        errors
      );
      continue;
    }
    if (!entry.isFile()) {
      continue;
    }
    const sourceFile = path.join(sourceDir, entry.name);
    if (!shouldCopyFile(sourceFile)) {
      continue;
    }
    const relPath = path
      .relative(sourceRoot, sourceFile)
      .split(path.sep)
      .join("/");
    const buffer = fs.readFileSync(sourceFile);
    const digest = sha256(buffer);
    const expectedDigest = expected.get(relPath);
    if (!expectedDigest) {
      errors.push(`${relPath} : fichier absent du manifeste`);
      continue;
    }
    if (digest !== expectedDigest) {
      errors.push(
        `${relPath} : empreinte ${digest} != ${expectedDigest} attendue`
      );
      continue;
    }
    ensureDir(destDir);
    fs.writeFileSync(path.join(destDir, entry.name), buffer);
    copied.push({ path: relPath, sha256: digest, bytes: buffer.length });
  }
}

const manifest = readManifest();

const sourceRoot = sourceCandidates.find((candidate) => {
  if (!fs.existsSync(candidate)) {
    return false;
  }
  try {
    return fs.statSync(candidate).isDirectory();
  } catch {
    return false;
  }
});

if (!sourceRoot) {
  if (configuredSource) {
    fail(
      `source ASYNC_BUILTIN_TEAM_SOURCE introuvable : ${sourceCandidates[0]}`
    );
  }
  const triedPaths = sourceCandidates.join(", ");
  console.warn(
    `[builtin-team] source repo not found (tried: ${triedPaths}). Set ASYNC_BUILTIN_TEAM_SOURCE to sync. Keeping existing target untouched.`
  );
  ensureDir(targetRoot);
  // Marker to make the empty state explicit (avoids silent green build with empty resources).
  try {
    const marker = path.join(targetRoot, ".sync-missing");
    if (!fs.existsSync(marker))
      fs.writeFileSync(
        marker,
        `missing source. tried: ${triedPaths}\n`,
        "utf8"
      );
  } catch {
    /* ignore */
  }
  process.exit(0);
}

// Guard: never rm -rf outside project resources.
const expectedPrefix = path.join(projectRoot, "resources") + path.sep;
if (!targetRoot.startsWith(expectedPrefix)) {
  fail(`refusing to clean outside resources: ${targetRoot}`);
}

verifyPinnedCommit(sourceRoot, manifest.commit);

cleanDir(targetRoot);
const copied = [];
const errors = [];
copyDocs(sourceRoot, targetRoot, manifest.expected, copied, errors);

if (errors.length > 0) {
  // Aucun contenu partiel ne doit subsister : une copie amputée produirait des
  // installateurs sans experts, ce qui masquerait l'incident.
  cleanDir(targetRoot);
  console.error(
    `[builtin-team] ${errors.length} fichier(s) rejeté(s) : la source ne correspond pas au manifeste revu.`
  );
  for (const error of errors.slice(0, 20)) {
    console.error(`  - ${error}`);
  }
  if (errors.length > 20) {
    console.error(`  … et ${errors.length - 20} autre(s).`);
  }
  process.exit(1);
}

fs.writeFileSync(
  path.join(targetRoot, "integrity.json"),
  `${JSON.stringify(
    {
      commit: manifest.commit,
      files: copied.sort((a, b) => a.path.localeCompare(b.path)),
      repository: manifest.repository,
    },
    null,
    2
  )}\n`,
  "utf8"
);

console.log(
  `[builtin-team] synced ${sourceRoot}@${manifest.commit.slice(0, 12)} -> ${targetRoot} (${copied.length} prompts vérifiés)`
);
