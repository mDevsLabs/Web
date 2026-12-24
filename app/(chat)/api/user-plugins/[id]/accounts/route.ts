import { NextResponse } from "next/server";
import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import {
  errorResponse,
  logError,
  zodIssuesMessage,
} from "@/lib/api/error-response";
import { getMaiUser } from "@/lib/auth/session";
import { MAX_ACCOUNT_ALIAS_LENGTH } from "@/lib/integrations/accounts";
import {
  listUserPluginAccountSummaries,
  renameUserPluginAccount,
  revokeUserPluginAccount,
  setPrimaryUserPluginAccount,
} from "@/lib/plugins/core/user-plugin-accounts";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

const patchSchema = z.object({
  accountId: z.string().uuid(),
  displayAlias: z.string().max(MAX_ACCOUNT_ALIAS_LENGTH).nullable().optional(),
  makePrimary: z.boolean().optional(),
});

const deleteSchema = z.object({
  accountId: z.string().uuid(),
});

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getMaiUser();
  if (!user) return errorResponse("auth_required");
  const { id } = await params;
  try {
    const accounts = await listUserPluginAccountSummaries({
      pluginId: id,
      userId: user.id || user.email,
    });
    return NextResponse.json({ accounts });
  } catch (error) {
    logError("GET /api/user-plugins/[id]/accounts", error);
    return errorResponse("database_error");
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const refused = refuserMutationCrossOrigin(request);
  if (refused) return refused;
  const user = await getMaiUser();
  if (!user) return errorResponse("auth_required");
  const { id } = await params;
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
  const parsed = patchSchema.safeParse(bodyResult.data);
  if (!parsed.success) {
    return errorResponse("invalid_request", {
      message: zodIssuesMessage(parsed.error),
    });
  }
  const userId = user.id || user.email;
  try {
    if (parsed.data.displayAlias !== undefined) {
      const ok = await renameUserPluginAccount({
        accountId: parsed.data.accountId,
        displayAlias: parsed.data.displayAlias,
        pluginId: id,
        userId,
      });
      if (!ok) {
        return errorResponse("not_found", { message: "Compte introuvable." });
      }
    }
    if (parsed.data.makePrimary === true) {
      const ok = await setPrimaryUserPluginAccount({
        accountId: parsed.data.accountId,
        pluginId: id,
        userId,
      });
      if (!ok) {
        return errorResponse("not_found", { message: "Compte introuvable." });
      }
    }
    const accounts = await listUserPluginAccountSummaries({
      pluginId: id,
      userId,
    });
    return NextResponse.json({ accounts, ok: true });
  } catch (error) {
    logError("PATCH /api/user-plugins/[id]/accounts", error);
    return errorResponse("database_error");
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const refused = refuserMutationCrossOrigin(request);
  if (refused) return refused;
  const user = await getMaiUser();
  if (!user) return errorResponse("auth_required");
  const { id } = await params;
  const bodyResult2 = await readBoundedJsonBody(
    request,
    BODY_LIMITS.SIMPLE_ACTION,
    {
      fallbackOnInvalidJson: null,
    }
  );
  if (!bodyResult2.ok) {
    return bodyResult2.response;
  }
  const parsed = deleteSchema.safeParse(bodyResult2.data);
  if (!parsed.success) {
    return errorResponse("invalid_request", {
      message: zodIssuesMessage(parsed.error),
    });
  }
  const userId = user.id || user.email;
  try {
    const ok = await revokeUserPluginAccount({
      accountId: parsed.data.accountId,
      pluginId: id,
      userId,
    });
    if (!ok) {
      return errorResponse("not_found", { message: "Compte introuvable." });
    }
    const accounts = await listUserPluginAccountSummaries({
      pluginId: id,
      userId,
    });
    return NextResponse.json({ accounts, ok: true });
  } catch (error) {
    logError("DELETE /api/user-plugins/[id]/accounts", error);
    return errorResponse("database_error");
  }
}
