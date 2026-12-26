import { tool } from "ai";
import { z } from "zod";
import { getIntegrationProvider } from "@/lib/integrations/providers";
import { redactMcpText } from "@/lib/mcp/redaction";
import { wrapUntrustedContent } from "@/lib/security/untrusted-content";
import { safeFetchText } from "@/lib/web/safe-fetch";
import type { PluginToolDeps } from "../../../core/types";
import {
  bearerFor,
  callAuthorized,
  clampLimit,
  encodeSegment,
} from "../../../shared/authorized-api";
import { sourceRef, truncateText } from "../../../shared/public-api";

/**
 * Outils de lecture étendus GitHub (Phase 2 — GH-2) :
 *  - Pull requests : détail, diff borné, checks CI, reviews ;
 *  - Releases : liste et détail ;
 *  - GitHub Actions : workflows, runs, jobs et logs bornés.
 *
 * Strictement lecture seule. Aucun outil de merge, suppression ou push direct
 * n'existe dans ce connecteur en v1.
 */

const descriptor = getIntegrationProvider("github")!;
const GITHUB_BASE = "https://api.github.com";

const GITHUB_HEADERS = {
  Accept: "application/vnd.github+json",
  "User-Agent": "mAI-Web/1.0",
  "X-GitHub-Api-Version": "2022-11-28",
};

const repoSchema = z
  .string()
  .min(3)
  .max(201)
  .regex(
    /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/,
    "Utilisez owner/repository, sans URL."
  );

const positiveInt = z.number().int().min(1).max(10_000_000_000);

function repoPath(repository: string, suffix = ""): string {
  const [owner = "", name = ""] = repository.split("/");
  return `/repos/${encodeSegment(owner)}/${encodeSegment(name)}${suffix}`;
}

function getGithubPullRequest(deps: PluginToolDeps) {
  return tool({
    description:
      "Détail complet d'une pull request GitHub (statut, branches, fichiers modifiés, auteurs, mergeable).",
    execute: async ({ pullNumber, repository }) => {
      const token = await bearerFor(deps, "github");
      if (!token.ok) return { error: token.error };
      const res = await callAuthorized<Record<string, unknown>>({
        accessToken: token.data,
        base: GITHUB_BASE,
        descriptor,
        headers: GITHUB_HEADERS,
        path: repoPath(repository, `/pulls/${pullNumber}`),
        signal: deps.signal,
      });
      if (!res.ok) return { error: res.error };
      const pr = res.data;
      const head = pr.head as { ref?: string; sha?: string } | undefined;
      const base = pr.base as { ref?: string } | undefined;
      const user = pr.user as { login?: string } | undefined;
      const title = truncateText(pr.title, 260) ?? `PR #${pullNumber}`;
      const url = String(pr.html_url ?? "");
      return {
        body: wrapUntrustedContent(String(pr.body ?? ""), 6000),
        connectorCard: {
          badges: [
            pr.draft ? "brouillon" : String(pr.state ?? "open"),
            `${String(pr.changed_files ?? 0)} fichiers`,
          ],
          kind: "pull_request" as const,
          meta: `${head?.ref ?? "?"} → ${base?.ref ?? "?"}`,
          provider: "GitHub",
          subtitle: `Par ${user?.login ?? "inconnu"} · +${String(pr.additions ?? 0)} / -${String(pr.deletions ?? 0)}`,
          title: `#${pullNumber} ${title}`,
          tone:
            pr.state === "closed"
              ? pr.merged
                ? ("success" as const)
                : ("default" as const)
              : ("info" as const),
          url,
        },
        number: pr.number,
        source: sourceRef(url, `PR ${repository}#${pullNumber}`),
        state: pr.state,
        url,
      };
    },
    inputSchema: z.object({
      pullNumber: positiveInt,
      repository: repoSchema,
    }),
  });
}

