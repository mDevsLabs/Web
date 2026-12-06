import type { Metadata } from "next";
import { normalizeToolsTab } from "@/lib/tools/tabs";
import ToolsClient from "./tools-client";

export const metadata: Metadata = {
  description: "Gérez vos plugins et vos Skills au même endroit.",
  title: "Applications — Plugins et Skills | mAI",
};

export default async function ToolsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const params = await searchParams;
  const activeTab = normalizeToolsTab(params.tab);

  return <ToolsClient initialTab={activeTab} />;
}
