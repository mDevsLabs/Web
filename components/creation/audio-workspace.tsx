"use client";

import {
  AlertCircleIcon,
  CheckIcon,
  CopyIcon,
  DownloadIcon,
  HeadphonesIcon,
  LayersIcon,
  Loader2Icon,
  MusicIcon,
  PencilIcon,
  PinIcon,
  PinOffIcon,
  RefreshCwIcon,
  SlidersHorizontalIcon,
  SparklesIcon,
  Trash2Icon,
  Volume2Icon,
  Wand2Icon,
  XIcon,
} from "@mdevs/icons";
import Link from "next/link";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import useSWR from "swr";
import { ModelSelectorCompact } from "@/components/chat/model-selector-compact";
import { PageBackButton } from "@/components/chat/page-back-button";
import { AsyncErrorBanner, AsyncState } from "@/components/common/async-state";
import { VoiceOptionSelector } from "@/components/settings/option-selectors";
import { useAudioUsage } from "@/hooks/use-settings";
import { DEFAULT_AUDIO_MODEL } from "@/lib/ai/catalog/media-defaults";
import { MODEL_CATALOG_REFRESH_INTERVAL } from "@/lib/ai/model-catalog";
import { extractApiErrorMessage } from "@/lib/api/client-error";
import { APP_PRICING_URL } from "@/lib/constants";
import { cn, formatAudioModelName } from "@/lib/utils";

interface SpeechModel {
  created?: number;
  description: string;
  id: string;
  name: string;
  provider?: string;
  supportedFormats?: string[];
  supportsSpeed?: boolean;
  voices?: string[];
}

interface SpeechVoice {
  category?: string;
  description?: string;
  gender?: string;
  id: string;
  name: string;
}

interface GeneratedAudio {
  audio_url: string;
  character_count?: number;
  created_at: string;
  id: string | number;
  input_text: string;
  model: string;
  pinned?: boolean;
  status?: string;
  title?: string | null;
  tokens_count?: number;
  user_id?: string;
  voice?: string;
}

const TEXT_SUGGESTIONS = [
  "Bienvenue sur mAI Web ! Votre assistant d'intelligence artificielle nouvelle génération pour transformer vos idées en réalité.",
  "La créativité n'a pas de limites lorsque la technologie s'associe à l'imagination humaine pour repousser les frontières du possible.",
  "Voici le flash d'information du jour : les modèles d'intelligence artificielle connaissent une accélération majeure dans le domaine de la synthèse vocale.",
  "Prenez une profonde inspiration, détendez vos épaules et appréciez ce moment de calme avant de reprendre votre journée.",
  "Alerte système : toutes les fonctionnalités audio et visuelles sont maintenant opérationnelles avec une fidélité maximale.",
];

const fetcher = (url: string) =>
  fetch(url).then((res) => {
    if (!res.ok) {
      throw new Error("Erreur de chargement");
    }
    return res.json();
  });

function formatDate(dateStr?: string) {
  if (!dateStr) {
    return "Récemment";
  }
  try {
    const d = new Date(dateStr);
    return new Intl.DateTimeFormat("fr-FR", {
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      month: "short",
      year: "numeric",
    }).format(d);
  } catch {
    return dateStr;
  }
}

export interface AudioWorkspaceProps {
  modeSwitcher?: React.ReactNode;
}