function getGithubPullRequestDiff(deps: PluginToolDeps) {
  return tool({
    description:
      "Lit le diff unifié (borné) d'une pull request GitHub. Contenu traité comme donnée non fiable.",
    execute: async ({ maxChars, pullNumber, repository }) => {
      const token = await bearerFor(deps, "github");
      if (!token.ok) return { error: token.error };
      const cap = Math.min(Math.max(maxChars ?? 12_000, 1000), 30_000);
      const url = `${GITHUB_BASE}${repoPath(repository, `/pulls/${pullNumber}`)}`;
      const response = await safeFetchText(url, {
        allowedProtocols: ["https:"],
        headers: {
          Accept: "application/vnd.github.v3.diff",
          Authorization: `Bearer ${token.data}`,
          "User-Agent": "mAI-Web/1.0",
          "X-GitHub-Api-Version": "2022-11-28",
        },
        maxBytes: 250_000,
        maxRedirects: 0,
        method: "GET",
        signal: deps.signal,
        timeoutMs: 12_000,
        tokenOriginAllowlist: ["https://api.github.com"],
      });
      if (!response.ok) {
        return { error: "Impossible de récupérer le diff de cette PR." };
      }
      const clean = redactMcpText(response.text);
      return {
        diff: wrapUntrustedContent(clean, cap),
        source: sourceRef(
          `https://github.com/${repository}/pull/${pullNumber}/files`,
          `Diff ${repository}#${pullNumber}`
        ),
        truncated: clean.length > cap,
      };
    },
    inputSchema: z.object({
      maxChars: z.number().int().min(1000).max(30_000).optional(),
      pullNumber: positiveInt,
      repository: repoSchema,
    }),
  });
}

function listGithubPullRequestChecks(deps: PluginToolDeps) {
  return tool({
    description:
      "Liste les checks CI (GitHub Actions / statuts) associés au commit de tête d'une pull request.",
    execute: async ({ pullNumber, repository }) => {
      const token = await bearerFor(deps, "github");
      if (!token.ok) return { error: token.error };
      const prRes = await callAuthorized<Record<string, unknown>>({
        accessToken: token.data,
        base: GITHUB_BASE,
        descriptor,
        headers: GITHUB_HEADERS,
        path: repoPath(repository, `/pulls/${pullNumber}`),
        signal: deps.signal,
      });
      if (!prRes.ok) return { error: prRes.error };
      const sha = (prRes.data.head as { sha?: string } | undefined)?.sha;
      if (!sha) return { error: "SHA de tête introuvable." };
      const checksRes = await callAuthorized<Record<string, unknown>>({
        accessToken: token.data,
        base: GITHUB_BASE,
        descriptor,
        headers: GITHUB_HEADERS,
        path: repoPath(repository, `/commits/${encodeSegment(sha)}/check-runs`),
        query: { per_page: 30 },
        signal: deps.signal,
      });
      if (!checksRes.ok) return { error: checksRes.error };
      const runs = Array.isArray(checksRes.data.check_runs)
        ? (checksRes.data.check_runs as Record<string, unknown>[]).map((r) => ({
            conclusion: r.conclusion ?? null,
            name: truncateText(r.name, 160),
            status: r.status,
            url: r.html_url ?? null,
          }))
        : [];
      return {
        checks: runs,
        sha: sha.slice(0, 7),
        source: sourceRef(
          `https://github.com/${repository}/pull/${pullNumber}/checks`,
          `Checks ${repository}#${pullNumber}`
        ),
        total: checksRes.data.total_count ?? runs.length,
      };
    },
    inputSchema: z.object({
      pullNumber: positiveInt,
      repository: repoSchema,
    }),
  });
}

