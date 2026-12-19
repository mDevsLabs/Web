import { and, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { errorResponse, logError } from "@/lib/api/error-response";
import { dbReady } from "@/lib/db/queries/connection";
import { mayDeviceToken } from "@/lib/db/schema";
import { requireMayAccess } from "@/lib/may/access";
import { recordMayAuditEvent } from "@/lib/may/audit";

const registerDeviceSchema = z.object({
  deviceLabel: z.string().trim().max(120).optional(),
  platform: z.enum(["ios", "android"]),
  token: z.string().trim().min(16).max(512),
});

const deleteDeviceSchema = z.object({
  id: z.string().uuid().optional(),
  token: z.string().trim().min(16).max(512).optional(),
});

export async function GET() {
  const access = await requireMayAccess({ allowFrozenRead: true });
  if (!access.allowed) {
    return access.response;
  }

  try {
    const db = await dbReady();
    const rows = await db
      .select({
        createdAt: mayDeviceToken.createdAt,
        deviceLabel: mayDeviceToken.deviceLabel,
        id: mayDeviceToken.id,
        lastUsedAt: mayDeviceToken.lastUsedAt,
        platform: mayDeviceToken.platform,
      })
      .from(mayDeviceToken)
      .where(
        and(
          eq(mayDeviceToken.userId, access.context.userId),
          isNull(mayDeviceToken.revokedAt)
        )
      )
      .orderBy(desc(mayDeviceToken.lastUsedAt))
      .limit(20);

    return Response.json(
      {
        devices: rows.map((r) => ({
          createdAt: r.createdAt.toISOString(),
          deviceLabel: r.deviceLabel,
          id: r.id,
          lastUsedAt: r.lastUsedAt.toISOString(),
          platform: r.platform,
        })),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("GET /api/may/devices", error);
    return errorResponse("internal_error", {
      message: "Impossible de lister vos appareils enregistrés.",
    });
  }
}

export async function POST(request: Request) {
  const access = await requireMayAccess({ allowFrozenRead: false });
  if (!access.allowed) {
    return access.response;
  }

  try {
    const raw = await request.json().catch(() => null);
    const parsed = registerDeviceSchema.safeParse(raw);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: "Jeton d'appareil push invalide.",
      });
    }

    const db = await dbReady();
    const now = new Date();
    const [saved] = await db
      .insert(mayDeviceToken)
      .values({
        deviceLabel: parsed.data.deviceLabel ?? null,
        lastUsedAt: now,
        platform: parsed.data.platform,
        revokedAt: null,
        token: parsed.data.token,
        updatedAt: now,
        userId: access.context.userId,
      })
      .onConflictDoUpdate({
        set: {
          deviceLabel: parsed.data.deviceLabel ?? null,
          lastUsedAt: now,
          platform: parsed.data.platform,
          revokedAt: null,
          updatedAt: now,
          userId: access.context.userId,
        },
        target: mayDeviceToken.token,
      })
      .returning({ id: mayDeviceToken.id });

    await recordMayAuditEvent({
      action: "device_registered",
      detail: { platform: parsed.data.platform },
      userId: access.context.userId,
    });

    return Response.json({ id: saved.id, ok: true }, { status: 201 });
  } catch (error) {
    logError("POST /api/may/devices", error);
    return errorResponse("internal_error", {
      message: "Impossible d'enregistrer cet appareil.",
    });
  }
}

export async function DELETE(request: Request) {
  const access = await requireMayAccess({ allowFrozenRead: true });
  if (!access.allowed) {
    return access.response;
  }

  try {
    const { searchParams } = new URL(request.url);
    const idFromQuery = searchParams.get("id") ?? undefined;
    const raw = idFromQuery
      ? { id: idFromQuery }
      : await request.json().catch(() => null);
    const parsed = deleteDeviceSchema.safeParse(raw);
    if (!parsed.success || !(parsed.data.id || parsed.data.token)) {
      return errorResponse("invalid_request", {
        message: "Identifiant ou jeton d'appareil requis.",
      });
    }

    const db = await dbReady();
    const now = new Date();
    await db
      .update(mayDeviceToken)
      .set({ revokedAt: now, updatedAt: now })
      .where(
        parsed.data.id
          ? and(
              eq(mayDeviceToken.id, parsed.data.id),
              eq(mayDeviceToken.userId, access.context.userId)
            )
          : and(
              eq(mayDeviceToken.token, parsed.data.token!),
              eq(mayDeviceToken.userId, access.context.userId)
            )
      );

    await recordMayAuditEvent({
      action: "device_revoked",
      detail: { deviceId: parsed.data.id ?? null },
      userId: access.context.userId,
    });

    return Response.json({ ok: true });
  } catch (error) {
    logError("DELETE /api/may/devices", error);
    return errorResponse("internal_error", {
      message: "Impossible de révoquer cet appareil.",
    });
  }
}
