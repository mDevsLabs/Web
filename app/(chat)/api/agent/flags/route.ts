import { getAgentChannelInfo } from "@/lib/agent/channel";
import { getAgentFlags } from "@/lib/agent/flags";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import { resolveEffectiveUserTier } from "@/lib/chat/auth";

// Le client a besoin de connaître les fonctionnalités réellement actives
// (Agent activé, plugins, MCP, artifacts, approbations, réflexion) et le canal
// de diffusion, pour adapter l'interface sans jamais décider de l'accès.
// Le tier exposé est résolu en mode fail-closed depuis `users.tier` — jamais de
// repli sur le JWT en cas d'indisponibilité de la base.
export async function GET() {
  const session = await requireUser();
  if (!session) {
    return unauthorizedResponse();
  }

  const tierResult = await resolveEffectiveUserTier(session.user);
  if (!tierResult.ok) {
    return tierResult.response;
  }

  return Response.json(
    {
      channel: getAgentChannelInfo(),
      flags: getAgentFlags(),
      tier: tierResult.tier,
    },
    {
      headers: {
        "Cache-Control": "private, no-cache, no-store, must-revalidate",
      },
    }
  );
}