function listGithubPullRequestReviews(deps: PluginToolDeps) {
  return tool({
    description:
      "Liste les revues (approuvée, changements demandés, commentaires) d'une pull request GitHub.",
    execute: async ({ pullNumber, repository }) => {
      const token = await bearerFor(deps, "github");
      if (!token.ok) return { error: token.error };
      const res = await callAuthorized<Record<string, unknown>[]>({
        accessToken: token.data,
        base: GITHUB_BASE,
        descriptor,
        headers: GITHUB_HEADERS,
        path: repoPath(repository, `/pulls/${pullNumber}/reviews`),
        query: { per_page: 30 },
        signal: deps.signal,
      });
      if (!res.ok) return { error: res.error };
      const reviews = (Array.isArray(res.data) ? res.data : []).map((rv) => ({
        author: (rv.user as { login?: string } | undefined)?.login ?? null,
        body: rv.body ? wrapUntrustedContent(String(rv.body), 1200) : "",
        state: rv.state,
        submittedAt: rv.submitted_at ?? null,
        url: rv.html_url ?? null,
      }));
      return {
        reviews,
        source: sourceRef(
          `https://github.com/${repository}/pull/${pullNumber}`,
          `Revues ${repository}#${pullNumber}`
        ),
      };
    },
    inputSchema: z.object({
      pullNumber: positiveInt,
      repository: repoSchema,
    }),
  });
}

function listGithubReleases(deps: PluginToolDeps) {
  return tool({
    description: "Liste les releases publiées d'un dépôt GitHub.",
    execute: async ({ limit, repository }) => {
      const token = await bearerFor(deps, "github");
      if (!token.ok) return { error: token.error };
      const capped = clampLimit(limit, 10, 30);
      const res = await callAuthorized<Record<string, unknown>[]>({
        accessToken: token.data,
        base: GITHUB_BASE,
        descriptor,
        headers: GITHUB_HEADERS,
        path: repoPath(repository, "/releases"),
        query: { per_page: capped },
        signal: deps.signal,
      });
      if (!res.ok) return { error: res.error };
      const items = (Array.isArray(res.data) ? res.data : []).map((rel) => ({
        id: rel.id,
        name: truncateText(rel.name ?? rel.tag_name, 160),
        prerelease: Boolean(rel.prerelease),
        publishedAt: rel.published_at ?? null,
        tagName: rel.tag_name,
        url: rel.html_url ?? null,
      }));
      return {
        connectorCards: items.slice(0, 4).map((rel) => ({
          badges: rel.prerelease ? ["préversion"] : ["release"],
          kind: "release" as const,
          meta: String(rel.tagName ?? ""),
          provider: "GitHub",
          subtitle: rel.publishedAt
            ? String(rel.publishedAt).slice(0, 10)
            : undefined,
          title: String(rel.name ?? rel.tagName),
          tone: "info" as const,
          url: typeof rel.url === "string" ? rel.url : null,
        })),
        releases: items,
        source: sourceRef(
          `https://github.com/${repository}/releases`,
          `Releases ${repository}`
        ),
      };
    },
    inputSchema: z.object({
      limit: z.number().int().min(1).max(30).optional(),
      repository: repoSchema,
    }),
  });
}

function getGithubRelease(deps: PluginToolDeps) {
  return tool({
    description: "Lit le détail et les notes d'une release GitHub par tag.",
    execute: async ({ repository, tag }) => {
      const token = await bearerFor(deps, "github");
      if (!token.ok) return { error: token.error };
      const res = await callAuthorized<Record<string, unknown>>({
        accessToken: token.data,
        base: GITHUB_BASE,
        descriptor,
        headers: GITHUB_HEADERS,
        path: repoPath(repository, `/releases/tags/${encodeSegment(tag)}`),
        signal: deps.signal,
      });
      if (!res.ok) return { error: res.error };
      return {
        body: wrapUntrustedContent(String(res.data.body ?? ""), 8000),
        name: res.data.name ?? res.data.tag_name,
        publishedAt: res.data.published_at ?? null,
        source: sourceRef(
          String(res.data.html_url ?? ""),
          `Release ${repository}@${tag}`
        ),
        tagName: res.data.tag_name,
        url: res.data.html_url ?? null,
      };
    },
    inputSchema: z.object({
      repository: repoSchema,
      tag: z.string().min(1).max(120),
    }),
  });
}

