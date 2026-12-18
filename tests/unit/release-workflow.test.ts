import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const WORKFLOWS_DIR = path.resolve(
  import.meta.dirname,
  "../../.github/workflows"
);
const WORKFLOW_PATH = path.resolve(WORKFLOWS_DIR, "build.yml");
const GRADLE_MIRROR_SCRIPT_PATH = path.resolve(
  import.meta.dirname,
  "../../.github/gradle/maven-mirror.init.gradle"
);

const REQUIRED_PUBLISH_NEEDS = [
  "version",
  "quality",
  "deploy-vercel",
  "desktop",
  "mobile-android",
  "mobile-ios",
  "build-android",
  "build-ios",
  "code-check",
  "cli-build",
  "code-windows",
  "code-macos",
  "code-linux",
] as const;

type JobResult = "success" | "failure" | "cancelled" | "skipped";

type SimulatedPublishContext = {
  eventName: "push" | "pull_request" | "workflow_dispatch";
  ref: string;
  publishReleaseInput?: boolean;
  needs: Record<(typeof REQUIRED_PUBLISH_NEEDS)[number], JobResult>;
};

function evaluatePublishCondition(ctx: SimulatedPublishContext): boolean {
  const refApproved =
    ctx.ref === "refs/heads/main" || ctx.ref.startsWith("refs/tags/v");
  const triggerApproved =
    (ctx.eventName === "push" && refApproved) ||
    (ctx.eventName === "workflow_dispatch" &&
      ctx.publishReleaseInput === true &&
      refApproved);
  if (!triggerApproved) {
    return false;
  }
  return REQUIRED_PUBLISH_NEEDS.every((job) => ctx.needs[job] === "success");
}

function allSuccessNeeds(): Record<
  (typeof REQUIRED_PUBLISH_NEEDS)[number],
  JobResult
> {
  return Object.fromEntries(
    REQUIRED_PUBLISH_NEEDS.map((job) => [job, "success"])
  ) as Record<(typeof REQUIRED_PUBLISH_NEEDS)[number], JobResult>;
}

