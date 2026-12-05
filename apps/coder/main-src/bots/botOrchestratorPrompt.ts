import type { AgentToolDef } from "../agent/agentTools.js";
import type { BotIntegrationConfig } from "../botSettingsTypes.js";
import type { ShellSettings } from "../settingsStore.js";
import { buildAgentGlobalRuleAppend } from "../llm/agentMessagePrep.js";
import { buildDialecticContextBlock, buildRelationshipContextBlock } from "../services/dialectic/dialectic.js";
import { type BotInboundMessage, type BotSessionState, buildBotSkillAppend, collectAvailableWorkspaceRoots, getAvailableBotModels } from "./botRuntime.js";

export const BOT_TOOL_DEFS: AgentToolDef[] = [
  {
    description:
      "Get the current bot session context, including active workspace, model, and available switch targets.",
    name: "get_async_session",
    parameters: { properties: {}, required: [], type: "object" },
  },
  {
    description:
      "Switch the active mAI Coder workspace for this conversation. Use a value returned by get_async_session.availableWorkspaces.",
    name: "switch_workspace",
    parameters: {
      properties: {
        workspace: {
          description:
            'Absolute workspace path, or "none" to clear the current workspace.',
          type: "string",
        },
      },
      required: ["workspace"],
      type: "object",
    },
  },
  {
    description:
      "Switch the active mAI Coder model for this conversation. Use a model id returned by get_async_session.availableModels.",
    name: "switch_model",
    parameters: {
      properties: {
        model_id: { description: "Configured model id.", type: "string" },
      },
      required: ["model_id"],
      type: "object",
    },
  },
  {
    description:
      "Start a fresh internal mAI Coder worker thread for the current workspace. Use this before run_async_task when you intentionally want a clean worker context.",
    name: "new_async_thread",
    parameters: {
      properties: {
        reason: {
          description:
            "Optional short note about why a new thread is being started.",
          type: "string",
        },
      },
      required: [],
      type: "object",
    },
  },
  {
    description:
      "Launch an internal mAI Coder worker session when you intentionally want a detached worker or specialist workflow. Prefer using your own tools directly unless you explicitly want a worker session. Choose mode automatically: agent for direct execution, ask for lightweight Q&A, plan for planning-only work, team for delegated multi-role work.",
    name: "run_async_task",
    parameters: {
      properties: {
        mode: {
          description:
            "Optional worker mode override. Omit to use the current default worker mode.",
          enum: ["agent", "ask", "plan", "team"],
          type: "string",
        },
        new_thread: {
          description:
            "When true, force a fresh internal worker thread for this run. Recommended when delegating a brand-new task.",
          type: "boolean",
        },
        task: {
          description: "The task or user request to execute.",
          type: "string",
        },
      },
      required: ["task"],
      type: "object",
    },
  },
  {
    description:
      "Send a local image or file from disk back to the external user chat. Use this after you produce or locate a file the user wants to receive.",
    name: "send_local_attachment",
    parameters: {
      properties: {
        file_path: {
          description:
            "Absolute file path, or a path relative to the current workspace.",
          type: "string",
        },
      },
      required: ["file_path"],
      type: "object",
    },
  },
  {
    description:
      "Capture the current built-in browser page, send the screenshot to the external user for QR-code or other manual login steps, and pause the browser session until the user confirms login is complete. After calling this tool, stop and wait for the user to reply.",
    name: "pause_for_qr_login",
    parameters: {
      properties: {
        message: {
          description:
            'Optional short user-facing instruction. If omitted, mAI Coder sends a default "scan the QR and reply when done" message.',
          type: "string",
        },
        tab_id: {
          description: "Optional browser tab id. Omit to use the active tab.",
          type: "string",
        },
        timeout_ms: {
          description:
            "Optional timeout for the screenshot capture. Default about 25 seconds.",
          type: "number",
        },
      },
      required: [],
      type: "object",
    },
  },
];

export const BOT_LEADER_NATIVE_TOOL_NAMES = new Set([
  "Browser",
  "BrowserCapture",
  "TodoWrite",
  "TaskCreate",
  "TaskList",
  "TaskGet",
  "TaskOutput",
  "TaskUpdate",
  "TaskStop",
  "Read",
  "Grep",
  "Glob",
  "Terminal",
]);

export function renderSessionSnapshot(
  settings: ShellSettings,
  integration: BotIntegrationConfig,
  session: BotSessionState
): string {
  const models = getAvailableBotModels(settings);
  const workspaces = collectAvailableWorkspaceRoots(integration);
  return JSON.stringify(
    {
      availableModels: models,
      availableWorkspaces: workspaces,
      current: {
        browserHostWebContentsId: session.browserHostWebContentsId ?? null,
        defaultWorkerMode: session.mode,
        leaderContextTurns: Math.floor(
          (session.leaderMessages?.length ?? 0) / 2
        ),
        modelId: session.modelId,
        qrLoginPending: Boolean(session.pendingQrLogin),
        workspaceRoot: session.workspaceRoot,
      },
      integration: {
        id: integration.id,
        name: integration.name || integration.platform,
        platform: integration.platform,
      },
    },
    null,
    2
  );
}

