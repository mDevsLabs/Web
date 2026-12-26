// Détermine si un push doit déclencher `deploy-vercel`.
//
// Pourquoi ce script existe : comparer uniquement `github.event.before..HEAD`
// (comportement historique de `dorny/paths-filter`) ratait des changements web
// dès que le run précédent avait été annulé, avait échoué en qualité ou avait
// échoué lors du déploiement — un push suivant limité à `apps/code/**` ou
// `docs/**` produisait `web=false` et laissait Vercel figé sur une ancienne
// révision. On compare donc `HEAD` au dernier commit de la même branche dont
// le job `Déploiement Vercel` a réellement réussi.

import { execFileSync } from "node:child_process";

const SHA_RE = /^[0-9a-f]{40}$/i;
const MAX_DIFF_BUFFER_BYTES = 16 * 1024 * 1024;
const MAX_RUNS_TO_SCAN = 30;
const JOBS_PER_PAGE = 100;
const ALLOWED_EVENTS = new Set(["push", "workflow_dispatch"]);

const EXCLUDED_FILES = new Set(["AGENTS.md", "CLAUDE.md", "README.md"]);
const EXCLUDED_PREFIXES = [
  "docs/",
  "apps/code/",
  "apps/desktop/",
  "apps/mobile/",
  "tools/mai-rename/",
];
// Les patchs sous `apps/code/patches/` sont référencés par
// `pnpm.patchedDependencies` dans le `package.json` racine et influent sur
// l'installation des dépendances lors du build Vercel.
const INCLUDED_EXCEPTIONS = ["apps/code/patches/"];

export const DEFAULT_DEPLOY_JOB_NAME = "Déploiement Vercel";

/**
 * Indique si un chemin relatif au dépôt peut modifier l'application web
 * déployée sur Vercel.
 *
 * @param {string} filePath
 * @returns {boolean}
 */
export function isWebRelevantPath(filePath) {
  if (!filePath) {
    return false;
  }
  if (INCLUDED_EXCEPTIONS.some((prefix) => filePath.startsWith(prefix))) {
    return true;
  }
  if (EXCLUDED_FILES.has(filePath)) {
    return false;
  }
  if (EXCLUDED_PREFIXES.some((prefix) => filePath.startsWith(prefix))) {
    return false;
  }
  return true;
}

/**
 * Décide s'il faut lancer le déploiement Vercel à partir de la base retenue
 * et de la liste des fichiers modifiés entre `baseSha` et `headSha`.
 * En cas d'incertitude (base absente ou identique à `HEAD`), échoue ouvert
 * en déclenchant le déploiement.
 *
 * @param {{ baseSha: string | null | undefined, headSha: string, changedFiles: string[] }} params
 * @returns {{ shouldDeploy: boolean, reason: string, matchingFiles: string[] }}
 */
export function evaluateWebDeploy({ baseSha, headSha, changedFiles }) {
  if (!(baseSha && SHA_RE.test(baseSha))) {
    return {
      shouldDeploy: true,
      reason: "aucun déploiement Vercel réussi récent trouvé sur la branche",
      matchingFiles: [],
    };
  }
  if (headSha && baseSha.toLowerCase() === headSha.toLowerCase()) {
    return {
      shouldDeploy: true,
      reason: "le commit cible correspond déjà au dernier déploiement réussi",
      matchingFiles: [],
    };
  }
  const matchingFiles = changedFiles.filter(isWebRelevantPath);
  if (matchingFiles.length > 0) {
    return {
      shouldDeploy: true,
      reason: `${matchingFiles.length} fichier(s) web modifié(s) depuis ${baseSha.slice(0, 9)}`,
      matchingFiles,
    };
  }
  return {
    shouldDeploy: false,
    reason: `aucun fichier web modifié depuis ${baseSha.slice(0, 9)} (${changedFiles.length} fichier(s) exclu(s))`,
    matchingFiles: [],
  };
}

/**
 * Vérifie localement qu'un commit existe et est ancêtre de `descendantSha`.
 *
 * @param {string} ancestorSha
 * @param {string} [descendantSha="HEAD"]
 * @returns {boolean}
 */
export function isCommitAncestor(ancestorSha, descendantSha = "HEAD") {
  if (!SHA_RE.test(ancestorSha)) {
    return false;
  }
  try {
    execFileSync(
      "git",
      ["merge-base", "--is-ancestor", ancestorSha, descendantSha],
      {
        stdio: "ignore",
      }
    );
    return true;
  } catch {
    return false;
  }
}

/**
 * Liste les chemins modifiés entre `baseSha` et `headSha` sans détection de
 * renommage (pour qu'un déplacement depuis ou vers un dossier exclu soit vu).
 *
 * @param {string} baseSha
 * @param {string} [headSha="HEAD"]
 * @returns {string[]}
 */
export function listChangedFiles(baseSha, headSha = "HEAD") {
  if (!SHA_RE.test(baseSha)) {
    throw new Error(`SHA de base invalide : ${baseSha}`);
  }
  const raw = execFileSync(
    "git",
    ["diff", "--no-renames", "--name-only", "-z", baseSha, headSha],
    { encoding: "utf8", maxBuffer: MAX_DIFF_BUFFER_BYTES }
  );
  return raw.split("\0").filter(Boolean);
}

/**
 * Recherche le dernier commit de la branche dont le job de déploiement Vercel
 * a réellement réussi (indépendamment de la conclusion globale du run).
 *
 * @param {{
 *   github: any,
 *   owner: string,
 *   repo: string,
 *   branch: string,
 *   currentRunId: number,
 *   workflowId?: string,
 *   deployJobName?: string,
 *   isAncestor?: (sha: string) => boolean,
 *   maxRuns?: number,
 * }} params
 * @returns {Promise<string | null>}
 */
export async function findLastSuccessfulDeploySha({
  github,
  owner,
  repo,
  branch,
  currentRunId,
  workflowId = "build.yml",
  deployJobName = DEFAULT_DEPLOY_JOB_NAME,
  isAncestor = isCommitAncestor,
  maxRuns = MAX_RUNS_TO_SCAN,
}) {
  const { data } = await github.rest.actions.listWorkflowRuns({
    owner,
    repo,
    workflow_id: workflowId,
    branch,
    status: "completed",
    per_page: maxRuns,
  });

  for (const run of data.workflow_runs ?? []) {
    if (run.id === currentRunId) {
      continue;
    }
    if (!ALLOWED_EVENTS.has(run.event)) {
      continue;
    }
    const sha = run.head_sha;
    if (!(sha && SHA_RE.test(sha) && isAncestor(sha))) {
      continue;
    }
    const { data: jobsData } = await github.rest.actions.listJobsForWorkflowRun(
      {
        owner,
        repo,
        run_id: run.id,
        filter: "latest",
        per_page: JOBS_PER_PAGE,
      }
    );
    const deployJob = (jobsData.jobs ?? []).find(
      (job) => job.name === deployJobName
    );
    if (deployJob?.conclusion === "success") {
      return sha;
    }
  }

  return null;
}