function listGithubWorkflows(deps: PluginToolDeps) {
  return tool({
    description: "Liste les workflows GitHub Actions d'un dépôt.",
    execute: async ({ repository }) => {
      const token = await bearerFor(deps, "github");
      if (!token.ok) return { error: token.error };
      const res = await callAuthorized<Record<string, unknown>>({
        accessToken: token.data,
        base: GITHUB_BASE,
        descriptor,
        headers: GITHUB_HEADERS,
        path: repoPath(repository, "/actions/workflows"),
        query: { per_page: 30 },
        signal: deps.signal,
      });
      if (!res.ok) return { error: res.error };
      const workflows = Array.isArray(res.data.workflows)
        ? (res.data.workflows as Record<string, unknown>[]).map((wf) => ({
            id: wf.id,
            name: wf.name,
            path: wf.path,
            state: wf.state,
            url: wf.html_url ?? null,
          }))
        : [];
      return {
        source: sourceRef(
          `https://github.com/${repository}/actions`,
          `Actions ${repository}`
        ),
        workflows,
      };
    },
    inputSchema: z.object({ repository: repoSchema }),
  });
}

function listGithubWorkflowRuns(deps: PluginToolDeps) {
  return tool({
    description:
      "Liste les exécutions (runs) récentes de GitHub Actions sur un dépôt.",
    execute: async ({ limit, repository, status }) => {
      const token = await bearerFor(deps, "github");
      if (!token.ok) return { error: token.error };
      const capped = clampLimit(limit, 10, 30);
      const res = await callAuthorized<Record<string, unknown>>({
        accessToken: token.data,
        base: GITHUB_BASE,
        descriptor,
        headers: GITHUB_HEADERS,
        path: repoPath(repository, "/actions/runs"),
        query: {
          per_page: capped,
          ...(status ? { status } : {}),
        },
        signal: deps.signal,
      });
      if (!res.ok) return { error: res.error };
      const runs = Array.isArray(res.data.workflow_runs)
        ? (res.data.workflow_runs as Record<string, unknown>[]).map((r) => ({
            branch: r.head_branch ?? null,
            conclusion: r.conclusion ?? null,
            createdAt: r.created_at ?? null,
            id: r.id,
            name: r.name,
            runNumber: r.run_number,
            status: r.status,
            url: r.html_url ?? null,
          }))
        : [];
      return {
        connectorCards: runs.slice(0, 4).map((r) => ({
          badges: [String(r.conclusion ?? r.status ?? "")],
          kind: "workflow_run" as const,
          meta: r.branch ? String(r.branch) : undefined,
          provider: "GitHub",
          subtitle: r.createdAt ? String(r.createdAt).slice(0, 16) : undefined,
          title: `${String(r.name ?? "Workflow")} #${String(r.runNumber ?? r.id)}`,
          tone:
            r.conclusion === "failure"
              ? ("destructive" as const)
              : r.conclusion === "success"
                ? ("success" as const)
                : ("warning" as const),
          url: typeof r.url === "string" ? r.url : null,
        })),
        runs,
        source: sourceRef(
          `https://github.com/${repository}/actions`,
          `Runs Actions ${repository}`
        ),
      };
    },
    inputSchema: z.object({
      limit: z.number().int().min(1).max(30).optional(),
      repository: repoSchema,
      status: z
        .enum(["completed", "in_progress", "queued", "failure", "success"])
        .optional(),
    }),
  });
}

