import type { Metadata } from "next";
import { normalizeToolsTab } from "@/lib/tools/tabs";
import ToolsClient from "./tools-client";

export const metadata: Metadata = {
  description: "Gérez vos plugins, serveurs MCP et Skills au même endroit.",
  title: "Tools — Plugins, MCP et Skills | mAI",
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
