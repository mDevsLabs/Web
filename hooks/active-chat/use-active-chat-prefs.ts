"use client";

import { useSearchParams } from "next/navigation";
import {
  type Dispatch,
  type SetStateAction,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import type { VisibilityType } from "@/components/chat/visibility-selector";
import { DEFAULT_CHAT_MODEL } from "@/lib/ai/models";
import { DEFAULT_ENABLED_TOOLS, type ToolId } from "@/lib/ai/tools/config";
import {
  GHOST_EXCLUDED_CHAT_TOOL_MESSAGE,
  isGhostExcludedChatTool,
} from "@/lib/chat/tool-policy";
import type { PendingCommand } from "@/lib/commands/exec";
import type { Agent, Skill } from "@/lib/db/schema";
import type { PendingProject } from "../use-active-chat-types";

/**
 * État persistant/éphémère de la sélection active du chat : projet collant,
 * compétence, assistant, outils one-shot, commande, mode fantôme et modèle.
 */
export function useActiveChatPrefs({
  initialAgentId,
  initialModelId,
  setInput,
}: {
  initialAgentId?: string;
  initialModelId?: string;
  setInput: Dispatch<SetStateAction<string>>;
}) {
  const searchParams = useSearchParams();
  const pendingProjectIdRef = useRef<string | null>(null);

  const [pendingProject, setPendingProjectState] =
    useState<PendingProject>(null);
  const pendingProjectRef = useRef<PendingProject>(null);
  pendingProjectRef.current = pendingProject;

  const setPendingProject = useCallback((p: PendingProject) => {
    setPendingProjectState(p);
    pendingProjectIdRef.current = p?.id ?? null;
    if (typeof window !== "undefined") {
      if (p?.id) {
        try {
          localStorage.setItem("pendingProjectId", p.id);
          localStorage.setItem("pendingProjectName", p.name);
          if (p.color) {
            localStorage.setItem("pendingProjectColor", p.color);
          }
          if (p.icon) {
            localStorage.setItem("pendingProjectIcon", p.icon);
          }
        } catch {}
      } else {
        try {
          localStorage.removeItem("pendingProjectId");
          localStorage.removeItem("pendingProjectName");
          localStorage.removeItem("pendingProjectColor");
          localStorage.removeItem("pendingProjectIcon");
        } catch {}
      }
    }
  }, []);

  const clearPendingProject = useCallback(() => {
    setPendingProject(null);
  }, [setPendingProject]);

  const [activeSkill, setActiveSkillState] = useState<Skill | null>(null);
  const activeSkillRef = useRef<Skill | null>(null);
  activeSkillRef.current = activeSkill;
  const activeSkillIdRef = useRef<string | null>(null);

  const setActiveSkill = useCallback((s: Skill | null) => {
    setActiveSkillState(s);
    activeSkillRef.current = s;
    activeSkillIdRef.current = s?.id ?? null;
  }, []);

  const clearActiveSkill = useCallback(() => {
    setActiveSkillState(null);
    activeSkillRef.current = null;
    activeSkillIdRef.current = null;
  }, []);

  const [isGhostMode, setIsGhostMode] = useState<boolean>(false);
  const isGhostModeRef = useRef<boolean>(isGhostMode);
  isGhostModeRef.current = isGhostMode;

  const [pendingTools, setPendingToolsState] = useState<ToolId[]>(
    DEFAULT_ENABLED_TOOLS
  );
  const pendingToolsRef = useRef<ToolId[]>(pendingTools);
  pendingToolsRef.current = pendingTools;

  const toggleGhostMode = useCallback(() => {
    setIsGhostMode((prev) => {
      const next = !prev;
      isGhostModeRef.current = next;
      if (next) {
        setPendingToolsState((tools) => {
          const filtered = tools.filter(
            (t) =>
              t !== "imageGenerate" &&
              t !== "updateAccountProfile" &&
              t !== "updateProfilePicture"
          );
          pendingToolsRef.current = filtered;
          return filtered;
        });
        toast.success(
          "Mode fantôme activé - La discussion est temporaire et ne sera pas enregistrée."
        );
      } else {
        toast.success("Mode fantôme désactivé");
      }
      return next;
    });
  }, []);

  const setPendingTools = useCallback((tools: ToolId[]) => {
    setPendingToolsState(tools);
    pendingToolsRef.current = tools;
  }, []);
  const togglePendingTool = useCallback((tool: ToolId) => {
    if (isGhostModeRef.current && isGhostExcludedChatTool(tool)) {
      toast.error(GHOST_EXCLUDED_CHAT_TOOL_MESSAGE[tool]);
      return;
    }
    setPendingToolsState((prev) => {
      const next = prev.includes(tool)
        ? prev.filter((t) => t !== tool)
        : [...prev, tool];
      pendingToolsRef.current = next;
      return next;
    });
  }, []);
  const clearPendingTools = useCallback(() => {
    setPendingToolsState([]);
    pendingToolsRef.current = [];
  }, []);

  const [skillParamValues, setSkillParamValuesState] = useState<Record<
    string,
    string
  > | null>(null);
  const skillParamValuesRef = useRef<Record<string, string> | null>(null);
  skillParamValuesRef.current = skillParamValues;
  const setSkillParamValues = useCallback(
    (values: Record<string, string> | null) => {
      setSkillParamValuesState(values);
      skillParamValuesRef.current = values;
    },
    []
  );
  const clearSkillParamValues = useCallback(() => {
    setSkillParamValuesState(null);
    skillParamValuesRef.current = null;
  }, []);

  const [pendingCommand, setPendingCommandState] =
    useState<PendingCommand>(null);
  const pendingCommandRef = useRef<PendingCommand>(null);
  pendingCommandRef.current = pendingCommand;
  const setPendingCommand = useCallback((command: PendingCommand) => {
    setPendingCommandState(command);
    pendingCommandRef.current = command;
  }, []);
  const clearPendingCommand = useCallback(() => {
    setPendingCommandState(null);
    pendingCommandRef.current = null;
  }, []);

  useEffect(() => {
    if (typeof window !== "undefined" && !pendingProjectIdRef.current) {
      try {
        const storedId = localStorage.getItem("pendingProjectId");
        const storedName = localStorage.getItem("pendingProjectName");
        const storedColor = localStorage.getItem("pendingProjectColor");
        const storedIcon = localStorage.getItem("pendingProjectIcon");
        if (storedId && storedName) {
          const restored: PendingProject = {
            color: storedColor ?? undefined,
            icon: storedIcon ?? undefined,
            id: storedId,
            name: storedName,
          };
          setPendingProjectState(restored);
          pendingProjectIdRef.current = storedId;
          pendingProjectRef.current = restored;
        }
      } catch {}
    }
    const qp = searchParams.get("projectId");
    if (qp) {
      pendingProjectIdRef.current = qp;
      setPendingProjectState((prev) =>
        prev?.id === qp ? prev : { id: qp, name: qp.slice(0, 8) }
      );
      const url = new URL(window.location.href);
      url.searchParams.delete("projectId");
      window.history.replaceState(
        {},
        "",
        url.pathname +
          (url.search ? `?${url.searchParams.toString()}` : "") +
          url.hash
      );
      try {
        localStorage.setItem("pendingProjectId", qp);
      } catch {}
    } else if (typeof window !== "undefined") {
      const legacy = sessionStorage.getItem("pendingProjectId");
      if (legacy) {
        pendingProjectIdRef.current = legacy;
        setPendingProjectState((prev) =>
          prev?.id === legacy ? prev : { id: legacy, name: legacy.slice(0, 8) }
        );
        sessionStorage.removeItem("pendingProjectId");
        try {
          localStorage.setItem("pendingProjectId", legacy);
        } catch {}
      }
    }

    const promptParam = searchParams.get("prompt");
    if (promptParam) {
      setInput(promptParam);
      const url = new URL(window.location.href);
      url.searchParams.delete("prompt");
      window.history.replaceState(
        {},
        "",
        url.pathname +
          (url.search ? `?${url.searchParams.toString()}` : "") +
          url.hash
      );
    } else if (typeof window !== "undefined") {
      const storedPrompt = sessionStorage.getItem("mai_pending_chat_prompt");
      if (storedPrompt) {
        setInput(storedPrompt);
        sessionStorage.removeItem("mai_pending_chat_prompt");
      }
    }
  }, [searchParams, setInput]);

  const [currentModelId, setCurrentModelId] = useState(
    initialModelId || DEFAULT_CHAT_MODEL
  );
  const currentModelIdRef = useRef(currentModelId);
  const modelDirtyRef = useRef(false);
  const agentDirtyRef = useRef(false);
  const modeChangeSeqRef = useRef(0);
  const [defaultVisibility, setDefaultVisibility] =
    useState<VisibilityType>("private");

  const handleModelChange = useCallback((id: string) => {
    modelDirtyRef.current = true;
    setCurrentModelId(id);
    currentModelIdRef.current = id;
    if (typeof document !== "undefined") {
      document.cookie = `chat-model=${encodeURIComponent(id)}; path=/; max-age=31536000`;
    }
  }, []);

  const [activeAgent, setActiveAgentState] = useState<Agent | null>(null);
  const activeAgentRef = useRef<Agent | null>(null);
  activeAgentRef.current = activeAgent;
  const activeAgentIdRef = useRef<string | null>(initialAgentId ?? null);

  const setActiveAgent = useCallback((agent: Agent | null) => {
    agentDirtyRef.current = true;
    modeChangeSeqRef.current += 1;
    setActiveAgentState(agent);
    activeAgentRef.current = agent;
    activeAgentIdRef.current = agent?.id ?? null;
    if (typeof document !== "undefined") {
      if (agent?.id) {
        document.cookie = `agent-id=${encodeURIComponent(agent.id)}; path=/; max-age=31536000`;
      } else {
        document.cookie = "agent-id=; path=/; max-age=0";
      }
    }
    fetch(`${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/api/user/preferences`, {
      body: JSON.stringify({ defaultAgentId: agent?.id ?? null }),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    }).catch(() => {});
  }, []);

  const clearActiveAgent = useCallback(() => {
    setActiveAgent(null);
  }, [setActiveAgent]);

  const currentModeId = activeAgent?.id ?? null;
  const currentModeIdRef = useRef<string | null>(null);
  currentModeIdRef.current = currentModeId;
  const handleModeChange = useCallback(
    (id: string | null) => {
      agentDirtyRef.current = true;
      if (!id) {
        clearActiveAgent();
        return;
      }
      // BUG-29 : séquence anti-race pour les bascules rapides A -> B.
      const seq = ++modeChangeSeqRef.current;
      fetch(`${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/api/agents/${id}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (seq !== modeChangeSeqRef.current) return;
          if (data) {
            setActiveAgentState(data as Agent);
            activeAgentRef.current = data as Agent;
            activeAgentIdRef.current = (data as Agent).id ?? null;
            if (typeof document !== "undefined" && (data as Agent).id) {
              document.cookie = `agent-id=${encodeURIComponent((data as Agent).id)}; path=/; max-age=31536000`;
            }
            fetch(
              `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/api/user/preferences`,
              {
                body: JSON.stringify({
                  defaultAgentId: (data as Agent).id ?? null,
                }),
                headers: { "Content-Type": "application/json" },
                method: "POST",
              }
            ).catch(() => {});
          }
        })
        .catch(() => {});
    },
    [clearActiveAgent]
  );

  useEffect(() => {
    if (typeof document !== "undefined") {
      let cancelled = false;
      const cookieModel = document.cookie
        .split("; ")
        .find((row) => row.startsWith("chat-model="))
        ?.split("=")[1];
      const hasCookieModel = Boolean(cookieModel);
      if (cookieModel && !modelDirtyRef.current) {
        const decoded = decodeURIComponent(cookieModel);
        setCurrentModelId(decoded);
        currentModelIdRef.current = decoded;
      }
      const cookieAgent = document.cookie
        .split("; ")
        .find((row) => row.startsWith("agent-id="))
        ?.split("=")[1];
      if (cookieAgent) {
        const decodedAgent = decodeURIComponent(cookieAgent);
        if (decodedAgent) {
          fetch(
            `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/api/agents/${decodedAgent}`
          )
            .then((r) => (r.ok ? r.json() : null))
            .then((data) => {
              // BUG-29 : ne jamais écraser un choix manuel effectué pendant le chargement.
              if (cancelled || agentDirtyRef.current) return;
              if (data?.id) {
                setActiveAgentState(data as Agent);
                activeAgentRef.current = data as Agent;
                activeAgentIdRef.current = data.id;
              }
            })
            .catch(() => {});
        }
      }
      fetch(`${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/api/user/preferences`)
        .then((r) => r.json())
        .then((data) => {
          if (cancelled) return;
          if (
            !modelDirtyRef.current &&
            !hasCookieModel &&
            data?.defaultChatModel &&
            typeof data.defaultChatModel === "string" &&
            !activeAgentIdRef.current
          ) {
            setCurrentModelId(data.defaultChatModel);
            currentModelIdRef.current = data.defaultChatModel;
          }
          if (
            data?.defaultChatVisibility === "public" ||
            data?.defaultChatVisibility === "private"
          ) {
            setDefaultVisibility(data.defaultChatVisibility);
          }
          if (
            !agentDirtyRef.current &&
            data?.defaultAgentId &&
            data.defaultAgentId !== activeAgentIdRef.current
          ) {
            fetch(
              `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/api/agents/${data.defaultAgentId}`
            )
              .then((r2) => (r2.ok ? r2.json() : null))
              .then((ag) => {
                if (cancelled || agentDirtyRef.current) return;
                if (ag?.id) {
                  setActiveAgentState(ag as Agent);
                  activeAgentRef.current = ag as Agent;
                  activeAgentIdRef.current = ag.id;
                  document.cookie = `agent-id=${encodeURIComponent(ag.id)}; path=/; max-age=31536000`;
                }
              })
              .catch(() => {});
          }
        })
        .catch(() => {});
      return () => {
        cancelled = true;
      };
    }
  }, []);

  return {
    activeAgent,
    activeAgentIdRef,
    activeSkill,
    activeSkillIdRef,
    clearActiveAgent,
    clearActiveSkill,
    clearPendingCommand,
    clearPendingProject,
    clearPendingTools,
    clearSkillParamValues,
    currentModeId,
    currentModeIdRef,
    currentModelId,
    currentModelIdRef,
    defaultVisibility,
    handleModeChange,
    handleModelChange,
    isGhostMode,
    isGhostModeRef,
    pendingCommand,
    pendingCommandRef,
    pendingProject,
    pendingProjectIdRef,
    pendingProjectRef,
    pendingTools,
    pendingToolsRef,
    setActiveAgent,
    setActiveSkill,
    setCurrentModelId,
    setIsGhostMode,
    setPendingCommand,
    setPendingProject,
    setPendingTools,
    setSkillParamValues,
    skillParamValues,
    skillParamValuesRef,
    toggleGhostMode,
    togglePendingTool,
  };
}
