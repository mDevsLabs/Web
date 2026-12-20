import { connection, NextResponse } from "next/server";
import { getMaintenanceStatus } from "@/lib/maintenance/maintenance-service";

export async function GET() {
  await connection();
  const status = await getMaintenanceStatus({ forceRefresh: true });
  return NextResponse.json(status, {
    headers: {
      "Cache-Control": "no-store, max-age=0",
    },
  });
}