function listGithubWorkflowJobs(deps: PluginToolDeps) {
  return tool({
    description:
      "Liste les jobs et étapes d'une exécution GitHub Actions (pour cibler un job en échec).",
    execute: async ({ repository, runId }) => {
      const token = await bearerFor(deps, "github");
      if (!token.ok) return { error: token.error };
      const res = await callAuthorized<Record<string, unknown>>({
        accessToken: token.data,
        base: GITHUB_BASE,
        descriptor,
        headers: GITHUB_HEADERS,
        path: repoPath(repository, `/actions/runs/${runId}/jobs`),
        query: { per_page: 30 },
        signal: deps.signal,
      });
      if (!res.ok) return { error: res.error };
      const jobs = Array.isArray(res.data.jobs)
        ? (res.data.jobs as Record<string, unknown>[]).map((job) => ({
            conclusion: job.conclusion ?? null,
            failedSteps: Array.isArray(job.steps)
              ? (job.steps as Record<string, unknown>[])
                  .filter((s) => s.conclusion === "failure")
                  .map((s) => s.name)
              : [],
            id: job.id,
            name: job.name,
            status: job.status,
            url: job.html_url ?? null,
          }))
        : [];
      return {
        jobs,
        source: sourceRef(
          `https://github.com/${repository}/actions/runs/${runId}`,
          `Jobs run #${runId}`
        ),
      };
    },
    inputSchema: z.object({
      repository: repoSchema,
      runId: positiveInt,
    }),
  });
}

function getGithubWorkflowLogs(deps: PluginToolDeps) {
  return tool({
    description:
      "Extrait la fin des journaux (bornés et filtrés contre les fuites de secrets) d'un job GitHub Actions.",
    execute: async ({ jobId, maxChars, repository }) => {
      const token = await bearerFor(deps, "github");
      if (!token.ok) return { error: token.error };
      const cap = Math.min(Math.max(maxChars ?? 10_000, 1000), 20_000);
      const url = `${GITHUB_BASE}${repoPath(repository, `/actions/jobs/${jobId}/logs`)}`;
      const response = await safeFetchText(url, {
        allowedProtocols: ["https:"],
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${token.data}`,
          "User-Agent": "mAI-Web/1.0",
          "X-GitHub-Api-Version": "2022-11-28",
        },
        maxBytes: 400_000,
        // GitHub redirige les logs vers son CDN signé ; safeFetch re-valide SSRF.
        maxRedirects: 2,
        method: "GET",
        signal: deps.signal,
        timeoutMs: 12_000,
        tokenOriginAllowlist: ["https://api.github.com"],
      });
      if (!response.ok) {
        return {
          error:
            "Impossible de lire les journaux de ce job (logs expirés ou permissions insuffisantes).",
        };
      }
      const clean = redactMcpText(response.text);
      const tail = clean.length > cap ? clean.slice(-cap) : clean;
      return {
        logs: wrapUntrustedContent(tail, cap + 64),
        source: sourceRef(
          `https://github.com/${repository}/actions`,
          `Logs job #${jobId}`
        ),
        truncated: clean.length > cap,
      };
    },
    inputSchema: z.object({
      jobId: positiveInt,
      maxChars: z.number().int().min(1000).max(20_000).optional(),
      repository: repoSchema,
    }),
  });
}

export function createGithubExtendedReadTools(deps: PluginToolDeps) {
  return {
    getGithubPullRequest: getGithubPullRequest(deps),
    getGithubPullRequestDiff: getGithubPullRequestDiff(deps),
    getGithubRelease: getGithubRelease(deps),
    getGithubWorkflowLogs: getGithubWorkflowLogs(deps),
    listGithubPullRequestChecks: listGithubPullRequestChecks(deps),
    listGithubPullRequestReviews: listGithubPullRequestReviews(deps),
    listGithubReleases: listGithubReleases(deps),
    listGithubWorkflowJobs: listGithubWorkflowJobs(deps),
    listGithubWorkflowRuns: listGithubWorkflowRuns(deps),
    listGithubWorkflows: listGithubWorkflows(deps),
  };
}
