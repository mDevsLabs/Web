"use client";

import {
  DownloadIcon as Download,
  ExternalLink,
  HistoryIcon as History,
  MonitorIcon,
  Plus,
  RotateCcwIcon as RotateCcw,
  ShieldAlert,
  Smartphone,
  Trash2,
} from "@mdevs/icons";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { useSWRConfig } from "swr";
import { MayAvatar } from "@/components/may/may-avatar";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DEFAULT_MAY_CONNECTOR_ALERT_PREFS,
  DEFAULT_MAY_CONNECTOR_WRITE_CATEGORIES,
  MAY_CONNECTOR_ALERT_TYPES,
  MAY_CONNECTOR_WRITE_CATEGORIES,
  MAY_CONNECTOR_WRITE_CATEGORY_LABELS,
  MAY_DISPLAY_NAME_MAX_LENGTH,
  MAY_EMOJI_LEVEL_LABELS,
  MAY_NAME,
  MAY_PROACTIVITY_LABELS,
  MAY_REACTIONS_MODE_LABELS,
  MAY_RESPONSE_LENGTH_LABELS,
  MAY_TONE_LABELS,
  MAY_WRITE_CATEGORIES,
  MAY_WRITE_CATEGORY_LABELS,
  type MayConnectorAlertType,
  type MayEmojiLevel,
  type MayProactivityLevel,
  type MayReactionsMode,
  type MayResponseLength,
  type MaySettingsDTO,
  type MayTone,
  resolveMayDisplayName,
} from "@/lib/may/contracts";

const CONNECTOR_ALERT_LABELS: Record<
  MayConnectorAlertType,
  { description: string; label: string }
> = {
  calendar_conflict: {
    description:
      "Alerter lorsqu'un conflit horaire est détecté dans Google Agenda.",
    label: "Conflits d'agenda",
  },
  github_pr_review_requested: {
    description:
      "Alerter lorsqu'une pull request GitHub demande votre relecture.",
    label: "Relecture de PR GitHub",
  },
  github_workflow_failed: {
    description:
      "Alerter lorsqu'un workflow GitHub Actions échoue sur vos dépôts.",
    label: "Échec de workflow GitHub",
  },
  vercel_deploy_failed: {
    description: "Alerter lorsqu'un déploiement Vercel échoue.",
    label: "Échec de déploiement Vercel",
  },
};

type InterestItem = {
  confidence: number;
  createdAt: string;
  id: string;
  label: string;
  origin: "declared" | "inferred" | "manual";
  sourceMessageDate: string | null;
  sourceMessageExcerpt: string | null;
  sourceMessageId: string | null;
};

type SharedMemoryItem = {
  content: string;
  createdAt: string;
  id: string;
  isEnabled: boolean;
  isImportant: boolean;
  kind: string;
  origin: string;
  sourceMessageId: string | null;
};

type ApprovalHistoryItem = {
  createdAt: string;
  decidedAt: string | null;
  denyReason: string | null;
  expiresAt: string;
  id: string;
  status: string;
  toolId: string;
};

type PluginReviewItem = {
  createdAt: string;
  findings: Array<{
    detail: string;
    findingType: string;
    id: string;
    pluginName: string;
    reportStatus: string;
    severity: string;
  }>;
  id: string;
  status: string;
};

type DeviceItem = {
  createdAt: string;
  deviceLabel: string | null;
  id: string;
  lastUsedAt: string;
  platform: "ios" | "android";
};

