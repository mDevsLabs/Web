"use client";

import {
  BellIcon,
  BotIcon,
  BrainIcon,
  ClipboardListIcon,
  DatabaseIcon,
  GraduationCapIcon,
  LayersIcon,
  MonitorIcon,
  SettingsIcon,
  SparklesIcon,
  UserIcon,
  Volume2Icon,
  WrenchIcon,
  ZapIcon,
} from "@mdevs/icons";
import { useRouter, useSearchParams } from "next/navigation";
import {
  type ComponentType,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { PageBackButton } from "@/components/chat/page-back-button";
import { AgentTab } from "@/components/settings/agent-tab";
import { ApplicationsTab } from "@/components/settings/applications-tab";
import { ComputerTab } from "@/components/settings/computer-tab";
import { ConfigurationSection } from "@/components/settings/configuration-client";
import { DataTab } from "@/components/settings/data-tab";
import { DevicesTab } from "@/components/settings/devices-tab";
import { FormsTab } from "@/components/settings/forms-tab";
import { MayTab } from "@/components/settings/may-tab";
import { MemoryCard } from "@/components/settings/memory-card";
import { NotificationsTab } from "@/components/settings/notifications-tab";
import { PreferencesTab } from "@/components/settings/preferences-tab";
import { ProfileTab } from "@/components/settings/profile-tab";
import { QuizzlyTab } from "@/components/settings/quizzly-tab";
import {
  type AnchorItem,
  SettingsAnchorNav,
} from "@/components/settings/settings-anchor-nav";
import { UsageTab } from "@/components/settings/usage-tab";
import { VoiceTab } from "@/components/settings/voice-tab";
import { useMayDisplayName } from "@/hooks/use-may-display-name";
import { preloadApplicationSettings } from "@/lib/settings/preload-applications";
import { cn } from "@/lib/utils";

type SettingsTab =
  | "agent"
  | "applications"
  | "computer"
  | "configuration"
  | "data"
  | "devices"
  | "forms"
  | "may"
  | "memory"
  | "notifications"
  | "preferences"
  | "profile"
  | "quizzly"
  | "usage"
  | "voice";

const SETTINGS_GROUPS: {
  id: string;
  label: string;
  tabs: {
    id: SettingsTab;
    label: string;
    icon: ComponentType<{ className?: string }>;
  }[];
}[] = [
  {
    id: "account",
    label: "Compte",
    tabs: [
      { icon: UserIcon, id: "profile", label: "Mon Profil" },
      { icon: MonitorIcon, id: "devices", label: "Appareils" },
      { icon: ZapIcon, id: "usage", label: "Consommation & Forfait" },
      { icon: BellIcon, id: "notifications", label: "Notifications" },
    ],
  },
  {
    id: "ai",
    label: "IA & Automatisation",
    tabs: [
      { icon: SparklesIcon, id: "preferences", label: "Préférences IA" },
      { icon: Volume2Icon, id: "voice", label: "mAI Voice" },
      { icon: BotIcon, id: "agent", label: "Agent" },
      { icon: SparklesIcon, id: "may", label: "May" },
      { icon: MonitorIcon, id: "computer", label: "Machine virtuelle" },
      { icon: BrainIcon, id: "memory", label: "Mémoire" },
    ],
  },
  {
    id: "apps",
    label: "Applications & Modules",
    tabs: [
      { icon: LayersIcon, id: "applications", label: "Applications" },
      { icon: GraduationCapIcon, id: "quizzly", label: "Quizzly" },
      { icon: WrenchIcon, id: "configuration", label: "Outils" },
    ],
  },
  {
    id: "data",
    label: "Données & Contenus",
    tabs: [
      { icon: DatabaseIcon, id: "data", label: "Données" },
      { icon: ClipboardListIcon, id: "forms", label: "Formulaires" },
    ],
  },
];

const SETTINGS_TABS = SETTINGS_GROUPS.flatMap((group) => group.tabs);

export default function SettingsPage() {
  return (
    <Suspense
      fallback={
        <div className="p-6 text-sm text-muted-foreground">Chargement…</div>
      }
    >
      <SettingsPageInner />
    </Suspense>
  );
}

function SettingsPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const assistantName = useMayDisplayName();
  const initialTab = searchParams.get("tab") as SettingsTab | null;
  const [activeTab, setActiveTab] = useState<SettingsTab>(
    initialTab && SETTINGS_TABS.some((t) => t.id === initialTab)
      ? initialTab
      : "profile"
  );

  useEffect(() => {
    preloadApplicationSettings();
  }, []);

  const handleTabChange = useCallback(
    (tab: SettingsTab) => {
      setActiveTab(tab);
      const scrollRoot =
        document.querySelector<HTMLElement>("[data-scroll-root]");
      if (scrollRoot) {
        scrollRoot.scrollTo({ top: 0 });
      } else {
        window.scrollTo({ top: 0 });
      }
      const params = new URLSearchParams(searchParams.toString());
      params.set("tab", tab);
      router.replace(`/settings?${params.toString()}`, { scroll: false });
    },
    [router, searchParams]
  );

  const handleTabKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
      if (
        event.key !== "ArrowDown" &&
        event.key !== "ArrowUp" &&
        event.key !== "ArrowLeft" &&
        event.key !== "ArrowRight" &&
        event.key !== "Home" &&
        event.key !== "End"
      ) {
        return;
      }
      event.preventDefault();
      const nextIndex =
        event.key === "Home"
          ? 0
          : event.key === "End"
            ? SETTINGS_TABS.length - 1
            : event.key === "ArrowDown" || event.key === "ArrowRight"
              ? (index + 1) % SETTINGS_TABS.length
              : (index - 1 + SETTINGS_TABS.length) % SETTINGS_TABS.length;
      const nextTab = SETTINGS_TABS[nextIndex];
      handleTabChange(nextTab.id);
      window.setTimeout(() => {
        document.getElementById(`settings-tab-${nextTab.id}`)?.focus();
      }, 0);
    },
    [handleTabChange]
  );

  const activeGroup = useMemo(
    () =>
      SETTINGS_GROUPS.find((group) =>
        group.tabs.some((tab) => tab.id === activeTab)
      ) ?? SETTINGS_GROUPS[0],
    [activeTab]
  );
  const activeTabMeta = useMemo(
    () => SETTINGS_TABS.find((tab) => tab.id === activeTab) ?? SETTINGS_TABS[0],
    [activeTab]
  );

  useEffect(() => {
    const t = searchParams.get("tab") as SettingsTab | null;
    if (t === "applications") {
      router.replace("/tools");
      return;
    }
    setActiveTab(
      t && SETTINGS_TABS.some((tab) => tab.id === t) ? t : "profile"
    );
  }, [router, searchParams]);

  useEffect(() => {
    document.getElementById(`settings-tab-${activeTab}`)?.scrollIntoView({
      block: "nearest",
      inline: "nearest",
    });
  }, [activeTab]);

  // Scroll vers ancre usage si tab=usage ou applications si hash présent
  useEffect(() => {
    if (activeTab === "usage" || activeTab === "applications") {
      const hash = typeof window === "undefined" ? "" : window.location.hash;
      const targetId = hash
        ? hash.replace("#", "")
        : activeTab === "usage"
          ? "usage-mAI"
          : "vibe";
      const el =
        document.getElementById(targetId) ||
        (activeTab === "usage"
          ? document.getElementById("usage-mAI") ||
            document.getElementById("usage")
          : document.getElementById("vibe"));
      if (el) {
        setTimeout(
          () => el.scrollIntoView({ behavior: "smooth", block: "start" }),
          150
        );
      }
    }
  }, [activeTab]);

  // Ancres de la barre latérale pour l'onglet actif (défilement + surlignage)
  const anchorItems: AnchorItem[] = useMemo(() => {
    switch (activeTab) {
      case "profile":
        return [
          { id: "profile-avatar", label: "Photo de profil" },
          { id: "profile-form", label: "Informations personnelles" },
          { id: "profile-security", label: "Sécurité & mot de passe" },
          { id: "profile-linked-accounts", label: "Comptes liés" },
          { id: "profile-totp", label: "Double authentification" },
        ];
      case "agent":
        return [
          { id: "agent-mode", label: "Mode par défaut" },
          { id: "agent-fallback", label: "Modèle de repli" },
          { id: "agent-reasoning", label: "Réflexion" },
          { id: "agent-tools", label: "Outils" },
          { id: "agent-permissions", label: "Autorisations des outils" },
          { id: "agent-project", label: "Projet par défaut" },
          { id: "agent-availability", label: "Disponibilité" },
          { id: "agent-activity", label: "Activité Agent" },
        ];
      case "computer":
        return [
          { id: "computer-status", label: "État & espace" },
          { id: "computer-files", label: "Fichiers temporaires" },
          { id: "computer-journal", label: "Journal (7 j)" },
        ];
      case "may":
        return [
          { id: "may-profile", label: `Profil ${assistantName}` },
          { id: "may-interests", label: "Centres d'intérêt" },
          { id: "may-memory", label: "Mémoire partagée" },
          { id: "may-permissions", label: "Permissions d'écriture" },
          { id: "may-approvals", label: "Approbations" },
          { id: "may-plugins", label: "Revue plugins" },
          { id: "may-notifications", label: "Notifications & appareils" },
          { id: "may-versions", label: "Anciennes versions" },
          { id: "may-data", label: "Export" },
        ];
      case "preferences":
        return [
          { id: "prefs-defaults", label: "Modèle & visibilité" },
          { id: "prefs-favorite-app", label: "Menu favori" },
          { id: "prefs-economy", label: "Mode économie" },
          { id: "prefs-instructions", label: "Instructions personnalisées" },
          { id: "prefs-audio", label: "Synthèse vocale" },
          { id: "prefs-languages", label: "Langues" },
          { id: "prefs-regenerate", label: "Mode régénération" },
        ];
      case "applications":
        return [
          { id: "vibe", label: "Vibe — Réseau & Studio IA" },
          { id: "vibe-ai", label: "↳ IA & mAI Voice (Unifiées)" },
          { id: "vibe-feed", label: "↳ Fil & Modération" },
          { id: "vibe-privacy", label: "↳ Confidentialité" },
          { id: "vibe-circle", label: "↳ Cercle Privé" },
          { id: "search", label: "Recherche — Search" },
          { id: "blackline", label: "Blackline — Jeu 3D" },
          { id: "blackline-graphics", label: "↳ Image & Énergie" },
          { id: "blackline-gameplay", label: "↳ Caméra, Visée & Jeu" },
          { id: "pages", label: "Pages — Documents" },
        ];
      case "quizzly":
        return [
          { id: "quizzly-classe", label: "Classe & Niveau" },
          { id: "quizzly-matieres", label: "Matières suivies" },
          { id: "quizzly-coach", label: assistantName },
          { id: "quizzly-audio", label: "Sons & Rythme" },
          { id: "quizzly-quetes", label: "Série & Rappels" },
        ];
      case "voice":
        return [{ id: "voice-settings", label: "mAI Voice & Appel" }];
      case "memory":
        return [
          { id: "memory-card", label: "Ma mémoire" },
          { id: "memory-info", label: "Comment ça marche" },
        ];
      case "usage":
        return [
          { id: "usage-plan", label: "Forfait actuel" },
          { id: "usage-stats", label: "Statistiques" },
          { id: "usage", label: "Utilisation de l'IA" },
          { id: "usage-images", label: "Génération d'images" },
          { id: "usage-speech", label: "Création d'audio" },
          { id: "usage-cloud", label: "Stockage cloud" },
        ];
      case "notifications":
        return [
          { id: "notif-main", label: "Préférences" },
          { id: "notif-mai", label: "↳ mAI" },
          { id: "notif-vibe", label: "↳ Vibe" },
          { id: "notif-rgpd", label: "RGPD & Données" },
        ];
      case "configuration":
        return [{ id: "config-commands", label: "Commandes personnalisées" }];
      case "data":
        return [
          { id: "data-history", label: "Historique" },
          { id: "data-memory", label: "Mémoire" },
          { id: "data-generations", label: "Images & audios" },
          { id: "data-may", label: assistantName },
          { id: "data-vm", label: "Machine virtuelle" },
          { id: "data-browser", label: "Navigateur Cloud" },
        ];
      case "forms":
        return [{ id: "forms-list", label: "Formulaires" }];
      default:
        return [];
    }
  }, [activeTab, assistantName]);

  return (
    <div
      className="flex flex-1 flex-col bg-background lg:h-full lg:min-h-0 lg:overflow-hidden"
      data-settings-shell=""
    >
      {/*
        `md:pb-0` est indispensable et doit rester explicite : le raccourci
        `md:p-10` est compilé APRÈS les utilitaires de base par Tailwind, donc un
        simple `pb-0` en fin de liste se faisait écraser par lui et la grille
        ci-dessous repartait avec 2,5 rem de haut en trop. On étale donc le
        raccourci en `md:px-*`/`md:pt-*` pour que le zéro du bas tienne.
      */}
      <div className="shrink-0 max-w-7xl mx-auto w-full p-4 pb-3 sm:px-6 sm:pt-5 sm:pb-3 md:px-8 md:pt-6 md:pb-0">
        {/* En-tête de la page */}
        <div className="pb-3 border-b border-border/50">
          <div className="flex items-start gap-3">
            <PageBackButton />
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-muted-foreground font-semibold text-xs tracking-wider uppercase mb-0.5">
                <SettingsIcon className="size-3.5 text-foreground" />
                <span>{activeGroup.label}</span>
                <span aria-hidden="true" className="text-border">
                  /
                </span>
                <span className="text-foreground">
                  {activeTabMeta.id === "may"
                    ? assistantName
                    : activeTabMeta.label}
                </span>
              </div>
              <h1 className="text-xl truncate sm:text-2xl font-bold tracking-tight text-foreground">
                Paramètres du compte
              </h1>
              <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
                Gérez votre profil, vos préférences IA, vos applications et
                votre consommation.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Barre sticky mobile/tablette (< lg) : sélecteur de section + ancres toujours visibles */}
      <div className="sticky top-0 z-20 border-b border-border/50 bg-background/95 px-4 py-2.5 backdrop-blur-md sm:px-6 lg:hidden">
        <div className="mx-auto flex max-w-7xl flex-col gap-2">
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="shrink-0 font-medium">Section</span>
            <select
              aria-label="Choisir une section des paramètres"
              className="field-input h-9 flex-1 text-xs font-medium text-foreground"
              onChange={(event) =>
                handleTabChange(event.target.value as SettingsTab)
              }
              value={activeTab}
            >
              {SETTINGS_GROUPS.map((group) => (
                <optgroup key={group.id} label={group.label}>
                  {group.tabs.map((tab) => (
                    <option key={tab.id} value={tab.id}>
                      {tab.id === "may" ? assistantName : tab.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          <SettingsAnchorNav items={anchorItems} variant="bar" />
        </div>
      </div>

      <div className="max-w-7xl mx-auto w-full px-4 py-4 sm:px-6 md:px-8 lg:py-5 flex flex-col lg:min-h-0 lg:flex-1 lg:flex-row gap-6 items-start lg:items-stretch lg:overflow-hidden">
        {/* Colonne gauche fixe sur desktop : catégories et onglets */}
        <aside
          className="hidden shrink-0 lg:flex lg:w-56 xl:w-60 lg:min-h-0 lg:flex-col lg:overflow-y-auto lg:pr-1"
          data-onboarding="settings-tabs"
        >
          <div
            aria-label="Sections des paramètres"
            className="surface-card flex flex-col gap-3 p-2.5"
            role="tablist"
          >
            {SETTINGS_GROUPS.map((group, groupIndex) => (
              <div
                className={cn(
                  "flex flex-col gap-1",
                  groupIndex > 0 && "border-t border-border/45 pt-2.5"
                )}
                key={group.id}
              >
                <p className="px-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/80">
                  {group.label}
                </p>
                <div className="flex flex-col gap-0.5">
                  {group.tabs.map((tab) => {
                    const flatIndex = SETTINGS_TABS.findIndex(
                      (candidate) => candidate.id === tab.id
                    );
                    const isSelected = activeTab === tab.id;
                    const displayTabLabel =
                      tab.id === "may" ? assistantName : tab.label;
                    return (
                      <button
                        aria-controls={`settings-panel-${tab.id}`}
                        aria-selected={isSelected}
                        className={cn(
                          "flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-[11px] font-medium transition-colors cursor-pointer text-left",
                          isSelected
                            ? "bg-foreground text-background font-semibold shadow-xs"
                            : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                        )}
                        id={`settings-tab-${tab.id}`}
                        key={tab.id}
                        onClick={() => handleTabChange(tab.id)}
                        onKeyDown={(event) =>
                          handleTabKeyDown(event, flatIndex)
                        }
                        role="tab"
                        tabIndex={isSelected ? 0 : -1}
                        type="button"
                      >
                        <tab.icon className="size-3.5 shrink-0" />
                        <span>{displayTabLabel}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </aside>

        {/* Colonne centrale défilante : contenu de l'onglet actif */}
        <div
          aria-labelledby={`settings-tab-${activeTab}`}
          className="flex-1 w-full min-w-0 lg:min-h-0 lg:overflow-y-auto lg:pr-2"
          data-scroll-root=""
          id={`settings-panel-${activeTab}`}
          role="tabpanel"
        >
          {activeTab === "profile" ? (
            <ProfileTab />
          ) : activeTab === "preferences" ? (
            <PreferencesTab />
          ) : activeTab === "voice" ? (
            <VoiceTab />
          ) : activeTab === "applications" ? (
            <ApplicationsTab />
          ) : activeTab === "quizzly" ? (
            <QuizzlyTab />
          ) : activeTab === "agent" ? (
            <div className="py-6 max-w-4xl">
              <AgentTab />
            </div>
          ) : activeTab === "may" ? (
            <MayTab />
          ) : activeTab === "computer" ? (
            <ComputerTab />
          ) : activeTab === "notifications" ? (
            <NotificationsTab />
          ) : activeTab === "memory" ? (
            <div className="py-6 flex flex-col gap-6 max-w-4xl">
              <div className="scroll-mt-6" id="memory-card">
                <MemoryCard allScopes />
              </div>
              <div
                className="p-4 rounded-xl border border-border/60 bg-muted/20 flex items-start gap-3 scroll-mt-6"
                id="memory-info"
              >
                <BrainIcon className="size-5 text-primary shrink-0 mt-0.5" />
                <div className="text-xs text-muted-foreground">
                  <p className="font-semibold text-foreground mb-1">
                    Comment fonctionne la mémoire ?
                  </p>
                  <p>
                    Les informations enregistrées ici sont injectées
                    automatiquement dans le contexte de vos conversations.
                  </p>
                </div>
              </div>
            </div>
          ) : activeTab === "configuration" ? (
            <div className="py-6 max-w-4xl">
              <ConfigurationSection />
            </div>
          ) : activeTab === "devices" ? (
            <div className="py-6 max-w-4xl">
              <DevicesTab />
            </div>
          ) : activeTab === "data" ? (
            <div className="py-6 max-w-4xl">
              <DataTab />
            </div>
          ) : activeTab === "forms" ? (
            <div className="py-6 max-w-4xl scroll-mt-6" id="forms-list">
              <FormsTab />
            </div>
          ) : (
            <UsageTab />
          )}
        </div>

        {/* Colonne droite fixe sur desktop : ancres « Sur cette page » toujours visibles */}
        {anchorItems.length > 0 ? (
          <aside className="hidden shrink-0 lg:block lg:w-48 xl:w-56 lg:min-h-0 lg:overflow-y-auto">
            <SettingsAnchorNav items={anchorItems} variant="sidebar" />
          </aside>
        ) : null}
      </div>
    </div>
  );
}
