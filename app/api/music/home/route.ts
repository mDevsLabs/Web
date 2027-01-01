import { NextResponse } from "next/server";
import { errorResponse, logError } from "@/lib/api/error-response";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import { getMusicHomeData } from "@/lib/music/queries";

export async function GET() {
  const auth = await requireUser();
  if (!auth) {
    return unauthorizedResponse();
  }
  try {
    const data = await getMusicHomeData(auth.userId);
    return NextResponse.json(data, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    logError("GET /api/music/home", error);
    return errorResponse("internal_error", {
      message: "Impossible de charger l'accueil mAI Music.",
    });
  }
}
