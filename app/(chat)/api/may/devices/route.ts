import { and, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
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
    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.SIMPLE_ACTION,
      {
        fallbackOnInvalidJson: null,
      }
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const raw = bodyResult.data;
    const parsed = registerDeviceSchema.safeParse(raw);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: "Jeton d'appareil push invalide.",
      });
    }

    const db = await dbReady();
    const now = new Date();

    // R-06 : Politique stricte d'appartenance des jetons push May.
    // Un jeton déjà enregistré pour un autre `userId` (qu'il soit actif ou
    // révoqué) n'est JAMAIS réaffecté silencieusement : refus 409, ligne
    // existante intacte. Seul le titulaire d'origine peut mettre à jour ou
    // réactiver son propre jeton.
    const [existing] = await db
      .select({
        id: mayDeviceToken.id,
        userId: mayDeviceToken.userId,
      })
      .from(mayDeviceToken)
      .where(eq(mayDeviceToken.token, parsed.data.token))
      .limit(1);

    if (existing && existing.userId !== access.context.userId) {
      return errorResponse("conflict", {
        message: "Ce jeton d'appareil est déjà associé à un autre compte.",
      });
    }

    let savedId: string | undefined;
    if (existing) {
      const [updated] = await db
        .update(mayDeviceToken)
        .set({
          deviceLabel: parsed.data.deviceLabel ?? null,
          lastUsedAt: now,
          platform: parsed.data.platform,
          revokedAt: null,
          updatedAt: now,
        })
        .where(
          and(
            eq(mayDeviceToken.id, existing.id),
            eq(mayDeviceToken.userId, access.context.userId)
          )
        )
        .returning({ id: mayDeviceToken.id });
      savedId = updated?.id;
    } else {
      const [inserted] = await db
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
        .onConflictDoNothing({ target: mayDeviceToken.token })
        .returning({ id: mayDeviceToken.id });

      if (inserted) {
        savedId = inserted.id;
      } else {
        // Course concurrente sur le même jeton : relire le propriétaire réel.
        const [raced] = await db
          .select({
            id: mayDeviceToken.id,
            userId: mayDeviceToken.userId,
          })
          .from(mayDeviceToken)
          .where(eq(mayDeviceToken.token, parsed.data.token))
          .limit(1);
        if (!raced || raced.userId !== access.context.userId) {
          return errorResponse("conflict", {
            message: "Ce jeton d'appareil est déjà associé à un autre compte.",
          });
        }
        const [updated] = await db
          .update(mayDeviceToken)
          .set({
            deviceLabel: parsed.data.deviceLabel ?? null,
            lastUsedAt: now,
            platform: parsed.data.platform,
            revokedAt: null,
            updatedAt: now,
          })
          .where(
            and(
              eq(mayDeviceToken.id, raced.id),
              eq(mayDeviceToken.userId, access.context.userId)
            )
          )
          .returning({ id: mayDeviceToken.id });
        savedId = updated?.id;
      }
    }

    if (!savedId) {
      return errorResponse("conflict", {
        message: "Impossible d'enregistrer ce jeton d'appareil.",
      });
    }

    await recordMayAuditEvent({
      action: "device_registered",
      detail: { platform: parsed.data.platform },
      userId: access.context.userId,
    });

    return Response.json({ id: savedId, ok: true }, { status: 201 });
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
    let raw: unknown;
    if (idFromQuery) {
      raw = { id: idFromQuery };
    } else {
      const deleteBody = await readBoundedJsonBody(
        request,
        BODY_LIMITS.SIMPLE_ACTION,
        { fallbackOnInvalidJson: null }
      );
      if (!deleteBody.ok) {
        return deleteBody.response;
      }
      raw = deleteBody.data;
    }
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