type VersionItem = {
  author: "user" | "may";
  createdAt: string;
  excerpt: string;
  id: string;
  messageId: string;
  reason: "edit" | "regenerate";
};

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

  const declaredInterests = interests.filter((i) => i.origin !== "inferred");
  const inferredInterests = interests.filter((i) => i.origin === "inferred");
  const filteredMemories = memories.filter((m) =>
    memoryQuery.trim()
      ? m.content.toLowerCase().includes(memoryQuery.trim().toLowerCase())
      : true
  );

  return (
    <div className="py-6 max-w-4xl space-y-6">
      {/* 1. Profil May */}
      <section className="surface-card space-y-4 scroll-mt-6" id="may-profile">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <MayAvatar interactive state="breathing" variant="header" />
            <div>
              <h2 className="text-base font-semibold">
                Profil de {resolveMayDisplayName(settings.displayName)}
              </h2>
              <p className="text-xs text-muted-foreground">
                Son nom est personnalisable. Son avatar étoile arc-en-ciel reste
                fixe.
              </p>
            </div>
          </div>
          <Button asChild size="sm" variant="outline">
            <Link href="/may">Ouvrir le fil</Link>
          </Button>
        </div>

        <div className="space-y-1.5">
          <label
            className="text-xs font-medium text-muted-foreground"
            htmlFor="may-display-name"
          >
            Nom affiché (avatar fixe)
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              className="field-input flex-1"
              id="may-display-name"
              maxLength={MAY_DISPLAY_NAME_MAX_LENGTH}
              onChange={(e) => setDisplayNameDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void saveDisplayName(displayNameDraft);
                }
              }}
              placeholder={MAY_NAME}
              type="text"
              value={displayNameDraft}
            />
            <Button
              disabled={
                savingDisplayName ||
                resolveMayDisplayName(displayNameDraft) ===
                  resolveMayDisplayName(settings.displayName)
              }
              onClick={() => void saveDisplayName(displayNameDraft)}
              size="sm"
              type="button"
              variant="outline"
            >
              {savingDisplayName ? "Enregistrement…" : "Enregistrer"}
            </Button>
            {resolveMayDisplayName(settings.displayName) === MAY_NAME ? null : (
              <Button
                disabled={savingDisplayName}
                onClick={() => void saveDisplayName(null)}
                size="sm"
                type="button"
                variant="ghost"
              >
                Réinitialiser
              </Button>
            )}
          </div>
        </div>

        <p className="surface-muted text-xs text-muted-foreground">
          {assistantName} suit également votre mémoire partagée et les consignes
          définies dans l&apos;onglet{" "}
          <Link
            className="font-medium text-foreground underline underline-offset-2"
            href="/settings?tab=personalization"
          >
            Personnalisation
          </Link>
          .
        </p>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="space-y-1 text-xs">
            <span className="font-medium text-muted-foreground">Ton</span>
            <select
              className="field-input w-full"
              onChange={(e) =>
                patchSettings({ tone: e.target.value as MayTone })
              }
              value={settings.tone}
            >
              <option value="warm_natural">
                {MAY_TONE_LABELS.warm_natural}
              </option>
              <option value="direct">{MAY_TONE_LABELS.direct}</option>
              <option value="calm">{MAY_TONE_LABELS.calm}</option>
              <option value="playful">{MAY_TONE_LABELS.playful}</option>
            </select>
          </label>

          <label className="space-y-1 text-xs">
            <span className="font-medium text-muted-foreground">
              Emojis dans ses réponses
            </span>
            <select
              className="field-input w-full"
              onChange={(e) =>
                patchSettings({ emojiLevel: e.target.value as MayEmojiLevel })
              }
              value={settings.emojiLevel}
            >
              <option value="none">{MAY_EMOJI_LEVEL_LABELS.none}</option>
              <option value="subtle">{MAY_EMOJI_LEVEL_LABELS.subtle}</option>
              <option value="balanced">
                {MAY_EMOJI_LEVEL_LABELS.balanced}
              </option>
              <option value="expressive">
                {MAY_EMOJI_LEVEL_LABELS.expressive}
              </option>
            </select>
          </label>

          <label className="space-y-1 text-xs">
            <span className="font-medium text-muted-foreground">
              Longueur des réponses
            </span>
            <select
              className="field-input w-full"
              onChange={(e) =>
                patchSettings({
                  responseLength: e.target.value as MayResponseLength,
                })
              }
              value={settings.responseLength}
            >
              <option value="concise">
                {MAY_RESPONSE_LENGTH_LABELS.concise}
              </option>
              <option value="balanced">
                {MAY_RESPONSE_LENGTH_LABELS.balanced}
              </option>
              <option value="detailed">
                {MAY_RESPONSE_LENGTH_LABELS.detailed}
              </option>
            </select>
          </label>

          <label className="space-y-1 text-xs">
            <span className="font-medium text-muted-foreground">
              Proactivité
            </span>
            <select
              className="field-input w-full"
              onChange={(e) =>
                patchSettings({
                  proactivityLevel: e.target.value as MayProactivityLevel,
                })
              }
              value={settings.proactivityLevel}
            >
              <option value="low">{MAY_PROACTIVITY_LABELS.low}</option>
              <option value="balanced">
                {MAY_PROACTIVITY_LABELS.balanced}
              </option>
              <option value="high">{MAY_PROACTIVITY_LABELS.high}</option>
            </select>
          </label>

          <label className="space-y-1 text-xs">
            <span className="font-medium text-muted-foreground">
              Réactions emoji de {assistantName}
            </span>
            <select
              className="field-input w-full"
              onChange={(e) =>
                patchSettings({
                  mayReactionsMode: e.target.value as MayReactionsMode,
                })
              }
              value={settings.mayReactionsMode}
            >
              <option value="off">{MAY_REACTIONS_MODE_LABELS.off}</option>
              <option value="discreet">
                {MAY_REACTIONS_MODE_LABELS.discreet} (par défaut)
              </option>
              <option value="expressive">
                {MAY_REACTIONS_MODE_LABELS.expressive}
              </option>
            </select>
          </label>

          <label className="space-y-1 text-xs">
            <span className="font-medium text-muted-foreground">
              Fuseau horaire (minuit strict du briefing)
            </span>
            <input
              className="field-input w-full"
              defaultValue={settings.timezone}
              onBlur={(e) => {
                if (e.target.value.trim() !== settings.timezone) {
                  void patchSettings({ timezone: e.target.value.trim() });
                }
              }}
            />
          </label>
        </div>
      </section>

      {/* 2. Centres d'intérêt */}
      <section
        className="surface-card space-y-4 scroll-mt-6"
        id="may-interests"
      >
        <div>
          <h3 className="text-base font-semibold">Centres d&apos;intérêt</h3>
          <p className="text-xs text-muted-foreground">
            Les intérêts déduits affichent leur source exacte. En supprimer un
            empêche {assistantName} de le redéduire depuis cette même source.
            Les catégories sensibles (santé, politique, religion, orientation,
            finances personnelles, adresse précise) ne sont jamais déduites.
          </p>
        </div>

        <div className="flex gap-2">
          <input
            className="field-input flex-1"
            onChange={(e) => setNewInterest(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void addInterest();
              }
            }}
            placeholder="Ajouter un centre d'intérêt…"
            value={newInterest}
          />
          <Button
            onClick={addInterest}
            size="sm"
            type="button"
            variant="outline"
          >
            <Plus className="mr-1 size-4" />
            Ajouter
          </Button>
        </div>

        <div className="space-y-3">
          <div>
            <p className="mb-2 text-xs font-medium text-muted-foreground">
              Déclarés & ajoutés manuellement ({declaredInterests.length})
            </p>
            <div className="flex flex-wrap gap-2">
              {declaredInterests.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  Aucun pour l&apos;instant.
                </p>
              ) : (
                declaredInterests.map((item) => (
                  <span
                    className="inline-flex items-center gap-1.5 rounded-full border border-border/70 px-3 py-1 text-xs"
                    key={item.id}
                  >
                    {item.label}
                    <button
                      aria-label={`Supprimer ${item.label}`}
                      className="text-muted-foreground hover:text-destructive"
                      onClick={() => deleteInterest(item.id)}
                      type="button"
                    >
                      <Trash2 className="size-3" />
                    </button>
                  </span>
                ))
              )}
            </div>
          </div>

          <div className="border-t border-border/60 pt-3">
            <p className="mb-2 text-xs font-medium text-muted-foreground">
              Déduits silencieusement par {assistantName} (
              {inferredInterests.length})
            </p>
            {inferredInterests.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Aucun intérêt déduit automatiquement pour le moment.
              </p>
            ) : (
              <div className="space-y-2">
                {inferredInterests.map((item) => (
                  <div
                    className="flex items-start justify-between gap-3 rounded-xl border border-border/60 p-3 text-xs"
                    key={item.id}
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-foreground">
                          {item.label}
                        </span>
                        <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">
                          Confiance {Math.round(item.confidence * 100)} %
                        </span>
                        {item.sourceMessageDate && (
                          <span className="text-muted-foreground">
                            {new Date(
                              item.sourceMessageDate
                            ).toLocaleDateString("fr-FR")}
                          </span>
                        )}
                      </div>
                      {item.sourceMessageExcerpt && (
                        <p className="italic text-muted-foreground">
                          « {item.sourceMessageExcerpt} »
                        </p>
                      )}
                      {item.sourceMessageId && (
                        <Link
                          className="inline-flex items-center gap-1 text-info underline"
                          href={`/may?message=${encodeURIComponent(item.sourceMessageId)}`}
                        >
                          Voir le message source
                          <ExternalLink className="size-3" />
                        </Link>
                      )}
                    </div>
                    <Button
                      onClick={() => deleteInterest(item.id)}
                      size="sm"
                      type="button"
                      variant="ghost"
                    >
                      <Trash2 className="size-3.5 text-destructive" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 3. Mémoire partagée */}
      <section className="surface-card space-y-4 scroll-mt-6" id="may-memory">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold">Mémoire partagée</h3>
            <p className="text-xs text-muted-foreground">
              Partagée avec Chat, Agent et Plan (Plan est strictement lecture
              seule). {memories.length} / {memoryLimit} souvenirs.
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            className="field-input flex-1"
            onChange={(e) => setMemoryQuery(e.target.value)}
            placeholder="Filtrer vos souvenirs…"
            value={memoryQuery}
          />
          <div className="flex flex-1 gap-2">
            <input
              className="field-input flex-1"
              onChange={(e) => setNewMemory(e.target.value)}
              placeholder="Ajouter un souvenir manuel…"
              value={newMemory}
            />
            <Button
              onClick={addMemory}
              size="sm"
              type="button"
              variant="outline"
            >
              Ajouter
            </Button>
          </div>
        </div>

        <div className="max-h-72 space-y-2 overflow-y-auto">
          {filteredMemories.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              Aucun souvenir correspondant.
            </p>
          ) : (
            filteredMemories.map((mem) => (
              <div
                className="flex items-start justify-between gap-3 rounded-xl border border-border/60 p-3 text-xs"
                key={mem.id}
              >
                <div className="space-y-1">
                  <p className="text-foreground">{mem.content}</p>
                  <p className="text-[11px] text-muted-foreground">
                    Origine : {mem.origin} · Type : {mem.kind} ·{" "}
                    {new Date(mem.createdAt).toLocaleDateString("fr-FR")}
                  </p>
                </div>
                <Button
                  onClick={() => deleteMemory(mem.id)}
                  size="sm"
                  type="button"
                  variant="ghost"
                >
                  <Trash2 className="size-3.5 text-destructive" />
                </Button>
              </div>
            ))
          )}
        </div>
      </section>

      {/* 4. Permissions d'écriture */}
      <section
        className="surface-card space-y-4 scroll-mt-6"
        id="may-permissions"
      >
        <div>
          <h3 className="text-base font-semibold">
            Permissions d&apos;écriture
          </h3>
          <p className="text-xs text-muted-foreground">
            Effet immédiat. Tout outil dont l&apos;effet est inconnu est bloqué
            par défaut jusqu&apos;à votre approbation (fail-closed).
          </p>
        </div>

        <div className="space-y-2">
          {MAY_WRITE_CATEGORIES.map((cat) => {
            const meta = MAY_WRITE_CATEGORY_LABELS[cat];
            const enabled = settings.writeCategories[cat];
            return (
              <label
                className="flex cursor-pointer items-start justify-between gap-4 rounded-xl border border-border/60 p-3"
                key={cat}
              >
                <div>
                  <p className="text-sm font-medium">{meta.label}</p>
                  <p className="text-xs text-muted-foreground">
                    {meta.description}
                  </p>
                </div>
                <Checkbox
                  checked={enabled}
                  className="mt-1 shrink-0"
                  onCheckedChange={(checked) =>
                    patchSettings({
                      writeCategories: {
                        ...settings.writeCategories,
                        [cat]: Boolean(checked),
                      },
                    })
                  }
                />
              </label>
            );
          })}
        </div>

        <div className="surface-muted flex items-start gap-2 p-3 text-xs text-muted-foreground">
          <ShieldAlert className="mt-0.5 size-4 shrink-0 text-warning" />
          <span>
            Jamais automatiques : suppression, paiement, envoi externe,
            changement de permissions ou changement de sécurité.
          </span>
        </div>

        <div className="border-t border-border/60 pt-4 space-y-3">
          <div>
            <h4 className="text-sm font-semibold">
              Écritures via vos connecteurs (opt-in)
            </h4>
            <p className="text-xs text-muted-foreground">
              Toutes désactivées par défaut : tant qu&apos;une case n&apos;est
              pas cochée, {assistantName} demandera systématiquement votre
              approbation explicite avant chaque action d&apos;écriture.
            </p>
          </div>
          <div className="space-y-2">
            {MAY_CONNECTOR_WRITE_CATEGORIES.map((cat) => {
              const meta = MAY_CONNECTOR_WRITE_CATEGORY_LABELS[cat];
              const currentMap =
                settings.connectorWriteCategories ??
                DEFAULT_MAY_CONNECTOR_WRITE_CATEGORIES;
              const isEnabled = Boolean(currentMap[cat]);
              return (
                <label
                  className="flex cursor-pointer items-start justify-between gap-4 rounded-xl border border-border/60 p-3"
                  key={cat}
                >
                  <div>
                    <p className="text-sm font-medium">{meta.label}</p>
                    <p className="text-xs text-muted-foreground">
                      {meta.description}
                    </p>
                  </div>
                  <Checkbox
                    checked={isEnabled}
                    className="mt-1 shrink-0"
                    onCheckedChange={(checked) =>
                      patchSettings({
                        connectorWriteCategories: {
                          ...currentMap,
                          [cat]: Boolean(checked),
                        },
                      })
                    }
                  />
                </label>
              );
            })}
          </div>
        </div>

        <div className="border-t border-border/60 pt-4 space-y-3">
          <div>
            <h4 className="text-sm font-semibold">
              Alertes proactives des connecteurs
            </h4>
            <p className="text-xs text-muted-foreground">
              Dédupliquées automatiquement et désactivables par type pour éviter
              tout bruit inutile.
            </p>
          </div>
          <div className="space-y-2">
            {MAY_CONNECTOR_ALERT_TYPES.map((alertType) => {
              const meta = CONNECTOR_ALERT_LABELS[alertType];
              const currentAlerts =
                settings.connectorAlertPrefs ??
                DEFAULT_MAY_CONNECTOR_ALERT_PREFS;
              const isEnabled =
                currentAlerts[alertType] ??
                DEFAULT_MAY_CONNECTOR_ALERT_PREFS[alertType];
              return (
                <label
                  className="flex cursor-pointer items-start justify-between gap-4 rounded-xl border border-border/60 p-3"
                  key={alertType}
                >
                  <div>
                    <p className="text-sm font-medium">{meta.label}</p>
                    <p className="text-xs text-muted-foreground">
                      {meta.description}
                    </p>
                  </div>
                  <Checkbox
                    checked={isEnabled}
                    className="mt-1 shrink-0"
                    onCheckedChange={(checked) =>
                      patchSettings({
                        connectorAlertPrefs: {
                          ...currentAlerts,
                          [alertType]: Boolean(checked),
                        },
                      })
                    }
                  />
                </label>
              );
            })}
          </div>
        </div>
      </section>

      {/* 5. Historique des approbations */}
      <section
        className="surface-card space-y-3 scroll-mt-6"
        id="may-approvals"
      >
        <h3 className="text-base font-semibold">Historique des approbations</h3>
        {approvals.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            Aucune demande d&apos;approbation enregistrée pour le moment.
          </p>
        ) : (
          <div className="space-y-2">
            {approvals.slice(0, 20).map((item) => (
              <div
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/60 p-3 text-xs"
                key={item.id}
              >
                <div>
                  <p className="font-medium">{item.toolId}</p>
                  <p className="text-muted-foreground">
                    Créée le {new Date(item.createdAt).toLocaleString("fr-FR")}{" "}
                    · Expire le{" "}
                    {new Date(item.expiresAt).toLocaleString("fr-FR")}
                  </p>
                </div>
                <span className="rounded-full border border-border/70 px-2.5 py-0.5 font-medium">
                  {item.status}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 6. Historique des revues de plugins */}
      <section className="surface-card space-y-3 scroll-mt-6" id="may-plugins">
        <h3 className="text-base font-semibold">Revue des plugins</h3>
        {reviews.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            Aucune revue de plugins enregistrée pour le moment.
          </p>
        ) : (
          <div className="space-y-2">
            {reviews.slice(0, 15).map((rev) => (
              <div
                className="space-y-1.5 rounded-xl border border-border/60 p-3 text-xs"
                key={rev.id}
              >
                <div className="flex items-center justify-between">
                  <span className="font-medium">
                    Revue du {new Date(rev.createdAt).toLocaleString("fr-FR")}
                  </span>
                  <span className="text-muted-foreground">{rev.status}</span>
                </div>
                {rev.findings.map((f) => (
                  <p className="text-muted-foreground" key={f.id}>
                    • <strong>{f.pluginName}</strong> ({f.severity}) —{" "}
                    {f.detail}
                  </p>
                ))}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 7. Notifications & appareils */}
      <section
        className="surface-card space-y-3 scroll-mt-6"
        id="may-notifications"
      >
        <div>
          <h3 className="text-base font-semibold">
            Notifications urgentes et appareils
          </h3>
          <p className="text-xs text-muted-foreground">
            Push uniquement pour les approbations urgentes, alertes sécurité
            plugins et rattrapages après absence. Aucun contenu du fil
            n&apos;est transmis dans le push.
          </p>
        </div>

        {devices.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            Aucun appareil mobile enregistré pour les notifications push.
          </p>
        ) : (
          <div className="space-y-2">
            {devices.map((dev) => (
              <div
                className="flex items-center justify-between gap-2 rounded-xl border border-border/60 p-3 text-xs"
                key={dev.id}
              >
                <div className="flex items-center gap-2">
                  <Smartphone className="size-4 text-muted-foreground" />
                  <div>
                    <p className="font-medium">
                      {dev.deviceLabel ||
                        `Appareil ${dev.platform.toUpperCase()}`}
                    </p>
                    <p className="text-muted-foreground">
                      Dernier usage :{" "}
                      {new Date(dev.lastUsedAt).toLocaleDateString("fr-FR")}
                    </p>
                  </div>
                </div>
                <Button
                  onClick={() => revokeDevice(dev.id)}
                  size="sm"
                  type="button"
                  variant="ghost"
                >
                  Révoquer
                </Button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 8. Anciennes versions */}
      <section className="surface-card space-y-3 scroll-mt-6" id="may-versions">
        <div className="flex items-center gap-2">
          <History className="size-4 text-muted-foreground" />
          <h3 className="text-base font-semibold">
            Anciennes versions de messages
          </h3>
        </div>
        <p className="text-xs text-muted-foreground">
          Conservées 90 jours (jusqu&apos;à 20 versions par message). Une
          ancienne réponse de {assistantName} peut être restaurée si elle ne
          contredit pas une action déjà effectuée.
        </p>
        {versions.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            Aucune ancienne version archivée.
          </p>
        ) : (
          <div className="space-y-2">
            {versions.slice(0, 15).map((v) => (
              <div
                className="flex items-start justify-between gap-3 rounded-xl border border-border/60 p-3 text-xs"
                key={v.id}
              >
                <div className="space-y-1">
                  <p className="font-medium">
                    {v.author === "may"
                      ? `Réponse de ${assistantName}`
                      : "Votre message"}{" "}
                    ({v.reason === "regenerate" ? "régénéré" : "édité"}) —{" "}
                    {new Date(v.createdAt).toLocaleString("fr-FR")}
                  </p>
                  <p className="text-muted-foreground">{v.excerpt}</p>
                </div>
                {v.author === "may" && (
                  <Button
                    onClick={() => restoreVersion(v.id)}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    <RotateCcw className="mr-1 size-3" />
                    Restaurer
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 9b. Redirection vers la section unifiée Machine virtuelle */}
      <section
        className="surface-card flex flex-wrap items-center justify-between gap-3 scroll-mt-6"
        id="may-computer"
      >
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-xl bg-muted text-foreground">
            <MonitorIcon className="size-4" />
          </span>
          <div>
            <h3 className="text-sm font-semibold">
              Machine virtuelle partagée
            </h3>
            <p className="text-xs text-muted-foreground">
              L&apos;état, les fichiers temporaires (1 Go / 7 j), le journal et
              l&apos;effacement sont désormais regroupés pour {assistantName},
              Agent et Plan.
            </p>
          </div>
        </div>
        <Button asChild size="sm" variant="outline">
          <Link href="/settings?tab=computer">Ouvrir Machine virtuelle</Link>
        </Button>
      </section>

      {/* 10. Données May : Export & Réinitialisation */}
      <section className="surface-card space-y-4 scroll-mt-6" id="may-data">
        <div>
          <h3 className="text-base font-semibold">
            Données {assistantName}, export et réinitialisation
          </h3>
          <p className="text-xs text-muted-foreground">
            État actuel : <strong>{settings.lifecycleState}</strong>
            {settings.graceEndsAt
              ? ` · fin du délai de grâce le ${new Date(settings.graceEndsAt).toLocaleDateString("fr-FR")}`
              : ""}
            .
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            onClick={handleExport}
            size="sm"
            type="button"
            variant="outline"
          >
            <Download className="mr-1.5 size-4" />
            Exporter toutes mes données {assistantName} (JSON)
          </Button>
        </div>

        <div className="surface-muted flex flex-wrap items-center justify-between gap-3 p-3">
          <p className="text-xs text-muted-foreground">
            La réinitialisation complète de {assistantName} est désormais
            centralisée dans l&apos;onglet <strong>Gestion des données</strong>.
          </p>
          <Button asChild size="sm" variant="outline">
            <Link href="/settings?tab=data#data-may">
              Ouvrir Gestion des données
            </Link>
          </Button>
        </div>
      </section>
    </div>
  );
}
