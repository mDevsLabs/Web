import { requireCodeBearerUser } from "@/lib/code/auth-bearer";
import { handleCodeMcpGatewayPost } from "@/lib/code/mcp-gateway";

export const maxDuration = 60;

type RouteContext = {
  params: Promise<{ target: string }>;
};

export async function POST(request: Request, context: RouteContext) {
  const auth = await requireCodeBearerUser(request);
  if (!auth.ok) {
    return auth.response;
  }
  const { target } = await context.params;
  return handleCodeMcpGatewayPost({
    request,
    target,
    userId: auth.userId,
  });
}

export async function GET(request: Request) {
  const auth = await requireCodeBearerUser(request);
  if (!auth.ok) {
    return auth.response;
  }
  return new Response(null, {
    headers: { Allow: "POST, DELETE" },
    status: 405,
  });
}

export async function DELETE(request: Request) {
  const auth = await requireCodeBearerUser(request);
  if (!auth.ok) {
    return auth.response;
  }
  return new Response(null, { status: 204 });
}