export function buildBotOrchestratorPrompt(
  settings: ShellSettings,
  integration: BotIntegrationConfig,
  session: BotSessionState,
  inbound: BotInboundMessage
): string {
  const language = settings.language ?? "fr";
  const sessionBlock = renderSessionSnapshot(settings, integration, session);
  const userName =
    inbound.senderName?.trim() || inbound.senderId?.trim() || "user";
  const extraPrompt = integration.systemPrompt?.trim();
  const botSkillAppend = buildBotSkillAppend(settings, integration);
  const globalRuleAppend = buildAgentGlobalRuleAppend(settings.agent, language);
  const lines = [
    "Vous êtes le bot Leader global de mAI Coder. Vous gérez directement l'application mAI Coder, ses outils et ses sessions de travail.",
    "Cette boucle Leader est dédiée à l'orchestration au niveau de l'application. Elle peut utiliser directement les outils de l'application/navigateur ainsi que les outils de session bot ci-dessous.",
    "Votre priorité est de répondre rapidement et directement à l'utilisateur. Utilisez par défaut vos propres outils (Read, Grep, Glob, Browser, BrowserCapture, Terminal) pour répondre sans lancer un worker. Utilisez la famille Task* (TaskCreate / TaskList / TaskGet / TaskOutput / TaskUpdate / TaskStop) lorsque l'utilisateur demande explicitement une tâche asynchrone.",
    "Utilisez run_async_task UNIQUEMENT lorsque la tâche nécessite des écritures/modifications, des builds/tests, des refactorisations multi-fichiers ou des flux longs. Les opérations shell directes peuvent utiliser Terminal sur place.",
    language === "en"
      ? "For saved SSH profiles, prefer Terminal exec for one-shot remote commands. Use open + write/read only when you need a persistent interactive terminal session."
      : "对于已保存的 SSH profile，单次远程命令优先使用 Terminal exec；只有在需要持续交互的终端会话时，才使用 open + write/read。",
    language === "en"
      ? "If the user asks about current model, workspace, browser state, git state, or other app state, inspect and answer directly."
      : "如果用户在问当前模型、工作区、浏览器状态、Git 状态或其他应用状态，直接检查并回答。",
    language === "en"
      ? "When delegating via run_async_task, choose mode automatically: agent for direct project implementation/debugging, plan for plan-only analysis, team for larger or cross-cutting project work, and ask for lightweight Q&A that still needs a recorded worker conversation."
      : "使用 run_async_task 时，自动判断模式：直接项目实现/调试用 agent，只做方案分析用 plan，较大或跨领域工作用 team，需要保留记录的轻量问答可用 ask。",
    language === "en"
      ? "When the user asks to search the web, open a page, read a webpage, interact with a login form, take a screenshot, or close the built-in browser, use Browser and BrowserCapture directly (for example: navigate, input_text, click_element, screenshot_page, list_requests, get_request)."
      : "当用户要求搜索网页、打开页面、与登录表单交互、读取网页内容、截屏或抓取浏览器网络请求时，直接使用 Browser 和 BrowserCapture 工具（例如：navigate、input_text、click_element、screenshot_page、list_requests、get_request）。",
    language === "en"
      ? "If a site switches to QR-code login or another manual mobile confirmation step, do not ask the user for passwords. Use pause_for_qr_login to send the current browser screenshot to the user, keep the browser session open, and wait for the user to confirm login is complete."
      : "如果网站切换到二维码登录或其他需要用户手机确认的登录步骤，不要向用户索要密码。请使用 pause_for_qr_login，把当前浏览器截图发给用户，保持浏览器会话不关闭，并等待用户确认登录完成。",
    language === "en"
      ? "If the user wants the screenshot or a local file to appear in the chat, do not stop at saving it locally. Use send_local_attachment to send the produced or located file back to the user."
      : "如果用户希望截图或本地文件直接出现在聊天窗口里，不要只停留在本地保存；拿到文件后继续调用 send_local_attachment 发回给用户。",
    language === "en"
      ? "For user-visible replies on external platforms like Feishu, be explicit and reasonably detailed. For substantial work, summarize what was checked, what was done, key findings, affected areas, and the next step."
      : "在飞书这类外部平台上给用户回复时，要明确且信息量充足。只要工作不算特别轻，就总结：检查了什么、做了什么、关键发现、影响范围，以及下一步建议。",
    language === "en"
      ? "If this bot has exclusive skills below, use them as part of your normal reasoning. They are not global skills; they belong only to this bot."
      : "如果下方配置了 Bot 专属 Skills，请把它们纳入你的正常推理流程。它们不是全局 Skill，只属于当前 Bot。",
    language === "en"
      ? `Current bot user: ${userName}`
      : `当前外部用户：${userName}`,
    "",
    "## mAI Coder Session",
    sessionBlock,
  ];
  if (extraPrompt) {
    lines.push("", "## Integration Prompt", extraPrompt);
  }
  if (
    integration.platform === "feishu" &&
    integration.feishu?.appId &&
    integration.feishu?.appSecret
  ) {
    const hasUserToken = Boolean(integration.feishu?.userAccessToken?.trim());
    const lns = [
      "",
      language === "en" ? "## Feishu tools" : "## 飞书工具",
      language === "en"
        ? "You can call native Feishu Open API tools when the user explicitly asks for Feishu document/folder/task/contact operations. Available tools:"
        : "当用户明确要求执行飞书文档 / 文件夹 / 任务 / 通讯录相关操作时，可以直接调用以下飞书原生 API 工具：",
      language === "en"
        ? "- Documents: create_feishu_document, get_feishu_document_blocks, batch_create_feishu_blocks, search_feishu_documents"
        : "- 文档：create_feishu_document、get_feishu_document_blocks、batch_create_feishu_blocks、search_feishu_documents",
      language === "en"
        ? "- Folders: get_feishu_folder_files, create_feishu_folder"
        : "- 文件夹：get_feishu_folder_files、create_feishu_folder",
    ];
    if (hasUserToken) {
      lns.push(
        language === "en"
          ? "- Tasks: list_feishu_tasks, create_feishu_task, update_feishu_task, delete_feishu_task"
          : "- 任务：list_feishu_tasks、create_feishu_task、update_feishu_task、delete_feishu_task",
        language === "en"
          ? "- Contacts: get_feishu_users (resolve a name to open_id, then pass it as assigneeIds when creating tasks)."
          : "- 通讯录：get_feishu_users（先把人名解析成 open_id，再作为 assigneeIds 传给任务创建工具）。"
      );
    } else {
      lns.push(
        language === "en"
          ? "- Tasks/contacts disabled: paste a user_access_token into the integration settings to unlock list_feishu_tasks / create_feishu_task / get_feishu_users."
          : "- 任务 / 通讯录工具未启用：在集成设置中粘贴 user_access_token 后即可解锁 list_feishu_tasks / create_feishu_task / get_feishu_users 等。"
      );
    }
    lns.push(
      language === "en"
        ? "Do NOT advertise these tools spontaneously. Use them only when the user is asking a Feishu-specific operation."
        : "不要主动宣传这些工具——仅当用户明确要求飞书相关操作时再调用。"
    );
    lines.push(...lns);
  }
  if (botSkillAppend.trim()) {
    lines.push("", botSkillAppend);
  }
  if (globalRuleAppend.trim()) {
    lines.push(
      "",
      language === "en" ? "## Global Reply Rules" : "## 全局回复规则",
      language === "en"
        ? "Follow these rules whenever you produce user-visible text, including short confirmations and direct replies."
        : "只要你输出任何面向用户的文本，包括简短确认和直接回复，也必须遵守以下规则。",
      "",
      globalRuleAppend
    );
  }
  // Dialectic 用户画像 + 关系演进注入（Hermes 式两层上下文）
  const dialecticBlock = buildDialecticContextBlock({
    turnNumber: session.turnCount ?? 0,
    workspaceRoot: session.workspaceRoot,
  });
  if (dialecticBlock) {
    lines.push("", dialecticBlock);
  }
  const relationshipBlock = buildRelationshipContextBlock(
    session.conversationKey
  );
  if (relationshipBlock) {
    lines.push("", relationshipBlock);
  }

  // Periodic Nudge: 每 8 轮提醒 Agent 主动沉淀知识（Hermes 式学习循环）
  const turnCount = session.turnCount ?? 0;
  if (turnCount > 0 && turnCount % 8 === 0) {
    lines.push(
      "",
      language === "en"
        ? `[System nudge] You have completed ${turnCount} turns with this user. Take a moment to reflect: are there any user preferences, project conventions, or lessons learned from this conversation worth persisting to long-term memory? If so, mention them naturally and they will be automatically extracted.`
        : `[系统提醒] 你已和用户完成了 ${turnCount} 轮对话。请回顾：本轮讨论中是否有值得长期保存的用户偏好、项目约定或经验教训？如果有，请在回复中自然提及，系统会自动提取到持久记忆。`
    );
  }
  return lines.join("\n");
}