describe("Workflow GitHub Release (.github/workflows/build.yml)", () => {
  const yaml = readFileSync(WORKFLOW_PATH, "utf8");

  it("restreint le déclenchement push aux branches protégées et tags v*", () => {
    // Le filtre `paths` du job `changes` contient légitimement `- "**"` : il
    // décrit des chemins, pas des branches. Seul le bloc de déclenchement doit
    // être inspecté.
    const trigger = yaml.slice(
      yaml.indexOf("on:"),
      yaml.indexOf("permissions:")
    );
    expect(trigger).not.toMatch(/branches:\s*\n\s*-\s*["']?\*\*/);
    expect(trigger).toMatch(/branches:\s*\n\s*-\s*main\s*\n\s*-\s*canary/);
    expect(trigger).toMatch(/tags:\s*\n\s*-\s*["']?v\*["']?/);
  });

  it("ne se déclenche jamais sur pull request", () => {
    const trigger = yaml.slice(
      yaml.indexOf("on:"),
      yaml.indexOf("permissions:")
    );
    expect(trigger).not.toContain("pull_request");
    // Aucune branche morte ne doit subsister dans le workflow.
    expect(yaml).not.toContain("pull_request");
  });

  it("compile toujours Vibe et mobile, sans passer par le filtre de chemins", () => {
    // Les jobs Vibe (build-android/build-ios) et mobile
    // (mobile-android/mobile-ios) ne sont conditionnés ni par
    // `needs.changes.outputs.vibe|mobile`, ni par le job `changes`.
    expect(yaml).not.toMatch(/needs\.changes\.outputs\.(vibe|mobile)/);
    expect(yaml).not.toMatch(/^\s+(vibe|mobile):\s+\$\{\{/m);
    for (const job of [
      "mobile-android",
      "mobile-ios",
      "build-android",
      "build-ios",
    ]) {
      expect(yaml).toContain(`  ${job}:`);
    }
  });

  it("limite les permissions globales à contents: read et réserve contents: write au job publish", () => {
    const topPermissionsMatch = yaml.match(
      /^permissions:\s*\n(?:\s{2}[^\n]+\n)+/m
    );
    expect(topPermissionsMatch?.[0]).toContain("contents: read");
    expect(topPermissionsMatch?.[0]).not.toContain("contents: write");

    const writeMatches = yaml.match(/contents:\s*write/g) ?? [];
    expect(writeMatches).toHaveLength(1);
  });

  it("protège le job publish sans always() avec environnement et résultat success explicite", () => {
    const publishBlock = yaml.slice(yaml.indexOf("  publish:"));
    const nextJobIdx = publishBlock.indexOf("\n  publish-npm:");
    const section =
      nextJobIdx === -1 ? publishBlock : publishBlock.slice(0, nextJobIdx);

    expect(section).not.toContain("always()");
    expect(section).toMatch(/environment:\s*release/);

    for (const job of REQUIRED_PUBLISH_NEEDS) {
      expect(section).toContain(`needs.${job}.result == 'success'`);
    }
  });

  it("refuse toute exécution de publish sur branche ordinaire, PR ou dépendance skipped", () => {
    expect(
      evaluatePublishCondition({
        eventName: "push",
        needs: allSuccessNeeds(),
        ref: "refs/heads/feature/evil",
      })
    ).toBe(false);

    expect(
      evaluatePublishCondition({
        eventName: "push",
        needs: allSuccessNeeds(),
        ref: "refs/heads/canary",
      })
    ).toBe(false);

    expect(
      evaluatePublishCondition({
        eventName: "pull_request",
        needs: allSuccessNeeds(),
        ref: "refs/heads/main",
      })
    ).toBe(false);

    expect(
      evaluatePublishCondition({
        eventName: "workflow_dispatch",
        needs: allSuccessNeeds(),
        publishReleaseInput: false,
        ref: "refs/heads/main",
      })
    ).toBe(false);

    for (const skippedJob of REQUIRED_PUBLISH_NEEDS) {
      const needs = allSuccessNeeds();
      needs[skippedJob] = "skipped";
      expect(
        evaluatePublishCondition({
          eventName: "push",
          needs,
          ref: "refs/tags/v1.0.0",
        })
      ).toBe(false);
    }

    expect(
      evaluatePublishCondition({
        eventName: "push",
        needs: allSuccessNeeds(),
        ref: "refs/tags/v1.0.0",
      })
    ).toBe(true);

    expect(
      evaluatePublishCondition({
        eventName: "push",
        needs: allSuccessNeeds(),
        ref: "refs/heads/main",
      })
    ).toBe(true);
  });

  it("configure le cache Gradle et le miroir Maven Central sur les builds Android", () => {
    expect(existsSync(GRADLE_MIRROR_SCRIPT_PATH)).toBe(true);
    const initScript = readFileSync(GRADLE_MIRROR_SCRIPT_PATH, "utf8");
    expect(initScript).toContain(
      "import org.gradle.api.artifacts.dsl.RepositoryHandler"
    );
    expect(initScript).toContain(
      "import org.gradle.api.artifacts.repositories.MavenArtifactRepository"
    );
    expect(initScript).toContain("repo.maven.apache.org/maven2");
    expect(initScript).toContain(
      "https://maven-central.storage-download.googleapis.com/maven2/"
    );
    expect(initScript).toContain("beforeSettings");
    expect(initScript).toContain("settingsEvaluated");
    expect(initScript).toContain("allprojects");

    for (const [jobName, nextJob] of [
      ["mobile-android", "mobile-ios"],
      ["build-android", "build-ios"],
    ] as const) {
      const start = yaml.indexOf(`\n  ${jobName}:`);
      const end = yaml.indexOf(`\n  ${nextJob}:`);
      expect(start).toBeGreaterThan(-1);
      expect(end).toBeGreaterThan(start);
      const section = yaml.slice(start, end);
      expect(section).toContain("gradle/actions/setup-gradle@");
      expect(section).toMatch(
        /--init-script "\$\{\{ github\.workspace \}\}\/\.github\/gradle\/maven-mirror\.init\.gradle"/
      );
    }
  });

  it("n'invoque pas bun install ni ../../../package.json dans les jobs mAI Code / CLI / Desktop", () => {
    expect(yaml).not.toContain("bun install --frozen-lockfile");
    expect(yaml).not.toContain("require('../../../package.json')");

    const cliBuildStart = yaml.indexOf("\n  cli-build:");
    const cliBuildEnd = yaml.indexOf("\n  code-windows:");
    const cliBuild = yaml.slice(cliBuildStart, cliBuildEnd);
    expect(cliBuild).toContain("--cpu=x64 --cpu=arm64");

    const desktopStart = yaml.indexOf("\n  desktop:");
    const desktopEnd = yaml.indexOf("\n  mobile-android:");
    const desktop = yaml.slice(desktopStart, desktopEnd);
    expect(desktop).toContain("--cpu=x64 --cpu=arm64");
  });

  it("n'utilise jamais le contexte secrets dans les conditions if: des workflows", () => {
    const workflowFiles = readdirSync(WORKFLOWS_DIR).filter((file) =>
      /\.ya?ml$/i.test(file)
    );
    expect(workflowFiles).toContain("build.yml");

    for (const file of workflowFiles) {
      const content = readFileSync(path.join(WORKFLOWS_DIR, file), "utf8");
      const lines = content.split(/\r?\n/);
      let blockIndent: number | null = null;
      let ifIndent: number | null = null;

      for (const [index, line] of lines.entries()) {
        if (line.trim() === "" || line.trim().startsWith("#")) {
          continue;
        }
        const indent = line.match(/^ */)?.[0].length ?? 0;

        if (ifIndent !== null) {
          if (indent > ifIndent) {
            expect(line, `${file}:${index + 1}`).not.toMatch(/\bsecrets\./);
            continue;
          }
          ifIndent = null;
        }

        if (blockIndent !== null) {
          if (indent > blockIndent) {
            continue;
          }
          blockIndent = null;
        }

        const ifMatch = line.match(/^([ ]*)if:\s*(.*)$/);
        if (ifMatch) {
          const expr = ifMatch[2].trim();
          if (/^[>|][+-]?$/.test(expr)) {
            ifIndent = ifMatch[1].length;
          } else {
            expect(expr, `${file}:${index + 1}`).not.toMatch(/\bsecrets\./);
          }
          continue;
        }

        const blockMatch = line.match(
          /^([ ]*)(?:-\s+)?[a-zA-Z0-9_-]+:\s*[>|][+-]?\s*$/
        );
        if (blockMatch) {
          blockIndent = blockMatch[1].length;
        }
      }
    }
  });

  it("gère l'absence de secrets Android sans bloquer les builds sans signature", () => {
    const start = yaml.indexOf("\n  mobile-android:");
    const end = yaml.indexOf("\n  mobile-ios:");
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);

    const mobileAndroid = yaml.slice(start, end);
    expect(mobileAndroid).toContain("id: android_secrets");
    expect(mobileAndroid).toContain(
      "steps.android_secrets.outputs.fcm == 'true'"
    );
    expect(mobileAndroid).toContain(
      "steps.android_secrets.outputs.release_signing == 'true'"
    );
    expect(mobileAndroid).toContain(
      "- name: Build Android – Debug APK (debug keystore, non production)"
    );
    expect(mobileAndroid).toContain("- name: Upload APK – Debug");
  });

  it("compile mAI Code, mAI CLI et Desktop même en cas d'échec des autres jobs", () => {
    const jobSection = (jobName: string, nextJobName: string) => {
      const start = yaml.indexOf(`\n  ${jobName}:`);
      const end = yaml.indexOf(`\n  ${nextJobName}:`);
      expect(start).toBeGreaterThan(-1);
      expect(end).toBeGreaterThan(start);
      return yaml.slice(start, end);
    };

    const githubIf = (expr: string) => `if: \${{ ${expr} }}`;

    const changes = jobSection("changes", "quality");
    expect(changes).toContain(githubIf("!cancelled()"));
    expect(changes).toContain('"pnpm-lock.yaml"');

    const codeCheck = jobSection("code-check", "cli-build");
    expect(codeCheck).toContain("needs: [changes]");
    expect(codeCheck).toContain("!cancelled()");
    expect(codeCheck).toContain("needs.changes.outputs.code != 'false'");

    const cliBuild = jobSection("cli-build", "code-windows");
    expect(cliBuild).toContain("needs: [changes]");
    expect(cliBuild).not.toMatch(/needs:.*code-check/);
    expect(cliBuild).toContain("!cancelled()");
    expect(cliBuild).toContain("needs.changes.outputs.code != 'false'");

    for (const [job, next] of [
      ["code-windows", "code-macos"],
      ["code-macos", "code-linux"],
      ["code-linux", "publish"],
    ] as const) {
      const section = jobSection(job, next);
      expect(section).toContain("needs: [changes]");
      expect(section).not.toMatch(/needs:.*code-check/);
      expect(section).toContain(
        githubIf("!cancelled() && needs.changes.outputs.code != 'false'")
      );
    }

    const desktop = jobSection("desktop", "mobile-android");
    expect(desktop).not.toContain("code-check");
    expect(desktop).toContain(
      githubIf("!cancelled() && needs.changes.outputs.desktop != 'false'")
    );
  });
});
