import rootPkg from "@/package.json";

// Les WebViews détectent le déploiement courant sans mettre en cache sa version.
export async function GET() {
  return Response.json(
    {
      buildId: process.env.NEXT_PUBLIC_MAI_WEB_BUILD_ID,
      channel: rootPkg.maiChannel,
      release: rootPkg.maiRelease,
      version: rootPkg.version,
    },
    { headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}
