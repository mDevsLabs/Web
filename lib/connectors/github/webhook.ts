import "server-only";

import {
  purgeUserConnectorIndex,
  upsertConnectorIndexItems,
} from "@/lib/connectors/index/store";
import { getPersistedTier } from "@/lib/db/users";
import { markConnectionRevoked } from "@/lib/integrations/repository";
import { emitMayConnectorAlert } from "@/lib/may/connector-alerts";
import {
  findUsersByGitHubInstallationId,
  revokeGitHubInstallationCache,
} from "./app-auth";

/**
 * Traitement incrémental des webhooks GitHub :
 * - `installation.deleted` : révocation + purge immédiate de l'index.
 * - `issues`, `pull_request`, `release`, `repository` : mise à jour ciblée.
 * - `workflow_run` (échec) / `pull_request` (review_requested) : alerte May dédupliquée.
 */
export async function handleGitHubWebhookEvent(params: {
  eventName: string;
  payload: Record<string, unknown>;
}): Promise<{ affectedUsers: number; handled: boolean }> {
  const installation = params.payload.installation as
    | { id?: number | string }
    | undefined;
  const installationId = installation?.id ? String(installation.id) : "";
  if (!installationId) {
    return { affectedUsers: 0, handled: false };
  }

  const users = await findUsersByGitHubInstallationId(installationId);
  if (users.length === 0) {
    return { affectedUsers: 0, handled: true };
  }

  const action = String(params.payload.action ?? "");
  if (params.eventName === "installation" && action === "deleted") {
    await revokeGitHubInstallationCache(installationId);
    for (const u of users) {
      await markConnectionRevoked({ connectionId: u.id, userId: u.userId });
      await purgeUserConnectorIndex({ provider: "github", userId: u.userId });
    }
    return { affectedUsers: users.length, handled: true };
  }

  const repo = params.payload.repository as
    | { full_name?: string; html_url?: string }
    | undefined;
  const fullName = repo?.full_name ?? "";

  for (const u of users) {
    const tierRes = await getPersistedTier({ userId: u.userId }).catch(
      () => null
    );
    const tier = tierRes?.ok ? tierRes.tier : "free";
    if (params.eventName === "issues" || params.eventName === "pull_request") {
      const obj = (
        params.eventName === "issues"
          ? params.payload.issue
          : params.payload.pull_request
      ) as Record<string, unknown> | undefined;
      if (obj && fullName) {
        const isPr = params.eventName === "pull_request";
        await upsertConnectorIndexItems({
          items: [
            {
              excerpt: String(obj.body ?? "").slice(0, 2000),
              externalId: `${isPr ? "pr" : "issue"}:${fullName}#${String(obj.number ?? "")}`,
              itemType: isPr ? "pull_request" : "issue",
              metadata: {
                number: obj.number,
                repository: fullName,
                state: obj.state,
              },
              provider: "github",
              service: "github",
              sourceUpdatedAt:
                typeof obj.updated_at === "string"
                  ? new Date(obj.updated_at)
                  : new Date(),
              title: `${fullName}#${String(obj.number ?? "")} ${String(obj.title ?? "")}`,
              url: typeof obj.html_url === "string" ? obj.html_url : null,
            },
          ],
          tier,
          userId: u.userId,
        }).catch(() => {});

        if (isPr && action === "review_requested") {
          await emitMayConnectorAlert({
            alertType: "github_pr_review_requested",
            body: `Une revue est demandée sur ${fullName}#${String(obj.number ?? "")} : ${String(obj.title ?? "")}`,
            externalKey: `pr-review:${fullName}#${String(obj.number ?? "")}:${String(obj.updated_at ?? "")}`,
            link: typeof obj.html_url === "string" ? obj.html_url : null,
            provider: "github",
            title: `GitHub — Revue demandée (${fullName})`,
            userId: u.userId,
          }).catch(() => {});
        }
      }
    } else if (params.eventName === "release") {
      const rel = params.payload.release as Record<string, unknown> | undefined;
      if (rel && fullName) {
        await upsertConnectorIndexItems({
          items: [
            {
              excerpt: String(rel.body ?? "").slice(0, 2000),
              externalId: `release:${fullName}@${String(rel.tag_name ?? rel.id ?? "")}`,
              itemType: "release",
              metadata: { repository: fullName, tagName: rel.tag_name },
              provider: "github",
              service: "github",
              sourceUpdatedAt: new Date(),
              title: `${fullName} ${String(rel.name ?? rel.tag_name ?? "release")}`,
              url: typeof rel.html_url === "string" ? rel.html_url : null,
            },
          ],
          tier,
          userId: u.userId,
        }).catch(() => {});
      }
    } else if (params.eventName === "workflow_run") {
      const run = params.payload.workflow_run as
        | Record<string, unknown>
        | undefined;
      if (run && action === "completed" && run.conclusion === "failure") {
        await emitMayConnectorAlert({
          alertType: "github_workflow_failed",
          body: `Le workflow « ${String(run.name ?? "CI")} » a échoué sur ${fullName}.`,
          externalKey: `wf-fail:${String(run.id ?? "")}`,
          link: typeof run.html_url === "string" ? run.html_url : null,
          provider: "github",
          title: `GitHub Actions — Échec (${fullName})`,
          userId: u.userId,
        }).catch(() => {});
      }
    }
  }

  return { affectedUsers: users.length, handled: true };
}
