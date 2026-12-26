import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_DEPLOY_JOB_NAME,
  evaluateWebDeploy,
  findLastSuccessfulDeploySha,
  isWebRelevantPath,
} from "../../scripts/should-deploy-web.mjs";

const SHA_A = "a".repeat(40);
const SHA_B = "b".repeat(40);
const SHA_C = "c".repeat(40);
const SHA_D = "d".repeat(40);

describe("détection de déploiement web (Vercel)", () => {
  it("exclut la documentation racine et les apps natives hors patchs pnpm", () => {
    expect(isWebRelevantPath("docs/1-web/AGENTS.md")).toBe(false);
    expect(isWebRelevantPath("apps/code/packages/cli/test/foo.test.ts")).toBe(
      false
    );
    expect(isWebRelevantPath("apps/desktop/src/main.ts")).toBe(false);
    expect(isWebRelevantPath("apps/mobile/android/app.gradle")).toBe(false);
    expect(isWebRelevantPath("tools/mai-rename/codemod.mjs")).toBe(false);
    expect(isWebRelevantPath("AGENTS.md")).toBe(false);
    expect(isWebRelevantPath("CLAUDE.md")).toBe(false);
    expect(isWebRelevantPath("README.md")).toBe(false);
  });

  it("inclut l'application web, la config racine, le workflow et apps/code/patches", () => {
    expect(isWebRelevantPath("app/page.tsx")).toBe(true);
    expect(isWebRelevantPath("content/site-docs/documentation/intro.md")).toBe(
      true
    );
    expect(isWebRelevantPath("lib/AGENTS.md")).toBe(true);
    expect(isWebRelevantPath("apps/code/patches/foo.patch")).toBe(true);
    expect(isWebRelevantPath("apps/code/patches-extra/foo.ts")).toBe(false);
    expect(isWebRelevantPath("apps/code2/index.ts")).toBe(true);
    expect(isWebRelevantPath(".github/workflows/build.yml")).toBe(true);
    expect(isWebRelevantPath("package.json")).toBe(true);
  });

  it("échoue ouvert sans base valide ou lorsque base === head", () => {
    expect(
      evaluateWebDeploy({ baseSha: null, headSha: SHA_B, changedFiles: [] })
        .shouldDeploy
    ).toBe(true);
    expect(
      evaluateWebDeploy({
        baseSha: "invalide",
        headSha: SHA_B,
        changedFiles: ["docs/a.md"],
      }).shouldDeploy
    ).toBe(true);
    expect(
      evaluateWebDeploy({
        baseSha: SHA_B,
        headSha: SHA_B,
        changedFiles: [],
      }).shouldDeploy
    ).toBe(true);
  });

  it("déploie si au moins un fichier web a changé depuis la dernière base réussie", () => {
    const decision = evaluateWebDeploy({
      baseSha: SHA_A,
      headSha: SHA_C,
      changedFiles: [
        "apps/code/packages/cli/test/mai-extensions-cli.test.ts",
        "app/(chat)/api/chat/route.ts",
      ],
    });
    expect(decision.shouldDeploy).toBe(true);
    expect(decision.matchingFiles).toEqual(["app/(chat)/api/chat/route.ts"]);
  });

  it("ignore un déploiement uniquement si tous les fichiers depuis la base réussie sont exclus", () => {
    const decision = evaluateWebDeploy({
      baseSha: SHA_A,
      headSha: SHA_B,
      changedFiles: [
        "apps/code/packages/cli/test/mai-extensions-cli.test.ts",
        "docs/README.md",
      ],
    });
    expect(decision.shouldDeploy).toBe(false);
    expect(decision.matchingFiles).toEqual([]);
  });

  it("ignore les runs annulés, échoués, ignorés, non-ancêtres ou courants et retient le dernier succès du job Vercel", async () => {
    const listWorkflowRuns = vi.fn().mockResolvedValue({
      data: {
        workflow_runs: [
          { id: 105, event: "push", head_sha: SHA_D }, // run courant
          { id: 104, event: "push", head_sha: SHA_C }, // annulé
          { id: 103, event: "push", head_sha: SHA_B }, // non-ancêtre (force-push)
          { id: 102, event: "push", head_sha: SHA_A }, // Vercel réussi malgré échec d'un autre job
        ],
      },
    });
    const listJobsForWorkflowRun = vi.fn(({ run_id }) => {
      if (run_id === 104) {
        return Promise.resolve({
          data: {
            jobs: [{ name: DEFAULT_DEPLOY_JOB_NAME, conclusion: "cancelled" }],
          },
        });
      }
      if (run_id === 102) {
        return Promise.resolve({
          data: {
            jobs: [
              { name: DEFAULT_DEPLOY_JOB_NAME, conclusion: "success" },
              {
                name: "mAI Code & CLI – Types, build et tests",
                conclusion: "failure",
              },
            ],
          },
        });
      }
      throw new Error(`Appel inattendu pour run_id=${run_id}`);
    });

    const sha = await findLastSuccessfulDeploySha({
      github: {
        rest: { actions: { listWorkflowRuns, listJobsForWorkflowRun } },
      },
      owner: "mDevsLabs",
      repo: "Web",
      branch: "canary",
      currentRunId: 105,
      isAncestor: (candidate) => candidate !== SHA_B,
    });

    expect(sha).toBe(SHA_A);
    expect(listJobsForWorkflowRun).toHaveBeenCalledTimes(2);
    expect(listJobsForWorkflowRun).not.toHaveBeenCalledWith(
      expect.objectContaining({ run_id: 103 })
    );
  });

  it("retourne null quand aucun run récent n'a réussi le job Déploiement Vercel", async () => {
    const sha = await findLastSuccessfulDeploySha({
      github: {
        rest: {
          actions: {
            listWorkflowRuns: vi.fn().mockResolvedValue({
              data: {
                workflow_runs: [
                  { id: 201, event: "push", head_sha: SHA_A },
                  { id: 200, event: "pull_request", head_sha: SHA_B },
                ],
              },
            }),
            listJobsForWorkflowRun: vi.fn().mockResolvedValue({
              data: {
                jobs: [
                  { name: DEFAULT_DEPLOY_JOB_NAME, conclusion: "skipped" },
                ],
              },
            }),
          },
        },
      },
      owner: "mDevsLabs",
      repo: "Web",
      branch: "canary",
      currentRunId: 202,
      isAncestor: () => true,
    });

    expect(sha).toBeNull();
  });
});
