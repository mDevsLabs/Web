"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import useSWR from "swr";
import { confirmInApp } from "@/lib/ui/app-dialog";
import { fetcher } from "@/lib/utils";

/**
 * État et persistance des préférences globales MCP (onglet Paramètres) ainsi
 * que la purge des journaux d'appels.
 */
export function useMcpPreferences({
  mutateLogs,
}: {
  mutateLogs: () => Promise<unknown>;
}) {
  const [mcpKillSwitch, setMcpKillSwitch] = useState(false);
  const [mcpDefaultApproval, setMcpDefaultApproval] = useState<
    "always_allow" | "write_only" | "ask_permission"
  >("write_only");
  const [mcpDefaultTimeout, setMcpDefaultTimeout] = useState(15_000);
  const [mcpDefaultRateLimit, setMcpDefaultRateLimit] = useState(60);
  const [mcpAllowStdio, setMcpAllowStdio] = useState(true);
  const [mcpRetention, setMcpRetention] = useState(30);
  const [isSavingMcpPrefs, setIsSavingMcpPrefs] = useState(false);

  const { data: mcpPrefsData, mutate: mutateMcpPrefs } = useSWR(
    "/api/user/mcp-preferences",
    fetcher,
    { dedupingInterval: 10_000 }
  );

  useEffect(() => {
    if (mcpPrefsData) {
      if (typeof mcpPrefsData.globalKillSwitch === "boolean") {
        setMcpKillSwitch(mcpPrefsData.globalKillSwitch);
      }
      if (mcpPrefsData.defaultRequireApproval) {
        setMcpDefaultApproval(mcpPrefsData.defaultRequireApproval);
      }
      if (mcpPrefsData.defaultTimeoutMs) {
        setMcpDefaultTimeout(mcpPrefsData.defaultTimeoutMs);
      }
      if (mcpPrefsData.defaultRateLimitPerMin) {
        setMcpDefaultRateLimit(mcpPrefsData.defaultRateLimitPerMin);
      }
      if (typeof mcpPrefsData.allowStdio === "boolean") {
        setMcpAllowStdio(mcpPrefsData.allowStdio);
      }
      if (mcpPrefsData.retentionDays) {
        setMcpRetention(Math.min(mcpPrefsData.retentionDays, 50));
      }
    }
  }, [mcpPrefsData]);

  const handleSaveMcpPrefs = async () => {
    setIsSavingMcpPrefs(true);
    try {
      const res = await fetch("/api/user/mcp-preferences", {
        body: JSON.stringify({
          allowStdio: mcpAllowStdio,
          defaultRateLimitPerMin: mcpDefaultRateLimit,
          defaultRequireApproval: mcpDefaultApproval,
          defaultTimeoutMs: mcpDefaultTimeout,
          globalKillSwitch: mcpKillSwitch,
          retentionDays: Math.min(Math.max(Math.round(mcpRetention), 1), 50),
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      if (!res.ok) {
        throw new Error("Erreur sauvegarde");
      }
      toast.success("Préférences MCP enregistrées !");
      mutateMcpPrefs();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Erreur");
    } finally {
      setIsSavingMcpPrefs(false);
    }
  };

  const handlePurgeMcp = async () => {
    if (
      !(await confirmInApp(
        "Purger TOUS les journaux d'appels MCP ? Cette action est irréversible."
      ))
    ) {
      return;
    }
    try {
      const r = await fetch("/api/mcp/purge", {
        body: JSON.stringify({ retentionDays: 0 }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const d = await r.json();
      toast.success(`${d.deleted} logs purgés`);
      await mutateLogs();
    } catch {
      toast.error("Erreur purge");
    }
  };

  return {
    handlePurgeMcp,
    handleSaveMcpPrefs,
    isSavingMcpPrefs,
    mcpAllowStdio,
    mcpDefaultApproval,
    mcpDefaultRateLimit,
    mcpDefaultTimeout,
    mcpKillSwitch,
    mcpRetention,
    setMcpAllowStdio,
    setMcpDefaultApproval,
    setMcpDefaultRateLimit,
    setMcpDefaultTimeout,
    setMcpKillSwitch,
    setMcpRetention,
  };
}
