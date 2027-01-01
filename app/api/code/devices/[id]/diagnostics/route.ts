import { and, desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { fetchRemoteDeviceHealth } from "@/lib/agent/remote-device-executor";
import { errorResponse, logError } from "@/lib/api/error-response";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import { listUserCliDevices } from "@/lib/code/device-registry";
import { dbReady } from "@/lib/db/queries/connection";
import { chat, cliRemoteAudit } from "@/lib/db/schema";

/**
 * GET /api/code/devices/[id]/diagnostics
 * Mesure la latence réelle du tunnel signé vers l'appareil, renvoie ses
 * métriques de santé en direct, les dernières actions d'audit et les
 * conversations actives rattachées à cet appareil.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireUser();
  if (!auth) {
    return unauthorizedResponse();
  }

  const { id: deviceId } = await context.params;

  try {
    const devices = await listUserCliDevices(auth.userId);
    const device = devices.find((d) => d.id === deviceId);
    if (!device) {
      return errorResponse("not_found", {
        message: "Appareil introuvable ou révoqué.",
        status: 404,
      });
    }

    const db = await dbReady();
    const startedAt = Date.now();
    const [healthRes, recentAudits, linkedChats] = await Promise.all([
      device.status === "offline"
        ? Promise.resolve(null)
        : fetchRemoteDeviceHealth({ deviceId, userId: auth.userId }),
      db
        .select({
          action: cliRemoteAudit.action,
          chatId: cliRemoteAudit.chatId,
          createdAt: cliRemoteAudit.createdAt,
          id: cliRemoteAudit.id,
          result: cliRemoteAudit.result,
          surface: cliRemoteAudit.surface,
        })
        .from(cliRemoteAudit)
        .where(
          and(
            eq(cliRemoteAudit.userId, auth.userId),
            eq(cliRemoteAudit.deviceId, deviceId)
          )
        )
        .orderBy(desc(cliRemoteAudit.createdAt))
        .limit(12),
      db
        .select({
          executionDirectory: chat.executionDirectory,
          id: chat.id,
          lastMessageAt: chat.lastMessageAt,
          mode: chat.mode,
          title: chat.title,
        })
        .from(chat)
        .where(
          and(
            eq(chat.userId, auth.userId),
            eq(chat.executionDeviceId, deviceId),
            eq(chat.isArchived, false)
          )
        )
        .orderBy(desc(chat.lastMessageAt))
        .limit(8),
    ]);
    const latencyMs = healthRes ? Math.max(1, Date.now() - startedAt) : null;

    return NextResponse.json(
      {
        device: {
          cliVersion: device.cliVersion,
          id: device.id,
          name: device.name,
          platform: device.platform,
          status: device.status,
        },
        health: healthRes?.ok
          ? {
              activeRunCount: healthRes.data.activeRunCount ?? 0,
              activeSessionCount: healthRes.data.activeSessionCount ?? 0,
              arch: healthRes.data.arch ?? device.arch,
              latencyMs,
              ok: true,
              platform: healthRes.data.platform ?? device.platform,
              uptimeSeconds: healthRes.data.uptimeSeconds ?? null,
            }
          : {
              error:
                healthRes && !healthRes.ok
                  ? healthRes.message
                  : "Appareil hors ligne.",
              latencyMs,
              ok: false,
            },
        linkedChats: linkedChats.map((c) => ({
          directory: c.executionDirectory,
          id: c.id,
          lastMessageAt: c.lastMessageAt.toISOString(),
          mode: c.mode,
          title: c.title,
        })),
        ok: true,
        recentAudits: recentAudits.map((a) => ({
          action: a.action,
          chatId: a.chatId,
          createdAt: a.createdAt.toISOString(),
          id: a.id,
          result: a.result,
          surface: a.surface,
        })),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("GET /api/code/devices/[id]/diagnostics", error);
    return errorResponse("internal_error", {
      message: "Impossible de diagnostiquer cet appareil.",
    });
  }
}
