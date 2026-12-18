"use client";

import {
  Download,
  ExternalLink,
  HistoryIcon as History,
  Plus,
  RotateCcwIcon as RotateCcw,
  ShieldAlert,
  Smartphone,
  Trash2,
} from "@mdevs/icons";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { MayAvatar } from "@/components/may/may-avatar";
import { Button } from "@/components/ui/button";
import {
  MAY_COMPUTER_ERASE_CONFIRMATION,
  type MayComputerPublicFileDTO,
  type MayComputerPublicJournalEntryDTO,
  type MayComputerPublicStatusDTO,
} from "@/lib/may/computer/constants";
import {
  MAY_WRITE_CATEGORIES,
  MAY_WRITE_CATEGORY_LABELS,
  type MayEmojiLevel,
  type MayProactivityLevel,
  type MayReactionsMode,
  type MayResponseLength,
  type MaySettingsDTO,
  type MayTone,
} from "@/lib/may/contracts";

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

type QuotaData = {
  alertPercent: number;
  exhausted: boolean;
  limitTokens: number;
  mayUsedTokens: number;
  percentUsed: number;
  resetAt: string;
  usedTokens: number;
};

const RESET_CONFIRMATION_PHRASE = "RÉINITIALISER MAY";

export function MayTab() {
  const [loading, setLoading] = useState(true);
  const [unavailableReason, setUnavailableReason] = useState<string | null>(
    null
  );
  const [settings, setSettings] = useState<MaySettingsDTO | null>(null);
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
  const [quota, setQuota] = useState<QuotaData | null>(null);
  const [computerStatus, setComputerStatus] =
    useState<MayComputerPublicStatusDTO | null>(null);
  const [computerFiles, setComputerFiles] = useState<
    MayComputerPublicFileDTO[]
  >([]);
  const [computerJournal, setComputerJournal] = useState<
    MayComputerPublicJournalEntryDTO[]
  >([]);
  const [computerErasePhrase, setComputerErasePhrase] = useState("");
  const [erasingComputer, setErasingComputer] = useState(false);
  const [resetPhrase, setResetPhrase] = useState("");
  const [resetting, setResetting] = useState(false);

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

      const [
        intRes,
        memRes,
        appRes,
        revRes,
        devRes,
        verRes,
        quoRes,
        compRes,
        compFilesRes,
        compJournalRes,
      ] = await Promise.all([
        fetch("/api/may/interests", { cache: "no-store" }).catch(() => null),
        fetch("/api/may/memory", { cache: "no-store" }).catch(() => null),
        fetch("/api/may/approvals", { cache: "no-store" }).catch(() => null),
        fetch("/api/may/plugin-reviews", { cache: "no-store" }).catch(
          () => null
        ),
        fetch("/api/may/devices", { cache: "no-store" }).catch(() => null),
        fetch("/api/may/versions", { cache: "no-store" }).catch(() => null),
        fetch("/api/may/quota", { cache: "no-store" }).catch(() => null),
        fetch("/api/may/computer", { cache: "no-store" }).catch(() => null),
        fetch("/api/may/computer/files", { cache: "no-store" }).catch(
          () => null
        ),
        fetch("/api/may/computer/journal", { cache: "no-store" }).catch(
          () => null
        ),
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
      if (quoRes?.ok) {
        const d = (await quoRes.json()) as { quota: QuotaData };
        setQuota(d.quota ?? null);
      }
      if (compRes?.ok) {
        const d = (await compRes.json()) as MayComputerPublicStatusDTO;
        setComputerStatus(d);
      }
      if (compFilesRes?.ok) {
        const d = (await compFilesRes.json()) as {
          files: MayComputerPublicFileDTO[];
        };
        setComputerFiles(d.files ?? []);
      }
      if (compJournalRes?.ok) {
        const d = (await compJournalRes.json()) as {
          entries: MayComputerPublicJournalEntryDTO[];
        };
        setComputerJournal(d.entries ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const patchSettings = async (patch: Record<string, unknown>) => {
    const res = await fetch("/api/may/settings", {
      body: JSON.stringify(patch),
      headers: { "Content-Type": "application/json" },
      method: "PUT",
    });
    if (!res.ok) {
      toast.error("Impossible de mettre à jour ce réglage May.");
      return;
    }
    const data = (await res.json()) as { settings: MaySettingsDTO };
    setSettings(data.settings);
    toast.success("Réglages May enregistrés.");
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
    toast.success("Ancienne réponse restaurée dans le fil May.");
    await loadAll();
  };

  const handleExport = async () => {
    const res = await fetch("/api/may/export", { method: "POST" });
    if (!res.ok) {
      toast.error("Impossible d'exporter vos données May.");
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `mai-may-export-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Export May téléchargé.");
  };

  const handleEraseComputer = async () => {
    if (computerErasePhrase.trim() !== MAY_COMPUTER_ERASE_CONFIRMATION) {
      toast.error(
        `Saisissez exactement « ${MAY_COMPUTER_ERASE_CONFIRMATION} ».`
      );
      return;
    }
    setErasingComputer(true);
    try {
      const res = await fetch("/api/may/computer/erase", {
        body: JSON.stringify({ confirmation: computerErasePhrase.trim() }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      if (!res.ok) {
        toast.error("Impossible d'effacer l'espace de l'ordinateur.");
        return;
      }
      setComputerErasePhrase("");
      toast.success("L'espace ordinateur de May a été effacé.");
      await loadAll();
    } finally {
      setErasingComputer(false);
    }
  };

  const handleReset = async () => {
    if (resetPhrase.trim() !== RESET_CONFIRMATION_PHRASE) {
      toast.error(`Saisissez exactement « ${RESET_CONFIRMATION_PHRASE} ».`);
      return;
    }
    setResetting(true);
    try {
      const res = await fetch("/api/may/reset", {
        body: JSON.stringify({ confirmation: resetPhrase.trim() }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      if (!res.ok) {
        toast.error("La réinitialisation de May a échoué.");
        return;
      }
      setResetPhrase("");
      toast.success("Toutes les données May ont été réinitialisées.");
      await loadAll();
    } finally {
      setResetting(false);
    }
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
              <h2 className="text-base font-semibold">Profil de May</h2>
              <p className="text-xs text-muted-foreground">
                Le nom « May » et son avatar étoile arc-en-ciel sont fixes.
              </p>
            </div>
          </div>
          <Button asChild size="sm" variant="outline">
            <Link href="/may">Ouvrir le fil May</Link>
          </Button>
        </div>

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
              <option value="warm_natural">Chaleureux et naturel</option>
              <option value="direct">Direct</option>
              <option value="calm">Calme et posé</option>
              <option value="playful">Enjoué et complice</option>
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
              <option value="none">Aucun</option>
              <option value="subtle">Discrets</option>
              <option value="balanced">Équilibrés</option>
              <option value="expressive">Expressifs</option>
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
              <option value="concise">Courtes</option>
              <option value="balanced">Équilibrées</option>
              <option value="detailed">Détaillées</option>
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
              <option value="low">Sobre</option>
              <option value="balanced">Équilibrée</option>
              <option value="high">Initiative</option>
            </select>
          </label>

          <label className="space-y-1 text-xs">
            <span className="font-medium text-muted-foreground">
              Réactions emoji de May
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
              <option value="off">Désactivées</option>
              <option value="discreet">Discrètes (par défaut)</option>
              <option value="expressive">Expressives</option>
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
            empêche May de le redéduire depuis cette même source. Les catégories
            sensibles (santé, politique, religion, orientation, finances
            personnelles, adresse précise) ne sont jamais déduites.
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
              Déduits silencieusement par May ({inferredInterests.length})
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
                <input
                  checked={enabled}
                  className="mt-1 size-4 accent-foreground"
                  onChange={(e) =>
                    patchSettings({
                      writeCategories: {
                        ...settings.writeCategories,
                        [cat]: e.target.checked,
                      },
                    })
                  }
                  type="checkbox"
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
            Aucun appareil mobile enregistré pour le push natif (repli Web Push
            actif si autorisé).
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

      {/* 8. Quota global */}
      <section className="surface-card space-y-4 scroll-mt-6" id="quota">
        <div>
          <h3 className="text-base font-semibold">Quota global mAI</h3>
          <p className="text-xs text-muted-foreground">
            Toute activité de May (conversation, briefing, revue plugins,
            tâches, veilles) consomme votre quota hebdomadaire global mAI.
          </p>
        </div>

        {quota && (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span>
                Utilisé : {quota.percentUsed} % (
                {quota.usedTokens.toLocaleString("fr-FR")} /{" "}
                {quota.limitTokens.toLocaleString("fr-FR")} jetons)
              </span>
              <span className="text-muted-foreground">
                Dont May : {quota.mayUsedTokens.toLocaleString("fr-FR")} jetons
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
              <div
                className={`h-full rounded-full ${
                  quota.exhausted
                    ? "bg-destructive"
                    : quota.percentUsed >= quota.alertPercent
                      ? "bg-warning"
                      : "bg-foreground"
                }`}
                style={{ width: `${Math.min(100, quota.percentUsed)}%` }}
              />
            </div>
            <p className="text-xs text-muted-foreground">
              Renouvellement prévu le{" "}
              {new Date(quota.resetAt).toLocaleString("fr-FR")}.
            </p>
          </div>
        )}

        <label className="flex items-center justify-between gap-4 text-xs">
          <span className="text-muted-foreground">
            Seuil d&apos;alerte in-app (%)
          </span>
          <input
            className="field-input w-24 text-right"
            defaultValue={settings.quotaAlertPercent}
            max={99}
            min={50}
            onBlur={(e) => {
              const val = Number(e.target.value);
              if (Number.isFinite(val) && val >= 50 && val <= 99) {
                void patchSettings({ quotaAlertPercent: val });
              }
            }}
            type="number"
          />
        </label>
      </section>

      {/* 9. Anciennes versions */}
      <section className="surface-card space-y-3 scroll-mt-6" id="may-versions">
        <div className="flex items-center gap-2">
          <History className="size-4 text-muted-foreground" />
          <h3 className="text-base font-semibold">
            Anciennes versions de messages
          </h3>
        </div>
        <p className="text-xs text-muted-foreground">
          Conservées 90 jours (jusqu&apos;à 20 versions par message). Une
          ancienne réponse de May peut être restaurée si elle ne contredit pas
          une action déjà effectuée.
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
                    {v.author === "may" ? "Réponse de May" : "Votre message"} (
                    {v.reason === "regenerate" ? "régénéré" : "édité"}) —{" "}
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

      {/* 9b. Ordinateur de May (lecture seule + effacement avec confirmation) */}
      <section className="surface-card space-y-4 scroll-mt-6" id="may-computer">
        <div>
          <h3 className="text-base font-semibold">Ordinateur de May</h3>
          <p className="text-xs text-muted-foreground">
            May a son propre ordinateur pour consulter des sites publics,
            exécuter du code et préparer des documents. Limites : espace de 1 Go
            par compte, fichiers conservés 7 jours, navigation publique
            uniquement (aucun compte web connecté).
          </p>
        </div>

        {computerStatus?.incidentMessage ? (
          <div className="surface-muted border-warning/40 bg-warning/10 p-3 text-xs text-warning">
            {computerStatus.incidentMessage}
          </div>
        ) : null}

        {computerStatus ? (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span>
                Espace utilisé :{" "}
                {(computerStatus.workspace.usedBytes / (1024 * 1024)).toFixed(
                  1
                )}{" "}
                Mo / 1 Go
              </span>
              <span className="text-muted-foreground">
                {computerStatus.workspace.fileCount} fichier(s)
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-foreground"
                style={{
                  width: `${Math.min(
                    100,
                    Math.round(
                      (computerStatus.workspace.usedBytes /
                        Math.max(1, computerStatus.workspace.quotaBytes)) *
                        100
                    )
                  )}%`,
                }}
              />
            </div>
          </div>
        ) : null}

        <div className="space-y-2">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Fichiers temporaires (lecture seule · conservation 7 jours)
          </h4>
          {computerFiles.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              Aucun fichier présent dans l&apos;espace de l&apos;ordinateur.
            </p>
          ) : (
            <div className="max-h-56 space-y-2 overflow-y-auto">
              {computerFiles.map((file) => (
                <div
                  className="flex items-center justify-between gap-3 rounded-xl border border-border/60 p-2.5 text-xs"
                  key={file.id}
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="truncate font-medium text-foreground">
                      {file.path}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {(file.sizeBytes / 1024).toFixed(1)} Ko · expire le{" "}
                      {new Date(file.expiresAt).toLocaleDateString("fr-FR")}
                    </p>
                  </div>
                  <Button asChild size="sm" variant="outline">
                    <a
                      download
                      href={`/api/may/computer/files/${encodeURIComponent(file.id)}/download`}
                    >
                      <Download className="mr-1 size-3.5" />
                      Télécharger
                    </a>
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-2">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Journal des 7 derniers jours (lecture seule)
          </h4>
          {computerJournal.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              Aucune activité récente enregistrée sur les 7 derniers jours.
            </p>
          ) : (
            <div className="max-h-56 space-y-1.5 overflow-y-auto">
              {computerJournal.slice(0, 40).map((entry) => (
                <div
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/50 px-3 py-2 text-xs"
                  key={entry.id}
                >
                  <div className="min-w-0">
                    <p className="text-foreground">{entry.summaryFr}</p>
                    {entry.visitedSite ? (
                      <p className="text-[11px] text-info">
                        Site consulté : {entry.visitedSite}
                      </p>
                    ) : null}
                  </div>
                  <span className="shrink-0 text-[11px] text-muted-foreground">
                    {new Date(entry.createdAt).toLocaleString("fr-FR", {
                      dateStyle: "short",
                      timeStyle: "short",
                    })}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-2 rounded-xl border border-destructive/30 bg-destructive/5 p-3">
          <p className="text-xs font-semibold text-destructive">
            Effacer l&apos;espace de l&apos;ordinateur
          </p>
          <p className="text-xs text-muted-foreground">
            Supprime immédiatement tous les fichiers temporaires présents dans
            l&apos;ordinateur et arrête toute session en cours. Votre fil May et
            vos fichiers déjà enregistrés dans votre Bibliothèque mAI ne sont
            pas supprimés.
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              className="field-input flex-1"
              onChange={(e) => setComputerErasePhrase(e.target.value)}
              placeholder={`Saisissez « ${MAY_COMPUTER_ERASE_CONFIRMATION} » pour confirmer`}
              value={computerErasePhrase}
            />
            <Button
              disabled={
                erasingComputer ||
                computerErasePhrase.trim() !== MAY_COMPUTER_ERASE_CONFIRMATION
              }
              onClick={handleEraseComputer}
              size="sm"
              type="button"
              variant="destructive"
            >
              {erasingComputer ? "Effacement…" : "Effacer l'espace"}
            </Button>
          </div>
        </div>
      </section>

      {/* 10. Données May : Export & Réinitialisation */}
      <section className="surface-card space-y-4 scroll-mt-6" id="may-data">
        <div>
          <h3 className="text-base font-semibold">
            Données May, export et réinitialisation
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
            Exporter toutes mes données May (JSON)
          </Button>
        </div>

        <div className="space-y-3 rounded-xl border border-destructive/40 bg-destructive/5 p-4">
          <p className="text-sm font-medium text-destructive">
            Réinitialiser complètement May
          </p>
          <p className="text-xs text-muted-foreground">
            Supprime définitivement votre fil May, vos réglages, vos centres
            d&apos;intérêt, vos briefings, vos revues plugins, vos réactions,
            vos épingles, vos anciennes versions, vos jetons push May et les
            souvenirs créés par May. Vos autres conversations (Chat, Agent,
            Plan) et votre compte mAI ne sont pas supprimés.
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              className="field-input flex-1"
              onChange={(e) => setResetPhrase(e.target.value)}
              placeholder={`Saisissez « ${RESET_CONFIRMATION_PHRASE} » pour confirmer`}
              value={resetPhrase}
            />
            <Button
              disabled={
                resetting || resetPhrase.trim() !== RESET_CONFIRMATION_PHRASE
              }
              onClick={handleReset}
              size="sm"
              type="button"
              variant="destructive"
            >
              {resetting ? "Réinitialisation…" : "Réinitialiser May"}
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}
