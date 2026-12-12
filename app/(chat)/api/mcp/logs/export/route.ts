import { errorResponse } from "@/lib/api/error-response";
import { getMaiUser } from "@/lib/auth/session";
import { getFilteredMcpLogs } from "@/lib/db/queries";
import { ChatbotError } from "@/lib/errors";
import { type ExportFormat, formatExport } from "@/lib/export/formatters";
import { parseMcpLogExportLimit } from "@/lib/mcp/log-export-limit";
import { redactMcpText } from "@/lib/mcp/redaction";

export async function GET(request: Request) {
  const user = await getMaiUser();
  if (!user) {
    return new ChatbotError("unauthorized:chat").toResponse();
  }
  const userId = user.id || user.email;
  const { searchParams } = new URL(request.url);
  const format = (searchParams.get("format") ?? "json") as ExportFormat;
  const serverId = searchParams.get("serverId") ?? undefined;
  const toolName = searchParams.get("toolName") ?? undefined;
  const actionType = searchParams.get("actionType") ?? undefined;
  // `Number("abc")` vaut `NaN` et `Number("-1")` un négatif : les deux
  // finiraient dans la clause `limit` de Drizzle. La validation est stricte et
  // la borne est celle de `lib/mcp/log-export-limit.ts`.
  const parsedLimit = parseMcpLogExportLimit(searchParams.get("limit"));
  if (!parsedLimit.ok) {
    return errorResponse("invalid_request", { message: parsedLimit.reason });
  }

  const logs = await getFilteredMcpLogs({
    actionType,
    limit: parsedLimit.limit,
    serverId,
    toolName,
    userId,
  });
  const rows = logs.map((l) => ({
    actionType: l.actionType,
    approvalStatus: l.approvalStatus,
    chatId: l.chatId ?? "",
    createdAt: new Date(l.createdAt as any).toISOString(),
    durationMs: l.durationMs ?? 0,
    error: l.error ? redactMcpText(l.error, 1000) : "",
    serverName: l.serverName,
    toolName: l.toolName,
  }));
  const cols = [
    "createdAt",
    "serverName",
    "toolName",
    "actionType",
    "approvalStatus",
    "durationMs",
    "error",
    "chatId",
  ];
  const { content, mime, ext } = formatExport(
    rows as any,
    ["json", "csv", "md", "txt"].includes(format) ? format : "json",
    cols
  );
  return new Response(content, {
    headers: {
      "Content-Disposition": `attachment; filename="mcp-logs-${new Date().toISOString().slice(0, 10)}.${ext}"`,
      "Content-Type": mime,
    },
  });
}
