"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { useSWRConfig } from "swr";
import { MayAvatar } from "@/components/may/may-avatar";
import { Button } from "@/components/ui/button";
import {
  MAY_DISPLAY_NAME_MAX_LENGTH,
  MAY_NAME,
  type MaySettingsDTO,
  resolveMayDisplayName,
} from "@/lib/may/contracts";
import { MayHistoryAndDataSections } from "./may/may-history-sections";
import { MayPermissionsSection } from "./may/may-permissions-section";
import { MayProfileSections } from "./may/may-profile-sections";
import type {
  ApprovalHistoryItem,
  DeviceItem,
  InterestItem,
  PluginReviewItem,
  SharedMemoryItem,
  VersionItem,
} from "./may/types";

/**
 * Onglet Paramètres dédié à May : charge les réglages et historiques puis
 * délègue l'affichage aux sections de `./may/*`.
 */
export function MayTab() {
  const { mutate } = useSWRConfig();
  const [loading, setLoading] = useState(true);
  const [unavailableReason, setUnavailableReason] = useState<string | null>(
    null
  );
  const [settings, setSettings] = useState<MaySettingsDTO | null>(null);
  const [displayNameDraft, setDisplayNameDraft] = useState<string>(MAY_NAME);
  const [savingDisplayName, setSavingDisplayName] = useState(false);
  const [interests, setInterests] = useState<InterestItem[]>([]);
  const [memories, setMemories] = useState<SharedMemoryItem[]>([]);
  const [memoryLimit, setMemoryLimit] = useState(50);
  const [memoryQuery, setMemoryQuery] = useState("");
  const [newInterest, setNewInterest] = useState("");
  const [newMemory, setNewMemory] = useState("");
  const [approvals, setApprovals] = useState<ApprovalHistoryItem[]>([]);
  const [reviews, setReviews] = useState<PluginReviewItem[]>([]);
  const [devices, setDevices] = useState<DeviceItem[]>([]);
  const [versions, setVersions] = useState<VersionItem[]>([]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const settingsRes = await fetch("/api/may/settings", {
        cache: "no-store",
      });
      if (!settingsRes.ok) {
        const err = (await settingsRes.json().catch(() => ({}))) as {
          message?: string;
        };
        setUnavailableReason(
          err.message || "May est réservée aux forfaits mAI Plus, Pro et Max."
        );
        setLoading(false);
        return;
      }
      const settingsData = (await settingsRes.json()) as {
        settings: MaySettingsDTO;
      };
      setSettings(settingsData.settings);
      setDisplayNameDraft(
        resolveMayDisplayName(settingsData.settings.displayName)
      );

      const [intRes, memRes, appRes, revRes, devRes, verRes] =
        await Promise.all([
          fetch("/api/may/interests", { cache: "no-store" }).catch(() => null),
          fetch("/api/may/memory", { cache: "no-store" }).catch(() => null),
          fetch("/api/may/approvals", { cache: "no-store" }).catch(() => null),
          fetch("/api/may/plugin-reviews", { cache: "no-store" }).catch(
            () => null
          ),
          fetch("/api/may/devices", { cache: "no-store" }).catch(() => null),
          fetch("/api/may/versions", { cache: "no-store" }).catch(() => null),
        ]);

      if (intRes?.ok) {
        const d = (await intRes.json()) as { interests: InterestItem[] };
        setInterests(d.interests ?? []);
      }
      if (memRes?.ok) {
        const d = (await memRes.json()) as {
          limit: number;
          memories: SharedMemoryItem[];
        };
        setMemories(d.memories ?? []);
        setMemoryLimit(d.limit ?? 50);
      }
      if (appRes?.ok) {
        const d = (await appRes.json()) as {
          approvals: ApprovalHistoryItem[];
        };
        setApprovals(d.approvals ?? []);
      }
      if (revRes?.ok) {
        const d = (await revRes.json()) as { reviews: PluginReviewItem[] };
        setReviews(d.reviews ?? []);
      }
      if (devRes?.ok) {
        const d = (await devRes.json()) as { devices: DeviceItem[] };
        setDevices(d.devices ?? []);
      }
      if (verRes?.ok) {
        const d = (await verRes.json()) as { versions: VersionItem[] };
        setVersions(d.versions ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const patchSettings = async (patch: Record<string, unknown>) => {
    const currentName = resolveMayDisplayName(settings?.displayName);
    const res = await fetch("/api/may/settings", {
      body: JSON.stringify(patch),
      headers: { "Content-Type": "application/json" },
      method: "PUT",
    });
    if (!res.ok) {
      toast.error(`Impossible de mettre à jour ce réglage de ${currentName}.`);
      return;
    }
    const data = (await res.json()) as { settings: MaySettingsDTO };
    setSettings(data.settings);
    setDisplayNameDraft(resolveMayDisplayName(data.settings.displayName));
    void mutate("/api/may/status");
    toast.success(
      `Réglages de ${resolveMayDisplayName(data.settings.displayName)} enregistrés.`
    );
  };

  const addInterest = async () => {
    const clean = newInterest.trim();
    if (!clean) return;
    const res = await fetch("/api/may/interests", {
      body: JSON.stringify({ label: clean }),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    });
    if (!res.ok) {
      toast.error("Impossible d'ajouter ce centre d'intérêt.");
      return;
    }
    setNewInterest("");
    await loadAll();
  };

  const deleteInterest = async (id: string) => {
    const res = await fetch(`/api/may/interests?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (res.ok) {
      setInterests((prev) => prev.filter((i) => i.id !== id));
      toast.success("Centre d'intérêt supprimé.");
    }
  };

  const addMemory = async () => {
    const clean = newMemory.trim();
    if (!clean) return;
    const res = await fetch("/api/may/memory", {
      body: JSON.stringify({ content: clean }),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { message?: string };
      toast.error(err.message || "Impossible d'ajouter ce souvenir.");
      return;
    }
    setNewMemory("");
    await loadAll();
  };

  const deleteMemory = async (id: string) => {
    const res = await fetch(`/api/may/memory?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (res.ok) {
      setMemories((prev) => prev.filter((m) => m.id !== id));
      toast.success("Souvenir supprimé.");
    }
  };

  const revokeDevice = async (id: string) => {
    const res = await fetch(`/api/may/devices?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (res.ok) {
      setDevices((prev) => prev.filter((d) => d.id !== id));
      toast.success("Appareil révoqué.");
    }
  };

  const restoreVersion = async (id: string) => {
    const res = await fetch(
      `/api/may/versions/${encodeURIComponent(id)}/restore`,
      { method: "POST" }
    );
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { message?: string };
      toast.error(err.message || "Restauration impossible.");
      return;
    }
    toast.success(
      `Ancienne réponse restaurée dans le fil de ${resolveMayDisplayName(settings?.displayName)}.`
    );
    await loadAll();
  };

  const handleExport = async () => {
    const res = await fetch("/api/may/export", { method: "POST" });
    if (!res.ok) {
      toast.error(
        `Impossible d'exporter vos données ${resolveMayDisplayName(settings?.displayName)}.`
      );
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `mai-may-export-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(
      `Export ${resolveMayDisplayName(settings?.displayName)} téléchargé.`
    );
  };

  if (loading) {
    return (
      <div className="py-6 max-w-4xl space-y-4">
        <div className="surface-card space-y-4">
          <div className="flex items-center gap-3">
            <MayAvatar state="breathing" variant="header" />
            <div className="space-y-1.5">
              <div className="h-4 w-32 animate-pulse rounded bg-muted" />
              <div className="h-3 w-56 animate-pulse rounded bg-muted/70" />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="h-10 animate-pulse rounded-lg bg-muted/50" />
            <div className="h-10 animate-pulse rounded-lg bg-muted/50" />
            <div className="h-10 animate-pulse rounded-lg bg-muted/50" />
            <div className="h-10 animate-pulse rounded-lg bg-muted/50" />
          </div>
        </div>
      </div>
    );
  }

  if (unavailableReason || !settings) {
    return (
      <div className="py-6 max-w-3xl">
        <div className="surface-card fade-up space-y-4">
          <div className="flex items-center gap-3">
            <MayAvatar state="breathing" variant="header" />
            <div>
              <h2 className="text-lg font-semibold">May</h2>
              <p className="text-sm text-muted-foreground">
                {unavailableReason}
              </p>
            </div>
          </div>
          <Button asChild size="sm">
            <Link href="/site/pricing">Découvrir Plus, Pro et Max</Link>
          </Button>
        </div>
      </div>
    );
  }

  const assistantName = resolveMayDisplayName(settings.displayName);

  const saveDisplayName = async (nextRaw: string | null) => {
    setSavingDisplayName(true);
    try {
      const normalized =
        nextRaw === null
          ? null
          : nextRaw.trim().slice(0, MAY_DISPLAY_NAME_MAX_LENGTH);
      await patchSettings({
        displayName: normalized ? normalized : null,
      });
    } finally {
      setSavingDisplayName(false);
    }
  };

  return (
    <div className="py-6 max-w-4xl space-y-6">
      <MayProfileSections
        assistantName={assistantName}
        displayNameDraft={displayNameDraft}
        interests={interests}
        memories={memories}
        memoryLimit={memoryLimit}
        memoryQuery={memoryQuery}
        newInterest={newInterest}
        newMemory={newMemory}
        onAddInterest={() => void addInterest()}
        onAddMemory={() => void addMemory()}
        onDeleteInterest={(id) => void deleteInterest(id)}
        onDeleteMemory={(id) => void deleteMemory(id)}
        onDisplayNameDraftChange={setDisplayNameDraft}
        onMemoryQueryChange={setMemoryQuery}
        onNewInterestChange={setNewInterest}
        onNewMemoryChange={setNewMemory}
        onPatchSettings={(patch) => void patchSettings(patch)}
        onSaveDisplayName={(nextRaw) => void saveDisplayName(nextRaw)}
        savingDisplayName={savingDisplayName}
        settings={settings}
      />
      <MayPermissionsSection
        assistantName={assistantName}
        onPatchSettings={(patch) => void patchSettings(patch)}
        settings={settings}
      />
      <MayHistoryAndDataSections
        approvals={approvals}
        assistantName={assistantName}
        devices={devices}
        onExport={() => void handleExport()}
        onRestoreVersion={(id) => void restoreVersion(id)}
        onRevokeDevice={(id) => void revokeDevice(id)}
        reviews={reviews}
        settings={settings}
        versions={versions}
      />
    </div>
  );
}
