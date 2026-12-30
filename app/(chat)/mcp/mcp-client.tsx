"use client";
import { DownloadIcon, PlusIcon } from "@mdevs/icons";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import useSWR from "swr";
import { McpInspectToolsModal } from "@/components/mcp/mcp-inspect-modal";
import { McpLibraryTab } from "@/components/mcp/mcp-library-tab";
import { McpLogsTab } from "@/components/mcp/mcp-logs-tab";
import { McpServerModal } from "@/components/mcp/mcp-server-modal";
import { McpServersTab } from "@/components/mcp/mcp-servers-tab";
import { McpSettingsTab } from "@/components/mcp/mcp-settings-tab";
import { McpStoreTab } from "@/components/mcp/mcp-store-tab";
import { McpTutorialTab } from "@/components/mcp/mcp-tutorial-tab";
import {
  MCP_AUTH_TYPES,
  MCP_TRANSPORTS,
  type McpTemplateRow,
  pickOption,
  STORE_CONNECTORS,
} from "@/components/mcp/mcp-types";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  DEFAULT_IDLE_DELAY_MS,
  useIdle,
  usePageVisible,
} from "@/hooks/use-idle";
import { extractApiErrorMessage } from "@/lib/api/client-error";
import type { McpLogDto, McpServerDto } from "@/lib/mcp/dto";
import { matchesQuery, sortByRelevance } from "@/lib/tools/search";
import { TOOLS_ACTIONS_ID } from "@/lib/tools/tabs";
import { confirmInApp } from "@/lib/ui/app-dialog";
import { fetcher } from "@/lib/utils";
import { McpClientHeader, type McpClientTab } from "./mcp-client-header";
import { useMcpPreferences } from "./use-mcp-preferences";
import { useMcpServerForm } from "./use-mcp-server-form";
export default function McpClient({
  embedded = false,
  initialCreate = false,
  searchQuery = "",
}: {
  embedded?: boolean;
  initialCreate?: boolean;
  searchQuery?: string;
} = {}) {
  const {
    data,
    isLoading,
    mutate: mutateServers,
  } = useSWR<{
    servers: McpServerDto[];
    stats: { servers: number; totalCalls: number };
  }>("/api/mcp", fetcher);
  const [activeTab, setActiveTab] = useState<
    "store" | "servers" | "library" | "tutorial" | "logs" | "settings"
  >("servers");
  const isVisible = usePageVisible();
  const isIdle = useIdle(DEFAULT_IDLE_DELAY_MS);
  const canPollLogs = activeTab === "logs" && isVisible && !isIdle;
  const { data: logs = [], mutate: mutateLogs } = useSWR<McpLogDto[]>(
    "/api/mcp/logs",
    fetcher,
    {
      refreshInterval: canPollLogs ? 900_000 : 0,
      revalidateOnFocus: false,
    }
  );
  const wasLogsActiveRef = useRef(canPollLogs);
  useEffect(() => {
    if (!wasLogsActiveRef.current && canPollLogs) {
      void mutateLogs();
    }
    wasLogsActiveRef.current = canPollLogs;
  }, [canPollLogs, mutateLogs]);
  const { data: tplData, mutate: mutateTpl } = useSWR<{
    templates: McpTemplateRow[];
  }>("/api/mcp/templates", fetcher);
  const templates = useMemo(() => tplData?.templates ?? [], [tplData]);
  // Modèles réellement installables : les autres restent visibles avec leur
  // badge, sans bouton actif. Le serveur refuse de toute façon leur
  // installation.
  const installableTemplates = useMemo(
    () => templates.filter((tpl) => tpl.activation === "ready"),
    [templates]
  );
  // Store : uniquement les connecteurs dont le modèle existe réellement dans le
  // catalogue (sinon la carte n'est pas affichée du tout).
  const storeConnectors = useMemo(
    () =>
      STORE_CONNECTORS.flatMap((connector) => {
        const tpl = templates.find(
          (candidate) => candidate.id === connector.templateId
        );
        return tpl && tpl.activation === "ready" ? [{ connector, tpl }] : [];
      }),
    [templates]
  );
  const servers = data?.servers ?? [];
  const stats = data?.stats ?? { servers: 0, totalCalls: 0 };
  // Recherche fournie par la barre globale de la page Outils ; l'ancienne
  // recherche « serveurs » et « store » locale a été supprimée.
  const [installingConnector, setInstallingConnector] = useState<string | null>(
    null
  );
  const [serverToDelete, setServerToDelete] = useState<McpServerDto | null>(
    null
  );
  const [isInspectingTools, setIsInspectingTools] =
    useState<McpServerDto | null>(null);
  const [testingServerId, setTestingServerId] = useState<string | null>(null);
  const [refreshingServerId, setRefreshingServerId] = useState<string | null>(
    null
  );
  const [logServerFilter, setLogServerFilter] = useState("");
  const [logToolFilter, setLogToolFilter] = useState("");
  const [logActionFilter, setLogActionFilter] = useState("");
  const prefs = useMcpPreferences({ mutateLogs });
  const form = useMcpServerForm({ initialCreate, mutateServers });
  const {
    editingServer,
    handleDuplicateServer,
    handleEditServer,
    handleNewServer,
  } = form;
  const handleQuickTestServer = async (s: McpServerDto) => {
    setTestingServerId(s.id);
    try {
      const res = await fetch("/api/mcp/test", {
        body: JSON.stringify({
          authType: pickOption(MCP_AUTH_TYPES, s.authType, "none"),
          name: s.name,
          serverId: s.id,
          transport: pickOption(MCP_TRANSPORTS, s.transport, "http"),
          url: s.url ?? undefined,
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const data = await res.json();
      if (data.success) {
        toast.success(`${s.name} : ${data.message}`);
      } else {
        toast.error(`${s.name} : ${data.message || "Échec du test"}`);
      }
    } catch {
      toast.error(`Échec du test de connexion pour ${s.name}`);
    } finally {
      setTestingServerId(null);
    }
  };
  const handleToggleEnabled = async (s: McpServerDto) => {
    try {
      const res = await fetch(`/api/mcp/${s.id}`, {
        body: JSON.stringify({ toggleEnabled: true }),
        headers: { "Content-Type": "application/json" },
        method: "PATCH",
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => null);
        throw new Error(
          extractApiErrorMessage(errBody) ||
            "Impossible de basculer l'état du serveur"
        );
      }
      toast.success(
        s.isEnabled
          ? `Serveur "${s.name}" désactivé`
          : `Serveur "${s.name}" activé`
      );
      await mutateServers();
    } catch (err: any) {
      toast.error(err?.message ?? "Impossible de basculer l'état du serveur");
    }
  };
  const handleRefreshTools = async (s: McpServerDto) => {
    setRefreshingServerId(s.id);
    try {
      toast.info(`Synchronisation des outils pour ${s.name}...`);
      const res = await fetch(`/api/mcp/${s.id}`, {
        body: JSON.stringify({ refreshTools: true }),
        headers: { "Content-Type": "application/json" },
        method: "PATCH",
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(
          extractApiErrorMessage(data) || "Erreur lors du rafraîchissement"
        );
      }
      toast.success(data.message ?? "Outils synchronisés avec succès !");
      await mutateServers();
    } catch (err: any) {
      toast.error(err.message ?? "Impossible de rafraîchir les outils");
    } finally {
      setRefreshingServerId(null);
    }
  };
  const handleToggleTool = async (s: McpServerDto, toolName: string) => {
    try {
      await fetch(`/api/mcp/${s.id}`, {
        body: JSON.stringify({ toggleTool: toolName }),
        headers: { "Content-Type": "application/json" },
        method: "PATCH",
      });
      toast.success(`Outil ${toolName} basculé`);
      await mutateServers();
      const upd = await fetch(`/api/mcp/${s.id}`).then((r) => r.json());
      if (isInspectingTools && isInspectingTools.id === s.id) {
        setIsInspectingTools(upd);
      }
    } catch {
      toast.error("Erreur toggle outil");
    }
  };
  const handleSetToolApproval = async (
    s: McpServerDto,
    toolName: string,
    val: string | null
  ) => {
    try {
      const res = await fetch(`/api/mcp/${s.id}`, {
        body: JSON.stringify({
          setToolApproval: { requireApproval: val, toolName },
        }),
        headers: { "Content-Type": "application/json" },
        method: "PATCH",
      });
      // BUG-25 : ne jamais annoncer « Permission outil mise à jour » en échec HTTP.
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as {
          message?: string;
        };
        toast.error(
          err.message ?? "Impossible de mettre à jour la permission de l'outil."
        );
        return;
      }
      toast.success("Permission outil mise à jour");
      await mutateServers();
      const updRes = await fetch(`/api/mcp/${s.id}`);
      if (updRes.ok && isInspectingTools && isInspectingTools.id === s.id) {
        const upd = await updRes.json();
        setIsInspectingTools(upd);
      }
    } catch {
      toast.error("Erreur maj approval");
    }
  };
  const handleDeleteServer = async () => {
    if (!serverToDelete) {
      return;
    }
    try {
      const res = await fetch(`/api/mcp/${serverToDelete.id}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        throw new Error("Erreur de suppression");
      }
      toast.success(`Serveur "${serverToDelete.name}" supprimé`);
      setServerToDelete(null);
      await mutateServers();
    } catch (err: any) {
      toast.error(err.message ?? "Impossible de supprimer le serveur");
    }
  };
  const handleInstallTemplate = async (tpl: McpTemplateRow) => {
    if (tpl.activation !== "ready") {
      toast.error(
        tpl.activation === "requires_vetted_stdio"
          ? `${tpl.name} attend un wrapper stdio vérifié par l'infrastructure.`
          : `${tpl.name} utilise un flux OAuth interactif non pris en charge pour le moment.`
      );
      return;
    }
    if (tpl.authType === "oauth2") {
      const returnTo = encodeURIComponent("/mcp");
      window.location.assign(
        `/api/mcp/templates/${tpl.id}/oauth/connect?returnTo=${returnTo}`
      );
      return;
    }
    try {
      const res = await fetch("/api/mcp/templates", {
        body: JSON.stringify({ templateId: tpl.id }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(extractApiErrorMessage(data) || "Erreur installation");
      }
      toast.success(data.message);
      await mutateServers();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Erreur installation");
    }
  };
  const handleCopyTemplate = async (tpl: McpTemplateRow) => {
    await navigator.clipboard.writeText(JSON.stringify(tpl, null, 2));
    toast.success("Template copié !");
  };
  // Store : activation en un clic — installe le template, ou active/désactive si déjà connecté
  const handleStoreConnector = async (
    connector: (typeof STORE_CONNECTORS)[number],
    installed: McpServerDto | undefined
  ) => {
    const tpl = templates.find(
      (candidate) => candidate.id === connector.templateId
    );
    if (installed) {
      if (installingConnector) {
        return;
      }
      setInstallingConnector(tpl?.name ?? connector.templateId);
      await handleToggleEnabled(installed);
      setInstallingConnector(null);
      return;
    }
    if (!tpl) {
      // Le catalogue ne propose plus ce modèle : on ne laisse pas un bouton
      // inerte, on explique pourquoi.
      toast.error(
        `Le modèle « ${connector.templateId} » n'est plus proposé par le catalogue MCP.`
      );
      return;
    }
    setInstallingConnector(tpl.name);
    try {
      await handleInstallTemplate(tpl);
    } finally {
      setInstallingConnector(null);
    }
  };
  const handleExport = (fmt: string, scope: "servers" | "logs") => {
    const url =
      scope === "servers"
        ? `/api/mcp/export?format=${fmt}`
        : `/api/mcp/logs/export?format=${fmt}`;
    window.open(url, "_blank", "noopener,noreferrer");
  };
  const handlePurgeLogs = async () => {
    if (
      !(await confirmInApp(
        "Purger TOUS les journaux d'appels MCP ? Cette action est irréversible."
      ))
    ) {
      return;
    }
    try {
      const res = await fetch("/api/mcp/purge", {
        body: JSON.stringify({ retentionDays: 0 }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const d = await res.json();
      toast.success(`${d.deleted} logs purgés`);
      mutateLogs();
    } catch {
      toast.error("Erreur purge");
    }
  };
  // Recherche globale : filtrage puis tri par pertinence (nom > description >
  // transport) et alphabétiquement.
  const filteredServers = useMemo(
    () =>
      sortByRelevance(
        servers.filter((s) =>
          matchesQuery(searchQuery, {
            primary: s.name,
            secondary: [s.description ?? "", s.transport],
          })
        ),
        searchQuery,
        (s) => ({
          primary: s.name,
          secondary: [s.description ?? "", s.transport],
        })
      ),
    [servers, searchQuery]
  );
  const filteredLogs = useMemo(
    () =>
      logs.filter(
        (l) =>
          (!logServerFilter ||
            l.serverName
              .toLowerCase()
              .includes(logServerFilter.toLowerCase())) &&
          (!logToolFilter ||
            l.toolName.toLowerCase().includes(logToolFilter.toLowerCase())) &&
          (!logActionFilter || l.actionType === logActionFilter)
      ),
    [logs, logServerFilter, logToolFilter, logActionFilter]
  );
  const editingTemplateCredentials = useMemo(
    () =>
      editingServer?.templateId
        ? (templates.find((tpl) => tpl.id === editingServer.templateId)
            ?.credentials ?? [])
        : [],
    [editingServer?.templateId, templates]
  );

  // Rangée d'actions globale de la page Outils : on y porte les boutons
  // Exporter / Ajouter un serveur quand le panneau est intégré.
  const [actionsAnchor, setActionsAnchor] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (embedded) {
      setActionsAnchor(document.getElementById(TOOLS_ACTIONS_ID));
    }
  }, [embedded]);

  const actionsToolbar = (
    <div className="flex items-center gap-2 shrink-0">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button className="h-8 gap-1.5 text-xs font-medium" variant="outline">
            <DownloadIcon className="size-3.5" />
            <span>Exporter</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={() => handleExport("json", "servers")}>
            Serveurs JSON
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => handleExport("csv", "servers")}>
            Serveurs CSV
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => handleExport("md", "servers")}>
            Serveurs MD
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => handleExport("txt", "servers")}>
            Serveurs TXT
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => handleExport("json", "logs")}>
            Logs JSON
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => handleExport("csv", "logs")}>
            Logs CSV
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => handleExport("md", "logs")}>
            Logs MD
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => handleExport("txt", "logs")}>
            Logs TXT
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Button
        className="h-8 gap-1.5 text-xs font-medium shadow-xs"
        onClick={() => handleNewServer()}
      >
        <PlusIcon className="size-3.5" />
        <span>Ajouter un serveur MCP</span>
      </Button>
    </div>
  );

  return (
    <div
      className={
        embedded
          ? "flex w-full flex-col text-foreground"
          : "flex flex-col min-h-dvh bg-background text-foreground"
      }
    >
      {embedded && actionsAnchor
        ? createPortal(actionsToolbar, actionsAnchor)
        : null}
      <McpClientHeader
        actionsToolbar={actionsToolbar}
        activeTab={activeTab as McpClientTab}
        embedded={embedded}
        onSelectTab={setActiveTab}
        serversCount={servers.length}
        templatesCount={templates.length}
        totalCalls={stats.totalCalls}
      />
      <main className="flex-1 p-4 sm:p-6 max-w-7xl mx-auto w-full">
        {activeTab === "store" && (
          <McpStoreTab
            handleStoreConnector={handleStoreConnector}
            installingConnector={installingConnector}
            searchQuery={searchQuery}
            servers={servers}
            setActiveTab={setActiveTab}
            storeConnectors={storeConnectors}
            templates={templates}
          />
        )}
        {activeTab === "servers" && (
          <McpServersTab
            filteredServers={filteredServers}
            handleDuplicateServer={handleDuplicateServer}
            handleEditServer={handleEditServer}
            handleNewServer={handleNewServer}
            handleQuickTestServer={handleQuickTestServer}
            handleRefreshTools={handleRefreshTools}
            handleToggleEnabled={handleToggleEnabled}
            installableTemplates={installableTemplates}
            isLoading={isLoading}
            refreshingServerId={refreshingServerId}
            servers={servers}
            setIsInspectingTools={setIsInspectingTools}
            setServerToDelete={setServerToDelete}
            testingServerId={testingServerId}
          />
        )}
        {activeTab === "library" && (
          <McpLibraryTab
            handleCopyTemplate={handleCopyTemplate}
            handleInstallTemplate={handleInstallTemplate}
            handleNewServer={handleNewServer}
            installableTemplates={installableTemplates}
            mutateTpl={mutateTpl}
            servers={servers}
            templates={templates}
          />
        )}
        {activeTab === "tutorial" && <McpTutorialTab />}
        {activeTab === "logs" && (
          <McpLogsTab
            filteredLogs={filteredLogs}
            handleExport={handleExport}
            handlePurgeLogs={handlePurgeLogs}
            logActionFilter={logActionFilter}
            logServerFilter={logServerFilter}
            logToolFilter={logToolFilter}
            mutateLogs={mutateLogs}
            setLogActionFilter={setLogActionFilter}
            setLogServerFilter={setLogServerFilter}
            setLogToolFilter={setLogToolFilter}
          />
        )}
        {activeTab === "settings" && (
          <McpSettingsTab
            handlePurgeMcp={prefs.handlePurgeMcp}
            handleSaveMcpPrefs={prefs.handleSaveMcpPrefs}
            isSavingMcpPrefs={prefs.isSavingMcpPrefs}
            mcpAllowStdio={prefs.mcpAllowStdio}
            mcpDefaultApproval={prefs.mcpDefaultApproval}
            mcpDefaultRateLimit={prefs.mcpDefaultRateLimit}
            mcpDefaultTimeout={prefs.mcpDefaultTimeout}
            mcpKillSwitch={prefs.mcpKillSwitch}
            mcpRetention={prefs.mcpRetention}
            setMcpAllowStdio={prefs.setMcpAllowStdio}
            setMcpDefaultApproval={prefs.setMcpDefaultApproval}
            setMcpDefaultRateLimit={prefs.setMcpDefaultRateLimit}
            setMcpDefaultTimeout={prefs.setMcpDefaultTimeout}
            setMcpKillSwitch={prefs.setMcpKillSwitch}
            setMcpRetention={prefs.setMcpRetention}
          />
        )}
      </main>
      <McpServerModal
        editingServer={form.editingServer}
        formArgs={form.formArgs}
        formAuthType={form.formAuthType}
        formClientId={form.formClientId}
        formClientSecret={form.formClientSecret}
        formCommand={form.formCommand}
        formDescription={form.formDescription}
        formEnvPairs={form.formEnvPairs}
        formHeaders={form.formHeaders}
        formName={form.formName}
        formPassword={form.formPassword}
        formRateLimit={form.formRateLimit}
        formRequireApproval={form.formRequireApproval}
        formTimeoutMs={form.formTimeoutMs}
        formToken={form.formToken}
        formTokenUrl={form.formTokenUrl}
        formTransport={form.formTransport}
        formUrl={form.formUrl}
        formUsername={form.formUsername}
        handleSaveServer={form.handleSaveServer}
        handleTestConnection={form.handleTestConnection}
        isOpen={form.isServerModalOpen}
        isSaving={form.isSaving}
        isTesting={form.isTesting}
        onApplyJsonImport={form.handleApplyJsonImport}
        onMarkRemoveSecret={form.handleMarkRemoveSecret}
        removedSecrets={form.removedSecrets}
        setFormArgs={form.setFormArgs}
        setFormAuthType={form.setFormAuthType}
        setFormClientId={form.setFormClientId}
        setFormClientSecret={form.setFormClientSecret}
        setFormCommand={form.setFormCommand}
        setFormDescription={form.setFormDescription}
        setFormEnvPairs={form.setFormEnvPairs}
        setFormHeaders={form.setFormHeaders}
        setFormName={form.setFormName}
        setFormPassword={form.setFormPassword}
        setFormRateLimit={form.setFormRateLimit}
        setFormRequireApproval={form.setFormRequireApproval}
        setFormTimeoutMs={form.setFormTimeoutMs}
        setFormToken={form.setFormToken}
        setFormTokenUrl={form.setFormTokenUrl}
        setFormTransport={form.setFormTransport}
        setFormUrl={form.setFormUrl}
        setFormUsername={form.setFormUsername}
        setIsOpen={form.setIsServerModalOpen}
        setTemplateSecretDrafts={form.setTemplateSecretDrafts}
        templateCredentials={editingTemplateCredentials}
        templateSecretDrafts={form.templateSecretDrafts}
        testResult={form.testResult}
      />
      <McpInspectToolsModal
        handleRefreshTools={handleRefreshTools}
        handleSetToolApproval={handleSetToolApproval}
        handleToggleTool={handleToggleTool}
        isInspectingTools={isInspectingTools}
        setIsInspectingTools={setIsInspectingTools}
      />
      <AlertDialog
        onOpenChange={(open) => !open && setServerToDelete(null)}
        open={Boolean(serverToDelete)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Supprimer ce serveur ?</AlertDialogTitle>
            <AlertDialogDescription>
              Êtes-vous sûr de vouloir supprimer "{serverToDelete?.name}" ?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={handleDeleteServer}
            >
              Supprimer
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
