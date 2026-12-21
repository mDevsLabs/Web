import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/api/error-response";
import { runDeepResearchStep } from "@/lib/research/runner";
import { authorizeCronRequestAsync } from "@/lib/security/cron-auth";

export const maxDuration = 120;

/**
 * POST /api/cron/deep-research — Reprise événementielle QStash d'un job
 * Deep Research multi-tranches. Protégée par `authorizeCronRequestAsync`.
 */
export async function POST(request: Request) {
  const decision = await authorizeCronRequestAsync(request);
  if (!decision.ok) {
    return errorResponse("auth_required", { message: "Non autorisé." });
  }
  const body = (await request.json().catch(() => ({}))) as { jobId?: unknown };
  const jobId = typeof body.jobId === "string" ? body.jobId.trim() : "";
  if (!jobId) {
    return errorResponse("invalid_request", { message: "jobId manquant." });
  }
  const outcome = await runDeepResearchStep({ jobId });
  return NextResponse.json({ ok: true, ...outcome });
}