// Le panneau reste monté lors de la bascule.
export function AudioWorkspace({ modeSwitcher }: AudioWorkspaceProps = {}) {
  // 1. Modèles Speech / Audio via /api/models/speech
  const {
    data: modelsData,
    error: modelsError,
    isLoading: isLoadingModels,
    mutate: mutateModels,
  } = useSWR<{
    data: SpeechModel[];
  }>("/api/models/speech", fetcher, {
    dedupingInterval: 60_000,
    // Le catalogue des modèles audio bouge : on le relit périodiquement
    // (toutes les 10 minutes) pour ne pas proposer un modèle retiré.
    refreshInterval: MODEL_CATALOG_REFRESH_INTERVAL,
    revalidateOnFocus: false,
  });
  const models = useMemo(() => modelsData?.data || [], [modelsData]);

  // 2. Voix disponibles via /api/audio/voices — source unique (l'API
  // renvoie toujours des données : catalogue upstream ou repli serveur)
  const {
    data: voicesData,
    error: voicesError,
    mutate: mutateVoices,
  } = useSWR<{
    data: SpeechVoice[];
  }>("/api/audio/voices", fetcher, {
    dedupingInterval: 60_000,
    revalidateOnFocus: false,
  });
  const voices = useMemo(() => voicesData?.data || [], [voicesData]);

  // 3. Quota Speech hebdomadaire via hook useAudioUsage
  const {
    mutate: mutateUsage,
    usage: { limit, plan, tokensUsed },
  } = useAudioUsage();

  // 4. Historique des générations audio via /api/audio/history
  const {
    data: historyData,
    error: historyError,
    mutate: mutateHistory,
    isLoading: isLoadingHistory,
  } = useSWR<{
    audios?: GeneratedAudio[];
    data?: GeneratedAudio[];
    success: boolean;
    total: number;
  }>("/api/audio/history", fetcher, { revalidateOnFocus: false });
  const history = useMemo(
    () => historyData?.data || historyData?.audios || [],
    [historyData]
  );

  // Formulaire & Options
  const [selectedModelId, setSelectedModelId] = useState<string>("");
  const [selectedVoice, setSelectedVoice] = useState<string>("");
  const [inputText, setInputText] = useState<string>("");
  const [speed, setSpeed] = useState<number>(1.0);
  const [showAdvanced, setShowAdvanced] = useState<boolean>(false);

  // États de génération & lecture
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [currentResult, setCurrentResult] = useState<GeneratedAudio | null>(
    null
  );
  const [activeTab, setActiveTab] = useState<"create" | "history">("create");
  const baseId = useId();
  const createTabRef = useRef<HTMLButtonElement>(null);
  const historyTabRef = useRef<HTMLButtonElement>(null);

  // Lecteur audio local
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);

  // Préférences utilisateur pour initialiser le modèle, voix et vitesse par défaut
  const { data: userPrefData } = useSWR<{
    defaultAudioModel?: string;
    defaultAudioVoice?: string;
    defaultAudioSpeed?: number;
  }>("/api/user/preferences", fetcher, { revalidateOnFocus: false });

  // Renommage audio
  const [editingAudio, setEditingAudio] = useState<{
    id: string | number;
    title: string;
  } | null>(null);
  const [editTitleInput, setEditTitleInput] = useState("");
  const [isSavingRename, setIsSavingRename] = useState(false);

  // Modèle et voix par défaut au chargement
  useEffect(() => {
    const preferred = userPrefData?.defaultAudioModel;
    if (models.length > 0) {
      setSelectedModelId((current) => {
        // Une préférence pointant vers un modèle retiré du catalogue ne doit
        // pas laisser le sélecteur sur « Modèle indisponible » : la base est
        // l'autorité, on retombe sur le premier modèle accessible.
        if (current && models.some((m) => m.id === current)) {
          return current;
        }
        if (preferred && models.some((m) => m.id === preferred)) {
          return preferred;
        }
        return models[0].id;
      });
    }

    // La sélection de voix est gérée par l'effet dédié (après modelVoices)

    if (userPrefData?.defaultAudioSpeed) {
      setSpeed(userPrefData.defaultAudioSpeed);
    }
  }, [models, userPrefData]);

  // Basculer l'état épinglé
  const handleTogglePin = async (
    id: string | number,
    currentPinned: boolean
  ) => {
    try {
      const res = await fetch(`/api/audio/history?id=${id}`, {
        body: JSON.stringify({ pinned: !currentPinned }),
        headers: { "Content-Type": "application/json" },
        method: "PATCH",
      });
      if (!res.ok) {
        throw new Error("Erreur de modification");
      }
      toast.success(
        currentPinned ? "Audio désépinglé" : "Audio épinglé en haut"
      );
      mutateHistory();
    } catch {
      toast.error("Impossible de modifier l'épinglage");
    }
  };

  // Enregistrer le renommage
  const handleSaveRename = async () => {
    if (!editingAudio) {
      return;
    }
    setIsSavingRename(true);
    try {
      const res = await fetch(`/api/audio/history?id=${editingAudio.id}`, {
        body: JSON.stringify({ title: editTitleInput.trim() }),
        headers: { "Content-Type": "application/json" },
        method: "PATCH",
      });
      if (!res.ok) {
        throw new Error("Erreur de renommage");
      }
      toast.success("Audio renommé avec succès !");
      setEditingAudio(null);
      mutateHistory();
    } catch {
      toast.error("Impossible de renommer l'enregistrement");
    } finally {
      setIsSavingRename(false);
    }
  };

  const selectedModel = useMemo(
    () => models.find((m) => m.id === selectedModelId),
    [models, selectedModelId]
  );

  // Voix proposées par le modèle sélectionné — aucune voix étrangère n'est
  // affichée : si le modèle ne déclare pas de voix, la liste reste vide.
  const modelVoices = useMemo<SpeechVoice[]>(() => {
    const raw = selectedModel?.voices;
    if (!raw || raw.length === 0) {
      return [];
    }
    return raw.map((voiceId) => {
      const preset = voices.find((v) => v.id === voiceId);
      return preset ?? { id: voiceId, name: voiceId };
    });
  }, [selectedModel, voices]);

  // Sélection de voix : voix par défaut des préférences si disponible, sinon
  // la première du modèle ; vidée si le modèle n'expose aucune voix. La voix
  // choisie manuellement n'est jamais écrasée tant qu'elle reste valide.
  useEffect(() => {
    if (modelVoices.length === 0) {
      if (selectedVoice) {
        setSelectedVoice("");
      }
      return;
    }
    const preferredDefault = userPrefData?.defaultAudioVoice;
    const preferred =
      preferredDefault && modelVoices.some((v) => v.id === preferredDefault)
        ? preferredDefault
        : modelVoices[0].id;
    if (!selectedVoice || !modelVoices.some((v) => v.id === selectedVoice)) {
      setSelectedVoice(preferred);
    }
  }, [modelVoices, selectedVoice, userPrefData]);

  const speechPercent =
    limit > 0 ? Math.min(100, Math.round((tokensUsed / limit) * 100)) : 0;

  const isQuotaExhausted = limit > 0 && tokensUsed >= limit;

  // Lancement de la synthèse vocale
  const handleGenerate = async () => {
    if (!inputText.trim()) {
      toast.error(
        "Veuillez saisir le texte que vous souhaitez transformer en voix."
      );
      return;
    }

    if (isQuotaExhausted) {
      toast.error(
        `Votre quota hebdomadaire de création d'audio est atteint (${speechPercent}% consommé). Mettez à niveau votre compte pour continuer !`
      );
      return;
    }

    setIsGenerating(true);
    setCurrentResult(null);

    try {
      // 1. Demande et validation du quota préalable
      try {
        const usageCheck = await fetch("/api/audio/usage").then((r) =>
          r.json()
        );
        const checkLimit = Number(usageCheck.weeklyLimit ?? 0);
        const checkUsed = Number(usageCheck.tokensUsed ?? 0);
        if (checkLimit > 0 && checkUsed >= checkLimit) {
          const checkPercent = Math.min(
            100,
            Math.round((checkUsed / checkLimit) * 100)
          );
          toast.error(
            `Quota hebdomadaire de création d'audio épuisé (${checkPercent}% consommé).`
          );
          setIsGenerating(false);
          return;
        }
      } catch {}

      const supportsSpeed = selectedModel?.supportsSpeed !== false;
      const payload: Record<string, unknown> = {
        input: inputText.trim(),
        model: selectedModelId || models[0]?.id || DEFAULT_AUDIO_MODEL,
      };
      if (selectedVoice) {
        payload.voice = selectedVoice;
      }
      if (supportsSpeed) {
        payload.speed = speed;
      }

      const res = await fetch("/api/audio/generations", {
        body: JSON.stringify(payload),
        headers: {
          "Content-Type": "application/json",
        },
        method: "POST",
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        if (res.status === 429) {
          mutateUsage();
        }
        const errMsg =
          extractApiErrorMessage(data) || "Erreur lors de la synthèse vocale";
        throw new Error(errMsg);
      }

      const audioUrl = data.audio_url || data.url;
      if (!audioUrl) {
        throw new Error("Aucun flux audio retourné par le serveur.");
      }

      const generated: GeneratedAudio = {
        audio_url: audioUrl,
        character_count: inputText.trim().length,
        created_at: new Date().toISOString(),
        id: data.id || `audio_${Date.now()}`,
        input_text: inputText.trim(),
        model: selectedModel?.name || selectedModelId,
        tokens_count:
          data.tokens_count || Math.ceil(inputText.trim().length * 1.3),
        voice: selectedVoice,
      };

      setCurrentResult(generated);
      toast.success("Synthèse vocale générée avec succès !");

      // Actualiser les quotas et l'historique
      mutateUsage();
      mutateHistory();
    } catch (err: any) {
      console.error("Audio generation error:", err);
      toast.error(err.message || "Impossible de générer l'audio.");
    } finally {
      setIsGenerating(false);
    }
  };

  // Suppression d'un audio de l'historique
  const handleDeleteFromHistory = async (id: string | number) => {
    try {
      const res = await fetch(`/api/audio/history?id=${id}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        throw new Error("Erreur de suppression");
      }
      toast.success("Audio supprimé de l'historique");
      mutateHistory();
      if (currentResult?.id === id) {
        setCurrentResult(null);
      }
    } catch (err: any) {
      toast.error(err.message || "Erreur lors de la suppression");
    }
  };

  return (
    <div
      className="flex flex-1 flex-col h-full overflow-y-auto bg-background p-4 sm:p-6 md:p-10 max-w-7xl mx-auto w-full gap-6"
      data-app-update-blocked={isGenerating}
    >
      {/* En-tête de la page */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-6 border-b border-border/50">
        <div className="flex items-start gap-3 min-w-0">
          <PageBackButton />
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-info font-semibold text-xs tracking-wider uppercase mb-1">
              <span className="flex size-2 rounded-full bg-info animate-pulse" />
              <Volume2Icon className="size-4" />
              Synthèse Vocale & Sons
            </div>
            <h1 className="text-2xl truncate md:text-3xl font-bold tracking-tight text-foreground">
              Audio & Voix mAI
            </h1>
            <p className="text-xs sm:text-sm text-muted-foreground mt-1">
              Transformez vos textes en voix naturelles et expressives avec l'IA
              haute fidélité
            </p>
          </div>
        </div>

        {/* Curseur de choix central (Image / Audio) */}
        {modeSwitcher && (
          <div className="flex justify-center shrink-0 my-1 md:my-0">
            {modeSwitcher}
          </div>
        )}

        {/* Badge Quota & Liens */}
        <div className="flex items-center gap-3 shrink-0 flex-wrap">
          <div className="flex items-center gap-2 rounded-xl border border-border/60 bg-card/60 px-3 py-1.5 backdrop-blur-sm">
            <SparklesIcon className="size-4 text-info" />
            <div className="text-xs">
              <span className="font-semibold text-foreground">
                {speechPercent}% consommé
              </span>{" "}
              <span className="text-muted-foreground">
                · Création d&apos;audio (Forfait {plan})
              </span>
            </div>
          </div>

          {isQuotaExhausted && (
            <Link
              className="inline-flex items-center gap-1.5 rounded-xl bg-info px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:opacity-90 active:scale-95"
              href={APP_PRICING_URL}
            >
              <SparklesIcon className="size-3.5" />
              <span>Débloquer plus</span>
            </Link>
          )}
        </div>
      </div>

      {/* Onglets Navigation (Créer / Galerie) */}
      <div className="border-b border-border/40 bg-muted/20 px-4 py-2 sm:px-6">
        <div
          aria-label="Vues du studio audio"
          className="flex items-center gap-2 overflow-x-auto"
          role="tablist"
        >
          <button
            aria-controls={`${baseId}-panel-create`}
            aria-selected={activeTab === "create"}
            className={cn(
              "flex min-h-11 shrink-0 items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-all cursor-pointer",
              activeTab === "create"
                ? "bg-primary text-primary-foreground shadow-sm"
                : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
            )}
            id={`${baseId}-tab-create`}
            onClick={() => setActiveTab("create")}
            onKeyDown={(e) => {
              if (
                e.key === "ArrowRight" ||
                e.key === "ArrowLeft" ||
                e.key === "End"
              ) {
                e.preventDefault();
                setActiveTab("history");
                historyTabRef.current?.focus();
              }
            }}
            ref={createTabRef}
            role="tab"
            tabIndex={activeTab === "create" ? 0 : -1}
            type="button"
          >
            <Wand2Icon className="size-3.5" />
            <span>Studio de Synthèse Vocale</span>
          </button>

          <button
            aria-controls={`${baseId}-panel-history`}
            aria-selected={activeTab === "history"}
            className={cn(
              "flex min-h-11 shrink-0 items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-all cursor-pointer",
              activeTab === "history"
                ? "bg-primary text-primary-foreground shadow-sm"
                : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
            )}
            id={`${baseId}-tab-history`}
            onClick={() => setActiveTab("history")}
            onKeyDown={(e) => {
              if (
                e.key === "ArrowRight" ||
                e.key === "ArrowLeft" ||
                e.key === "Home"
              ) {
                e.preventDefault();
                setActiveTab("create");
                createTabRef.current?.focus();
              }
            }}
            ref={historyTabRef}
            role="tab"
            tabIndex={activeTab === "history" ? 0 : -1}
            type="button"
          >
            <LayersIcon className="size-3.5" />
            <span>Galerie & Audios récents ({history.length})</span>
          </button>
        </div>
      </div>

      {/* Contenu Principal */}
      <main
        aria-labelledby={`${baseId}-tab-${activeTab}`}
        className="flex-1 p-4 sm:p-6"
        id={`${baseId}-panel-${activeTab}`}
        role="tabpanel"
      >
        {activeTab === "create" ? (
          <div className="mx-auto grid max-w-7xl grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Colonne gauche : Panneau de contrôle */}
            <div className="flex flex-col gap-5 lg:col-span-5">
              {/* Carte Sélection du Modèle */}
              <div className="surface-card p-5 shadow-sm">
                <div className="flex items-center justify-between mb-3">
                  <label
                    className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5"
                    htmlFor={`${baseId}-speech-model`}
                  >
                    <HeadphonesIcon className="size-3.5 text-info" />
                    <span>Modèle audio et de synthèse vocale</span>
                  </label>
                  {selectedModel && (
                    <span className="text-[11px] text-muted-foreground font-mono truncate max-w-[180px]">
                      {selectedModel.id}
                    </span>
                  )}
                </div>

                {isLoadingModels ? (
                  <div
                    aria-busy="true"
                    className="flex items-center gap-2 py-3 text-xs text-muted-foreground"
                    role="status"
                  >
                    <Loader2Icon className="size-4 animate-spin text-info" />
                    <span>Chargement des modèles speech...</span>
                  </div>
                ) : modelsError && models.length === 0 ? (
                  <AsyncErrorBanner
                    message="Impossible de charger les modèles de synthèse vocale."
                    onRetry={() => void mutateModels()}
                  />
                ) : (
                  <div className="flex flex-col gap-2">
                    <ModelSelectorCompact
                      id={`${baseId}-speech-model`}
                      models={models}
                      onModelChange={setSelectedModelId}
                      placeholder="Modèle audio"
                      selectedModelId={selectedModelId}
                      source="speech"
                      variant="block"
                    />

                    {selectedModel && (
                      <p className="text-xs text-muted-foreground leading-relaxed mt-1">
                        {selectedModel.description}
                      </p>
                    )}

                    {/* Voix IA disponibles pour le modèle sélectionné */}
                    <div className="flex flex-col gap-2 mt-2">
                      <label
                        className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5"
                        htmlFor={`${baseId}-speech-voice`}
                      >
                        <Volume2Icon className="size-3.5 text-info" />
                        <span>Voix IA</span>
                      </label>
                      {voicesError && voices.length === 0 ? (
                        <AsyncErrorBanner
                          message="Impossible de charger la liste des voix."
                          onRetry={() => void mutateVoices()}
                        />
                      ) : modelVoices.length === 0 ? (
                        <div className="w-full rounded-xl border border-border/80 bg-muted/30 px-3.5 py-2.5 text-sm font-medium text-muted-foreground cursor-not-allowed">
                          Voix par défaut du modèle
                        </div>
                      ) : (
                        <VoiceOptionSelector
                          id={`${baseId}-speech-voice`}
                          onChange={setSelectedVoice}
                          value={selectedVoice}
                          voices={modelVoices}
                        />
                      )}
                      <span className="text-[11px] text-muted-foreground">
                        {modelVoices.length === 0
                          ? "Ce modèle n'expose pas de voix prédéfinies : la voix par défaut du service sera utilisée."
                          : "Voix proposées dynamiquement par le modèle sélectionné."}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {/* Carte Texte à transformer & Paramètres */}
              <div className="surface-card flex flex-col gap-4 p-5 shadow-sm">
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label
                      className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5"
                      htmlFor={`${baseId}-speech-text`}
                    >
                      <Wand2Icon className="size-3.5 text-info" />
                      <span>Texte à vocaliser</span>
                    </label>
                    <span className="text-[11px] text-muted-foreground">
                      {inputText.length}/4000 caractères
                    </span>
                  </div>

                  <textarea
                    className="w-full rounded-xl border border-border/80 bg-background/90 p-3.5 text-sm text-foreground placeholder:text-muted-foreground/60 transition focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 resize-none"
                    id={`${baseId}-speech-text`}
                    maxLength={4000}
                    onChange={(e) => setInputText(e.target.value)}
                    placeholder="Écrivez ou collez le texte que l'IA va lire à haute voix..."
                    rows={4}
                    value={inputText}
                  />

                  {/* Suggestions rapides */}
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    <span className="text-[10px] uppercase font-semibold text-muted-foreground py-0.5">
                      Exemples :
                    </span>
                    {TEXT_SUGGESTIONS.slice(0, 3).map((sug, i) => (
                      <button
                        className="rounded-lg border border-border/60 bg-muted/30 px-2 py-0.5 text-[11px] text-muted-foreground transition hover:border-info/40 hover:bg-info/5 hover:text-foreground truncate max-w-[200px] cursor-pointer"
                        key={i}
                        onClick={() => setInputText(sug)}
                        type="button"
                      >
                        {sug}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Paramètres avancés (Vitesse, uniquement si supportée par le modèle) */}
                {selectedModel?.supportsSpeed !== false && (
                  <div>
                    <button
                      aria-controls={`${baseId}-speech-advanced`}
                      aria-expanded={showAdvanced}
                      className="flex min-h-11 items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground transition cursor-pointer"
                      onClick={() => setShowAdvanced(!showAdvanced)}
                      type="button"
                    >
                      <SlidersHorizontalIcon className="size-3.5" />
                      <span>
                        {showAdvanced
                          ? "Masquer les réglages audio"
                          : "Réglages de vitesse & débit"}
                      </span>
                    </button>

                    {showAdvanced && (
                      <div
                        className="mt-3 flex flex-col gap-2 rounded-xl border border-border/60 bg-background/50 p-3.5"
                        id={`${baseId}-speech-advanced`}
                      >
                        <div className="flex items-center justify-between">
                          <label
                            className="text-xs font-semibold text-foreground"
                            htmlFor={`${baseId}-speech-speed`}
                          >
                            Vitesse de diction ({speed}x)
                          </label>
                          <span className="text-[11px] text-muted-foreground">
                            {speed < 1
                              ? "Plus lent"
                              : speed === 1
                                ? "Normal"
                                : "Plus rapide"}
                          </span>
                        </div>
                        <input
                          className="w-full accent-primary"
                          id={`${baseId}-speech-speed`}
                          max={2.0}
                          min={0.5}
                          onChange={(e) =>
                            setSpeed(Number.parseFloat(e.target.value))
                          }
                          step={0.1}
                          type="range"
                          value={speed}
                        />
                      </div>
                    )}
                  </div>
                )}

                {/* Bouton de génération & Quota */}
                <div className="pt-2">
                  <button
                    className={cn(
                      "w-full flex items-center justify-center gap-2 rounded-xl py-3.5 text-sm font-bold text-white shadow-md transition-all active:scale-[0.98] cursor-pointer",
                      isQuotaExhausted
                        ? "bg-muted text-muted-foreground cursor-not-allowed"
                        : "bg-gradient-to-r from-studio-cta-from via-studio-cta-via to-studio-cta-to hover:opacity-95 hover:shadow-md"
                    )}
                    disabled={
                      isGenerating || !inputText.trim() || isQuotaExhausted
                    }
                    onClick={handleGenerate}
                    type="button"
                  >
                    {isGenerating ? (
                      <>
                        <Loader2Icon className="size-4 animate-spin" />
                        <span>Synthèse de la voix en cours...</span>
                      </>
                    ) : isQuotaExhausted ? (
                      <>
                        <AlertCircleIcon className="size-4" />
                        <span>Quota hebdomadaire épuisé</span>
                      </>
                    ) : (
                      <>
                        <SparklesIcon className="size-4" />
                        <span>Générer l'audio</span>
                      </>
                    )}
                  </button>

                  {isQuotaExhausted && (
                    <p className="mt-2 text-center text-xs text-warning">
                      Quota hebdomadaire de création d&apos;audio atteint (
                      {speechPercent}% consommé).{" "}
                      <Link
                        className="underline font-semibold"
                        href={APP_PRICING_URL}
                      >
                        Passez à un forfait supérieur
                      </Link>
                      .
                    </p>
                  )}
                </div>
              </div>
            </div>

            {/* Colonne droite : Résultat & Lecteur Audio */}
            <div className="flex flex-col gap-5 lg:col-span-7">
              <div className="surface-card flex min-h-[420px] flex-col p-4 shadow-sm sm:min-h-[560px] sm:p-6">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                    <MusicIcon className="size-4 text-info" />
                    <span>Lecteur audio & Rendu vocal</span>
                  </h3>

                  {currentResult && (
                    <div className="flex items-center gap-1.5">
                      <a
                        className="p-1.5 text-muted-foreground hover:text-foreground rounded-lg border border-border/60 hover:bg-muted/40 transition flex items-center gap-1 text-xs"
                        download={`mai-speech-${Date.now()}.mp3`}
                        href={currentResult.audio_url}
                        rel="noreferrer"
                        target="_blank"
                        title="Télécharger l'audio"
                      >
                        <DownloadIcon className="size-3.5" />
                        <span className="hidden sm:inline">MP3</span>
                      </a>
                    </div>
                  )}
                </div>

                {/* Zone de prévisualisation audio */}
                <div className="flex-1 flex flex-col items-center justify-center rounded-xl border border-border/40 bg-muted/10 p-6 relative overflow-hidden">
                  {isGenerating ? (
                    <div className="flex flex-col items-center justify-center gap-4 text-center">
                      <div className="relative size-16 flex items-center justify-center rounded-2xl bg-info/10 text-info">
                        <Loader2Icon className="size-8 animate-spin" />
                      </div>
                      <div>
                        <h4 className="text-sm font-bold text-foreground">
                          Génération vocale en cours
                        </h4>
                        <p className="text-xs text-muted-foreground mt-1 max-w-sm">
                          Le modèle{" "}
                          <span className="font-semibold text-info">
                            {selectedModel?.name}
                          </span>{" "}
                          synthétise les harmoniques et l'intonation avec la
                          voix{" "}
                          <span className="font-semibold text-foreground">
                            {selectedVoice
                              .replace("flux-", "")
                              .replace("-en", "")}
                          </span>
                          ...
                        </p>
                      </div>
                    </div>
                  ) : currentResult ? (
                    <div className="flex flex-col items-center gap-6 w-full max-w-lg">
                      {/* Visualiseur / Icône d'onde */}
                      <div className="flex size-24 animate-pulse items-center justify-center rounded-full border border-info/30 bg-info/10 shadow-lg">
                        <Volume2Icon className="size-10 text-info" />
                      </div>

                      {/* Lecteur Audio natif stylisé */}
                      <div className="w-full bg-card p-4 rounded-2xl border border-border/80 shadow-md">
                        <audio
                          autoPlay
                          className="w-full h-11 rounded-lg focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
                          controls
                          ref={audioPlayerRef}
                          src={currentResult.audio_url}
                        >
                          Votre navigateur ne supporte pas l'élément audio.
                        </audio>
                      </div>

                      {/* Boîte texte & métadonnées */}
                      <div className="w-full flex flex-col gap-2.5 rounded-xl border border-border/60 bg-background/60 p-4 text-xs">
                        <div className="flex items-center justify-between gap-2 border-b border-border/40 pb-2">
                          <span className="font-semibold text-foreground">
                            Texte énoncé :
                          </span>
                          <button
                            className="text-[11px] text-muted-foreground hover:text-foreground flex items-center gap-1 cursor-pointer"
                            onClick={() => {
                              navigator.clipboard.writeText(
                                currentResult.input_text
                              );
                              toast.success(
                                "Texte copié dans le presse-papier !"
                              );
                            }}
                            type="button"
                          >
                            <CopyIcon className="size-3" />
                            Copier
                          </button>
                        </div>
                        <p className="text-muted-foreground italic leading-relaxed">
                          "{currentResult.input_text}"
                        </p>
                        <div className="flex items-center justify-between text-[11px] text-muted-foreground/80 pt-1 border-t border-border/30">
                          <span>Modèle : {currentResult.model}</span>
                          <span>
                            Voix :{" "}
                            {currentResult.voice
                              ?.replace("flux-", "")
                              .replace("-en", "")}
                          </span>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center justify-center gap-3 text-center text-muted-foreground py-10">
                      <div className="size-16 rounded-2xl bg-muted/40 flex items-center justify-center text-muted-foreground/60">
                        <Volume2Icon className="size-8" />
                      </div>
                      <div>
                        <h4 className="text-sm font-semibold text-foreground">
                          Aucun audio généré pour l'instant
                        </h4>
                        <p className="text-xs text-muted-foreground mt-1 max-w-sm">
                          Sélectionnez une voix, saisissez votre texte à gauche
                          et cliquez sur{" "}
                          <span className="font-semibold text-foreground">
                            Générer l'audio
                          </span>
                          .
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* ────────────── ONGLET HISTORIQUE & GALERIE AUDIO ────────────── */
          <div className="mx-auto max-w-7xl flex flex-col gap-6">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold text-foreground">
                  Vos générations audio
                </h2>
                <p className="text-xs text-muted-foreground">
                  Retrouvez et réécoutez tous les audios et voix créés
                  précédemment
                </p>
              </div>

              <button
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-border/60 text-xs font-semibold hover:bg-muted/40 transition cursor-pointer"
                onClick={() => mutateHistory()}
                type="button"
              >
                <RefreshCwIcon className="size-3.5" />
                Actualiser
              </button>
            </div>

            <AsyncState
              emptyAction={
                <button
                  className="mt-2 inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-primary text-primary-foreground px-4 py-2 text-xs font-semibold shadow-sm transition hover:opacity-90 cursor-pointer"
                  onClick={() => setActiveTab("create")}
                  type="button"
                >
                  <Wand2Icon className="size-3.5" />
                  Créer mon premier audio
                </button>
              }
              emptyDescription="Toutes vos synthèses vocales générées apparaîtront ici avec possibilité d'écoute et de téléchargement."
              emptyIcon={MusicIcon}
              emptyTitle="Aucun enregistrement dans votre historique"
              error={
                historyError && history.length === 0 ? historyError : undefined
              }
              errorMessage="Impossible de récupérer vos audios générés. Vérifiez votre connexion et réessayez."
              errorTitle="Erreur lors du chargement de l'historique audio"
              isEmpty={history.length === 0}
              isLoading={isLoadingHistory && history.length === 0}
              loadingLabel="Chargement de votre historique audio..."
              onRetry={() => void mutateHistory()}
            >
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {history.map((item) => (
                  <div
                    className={cn(
                      "surface-card relative flex flex-col justify-between gap-3 p-4 shadow-xs transition",
                      item.pinned
                        ? "border-warning/50 bg-warning/5 dark:bg-warning/10"
                        : "border-border/60 hover:border-info/30"
                    )}
                    key={item.id}
                  >
                    <div className="flex flex-col gap-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11px] font-semibold uppercase px-2 py-0.5 rounded-full bg-info/10 text-info border border-info/20">
                            {item.voice
                              ? item.voice
                                  .replace("flux-", "")
                                  .replace("-en", "")
                              : "Voix"}
                          </span>
                          {item.pinned && (
                            <span className="flex items-center gap-1 text-[10px] font-bold text-warning bg-warning/10 border border-warning/20 px-2 py-0.5 rounded-full">
                              <PinIcon className="size-2.5 fill-current" />
                              Épinglé
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] text-muted-foreground font-mono">
                          {formatDate(item.created_at)}
                        </span>
                      </div>

                      {item.title && (
                        <p className="text-xs font-semibold text-foreground line-clamp-1">
                          {item.title}
                        </p>
                      )}

                      <p
                        className={cn(
                          "line-clamp-3 italic leading-relaxed",
                          item.title
                            ? "text-[11px] text-muted-foreground"
                            : "text-xs text-foreground font-medium"
                        )}
                      >
                        "{item.input_text}"
                      </p>
                    </div>

                    {/* Lecteur Audio */}
                    <div className="pt-2 border-t border-border/30 flex flex-col gap-2">
                      <audio
                        className="w-full h-9 rounded-lg focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
                        controls
                        src={item.audio_url}
                      >
                        Votre navigateur ne supporte pas l'élément audio.
                      </audio>

                      <div className="flex flex-wrap items-center justify-between gap-1 pt-1">
                        <span
                          className="text-[10px] text-muted-foreground font-medium truncate max-w-[120px]"
                          title={formatAudioModelName(item.model)}
                        >
                          {formatAudioModelName(item.model)}
                        </span>

                        <div className="-mr-2 flex items-center">
                          {/* Bouton Épingler */}
                          <button
                            aria-label={
                              item.pinned
                                ? "Désépingler de l'historique"
                                : "Épingler en haut"
                            }
                            aria-pressed={Boolean(item.pinned)}
                            className={cn(
                              "flex size-11 items-center justify-center rounded-lg border transition cursor-pointer",
                              item.pinned
                                ? "text-warning border-warning/30 bg-warning/10 hover:bg-warning/20"
                                : "text-muted-foreground border-transparent hover:text-foreground hover:bg-muted/50"
                            )}
                            onClick={() =>
                              handleTogglePin(item.id, Boolean(item.pinned))
                            }
                            type="button"
                          >
                            {item.pinned ? (
                              <PinOffIcon className="size-3.5" />
                            ) : (
                              <PinIcon className="size-3.5" />
                            )}
                          </button>

                          {/* Bouton Renommer */}
                          <button
                            aria-label="Renommer l'audio"
                            className="flex size-11 items-center justify-center text-muted-foreground hover:text-foreground rounded-lg border border-transparent hover:bg-muted/50 transition cursor-pointer"
                            onClick={() => {
                              setEditingAudio({
                                id: item.id,
                                title: item.title || item.input_text,
                              });
                              setEditTitleInput(item.title || item.input_text);
                            }}
                            type="button"
                          >
                            <PencilIcon className="size-3.5" />
                          </button>

                          <a
                            aria-label="Télécharger l'audio"
                            className="flex size-11 items-center justify-center text-muted-foreground hover:text-foreground rounded-lg border border-transparent hover:bg-muted/50 transition"
                            download={`mai-speech-${item.id}.mp3`}
                            href={item.audio_url}
                            rel="noreferrer"
                            target="_blank"
                          >
                            <DownloadIcon className="size-3.5" />
                          </a>

                          <button
                            aria-label="Supprimer l'audio"
                            className="flex size-11 items-center justify-center text-muted-foreground hover:text-destructive rounded-lg border border-transparent hover:bg-destructive/10 transition cursor-pointer"
                            onClick={() => handleDeleteFromHistory(item.id)}
                            type="button"
                          >
                            <Trash2Icon className="size-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </AsyncState>
          </div>
        )}
      </main>

      {/* Modale Renommer un audio */}
      {editingAudio && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
          onClick={() => setEditingAudio(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-border/80 bg-card p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="flex size-8 items-center justify-center rounded-lg bg-info/10 text-info">
                  <PencilIcon className="size-4" />
                </div>
                <h3 className="text-sm font-bold text-foreground">
                  Renommer l'enregistrement
                </h3>
              </div>
              <button
                className="p-1 text-muted-foreground hover:text-foreground rounded-lg"
                onClick={() => setEditingAudio(null)}
                type="button"
              >
                <XIcon className="size-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              <label
                className="text-xs font-medium text-muted-foreground"
                htmlFor={`${baseId}-audio-rename`}
              >
                Titre ou étiquette personnalisée
              </label>
              <input
                autoFocus
                className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:border-info focus:outline-none focus:ring-2 focus:ring-info/20"
                id={`${baseId}-audio-rename`}
                onChange={(e) => setEditTitleInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    handleSaveRename();
                  } else if (e.key === "Escape") {
                    setEditingAudio(null);
                  }
                }}
                placeholder="Ex: Narration Chapitre 1..."
                value={editTitleInput}
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                className="rounded-xl px-3.5 py-2 text-xs font-medium text-muted-foreground hover:bg-muted/40 transition"
                onClick={() => setEditingAudio(null)}
                type="button"
              >
                Annuler
              </button>
              <button
                className="inline-flex items-center gap-1.5 rounded-xl bg-info px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-info disabled:opacity-50"
                disabled={isSavingRename}
                onClick={handleSaveRename}
                type="button"
              >
                {isSavingRename ? (
                  <Loader2Icon className="size-3.5 animate-spin" />
                ) : (
                  <CheckIcon className="size-3.5" />
                )}
                <span>Enregistrer</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
