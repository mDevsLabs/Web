import type { Metadata } from "next";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { RouteSkeleton } from "@/components/common/route-skeleton";
import { getMaiUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Plugins | mAI" };

async function McpRedirectContent({
  searchParams,
}: {
  searchParams: Promise<{ create?: string }>;
}) {
  await io();
  const [user, params] = await Promise.all([getMaiUser(), searchParams]);
  if (!user) {
    return redirect("/login");
  }
  if (params.create === "1") {
    return redirect("/tools/plugins/custom/new");
  }
  return redirect("/tools?tab=plugins");
}

export default function McpPage({
  searchParams,
}: {
  searchParams: Promise<{ create?: string }>;
}) {
  return (
    <Suspense fallback={<RouteSkeleton cards={1} />}>
      <McpRedirectContent searchParams={searchParams} />
    </Suspense>
  );
}
