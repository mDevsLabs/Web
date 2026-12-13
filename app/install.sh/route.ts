import {
  INSTALL_SCRIPT_CONTENT_TYPE,
  INSTALL_SCRIPT_SH,
} from "@/lib/code/install-script";

export function GET() {
  return new Response(INSTALL_SCRIPT_SH, {
    headers: {
      "Cache-Control": "public, max-age=300, stale-while-revalidate=600",
      "Content-Type": INSTALL_SCRIPT_CONTENT_TYPE,
    },
    status: 200,
  });
}
