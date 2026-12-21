import { errorResponse } from "@/lib/api/error-response";
import { requireUser } from "@/lib/auth/require-user";
import { listBlackworldShopItems } from "@/lib/blackline/shop-queries";

export async function GET() {
  const session = await requireUser();
  if (!session) {
    return errorResponse("auth_required");
  }
  try {
    const items = await listBlackworldShopItems();
    return Response.json(
      { items },
      {
        headers: {
          "Cache-Control": "private, max-age=60, stale-while-revalidate=300",
        },
      }
    );
  } catch (error) {
    console.error("GET /api/blackline/shop", error);
    return errorResponse("database_error");
  }
}
