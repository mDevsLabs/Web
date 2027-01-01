import { errorResponse, logError } from "@/lib/api/error-response";
import { requireMayAccess } from "@/lib/may/access";
import { launchMayBackgroundTask, listMaySchedules } from "@/lib/may/tasks";
import { getOrCreateMayChat } from "@/lib/may/thread";

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const access = await requireMayAccess({ allowFrozenRead: false });
  if (!access.allowed) {
    return access.response;
  }
  const { id } = await params;
  try {
    const schedules = await listMaySchedules(access.context.userId);
    const target = schedules.find((s) => s.id === id);
    if (!target) {
      return errorResponse("not_found", {
        message: "Tâche planifiée introuvable.",
      });
    }
    const chatRow = await getOrCreateMayChat(access.context.userId);
    const result = await launchMayBackgroundTask({
      chatId: chatRow.id,
      instructions: target.instructions,
      isScheduled: true,
      kind: target.kind,
      label: target.title,
      notifyUrgent: target.notifyUrgent,
      scheduleId: target.id,
      tier: access.context.tier,
      userId: access.context.userId,
    });
    if (!result.ok) {
      return errorResponse("invalid_request", {
        message: result.message,
        status: result.code === "quota_exhausted" ? 429 : 409,
      });
    }
    return Response.json({ ok: true, runId: result.runId });
  } catch (error) {
    logError("POST /api/may/schedules/[id]/run", error);
    return errorResponse("internal_error", {
      message: "Impossible de lancer cette tâche pour le moment.",
    });
  }
}
