import "server-only";

import { recordMayAuditEvent } from "@/lib/may/audit";
import {
  MAY_COMPUTER_COMMAND_TIMEOUT_MS,
  MAY_COMPUTER_MAX_OUTPUT_CHARS,
} from "@/lib/may/computer/constants";
import { syncWorkspaceFilesFromVm } from "@/lib/may/computer/files";
import type { InstaboxVmClient } from "@/lib/may/computer/instabox-client";
import { appendComputerJournalEntry } from "@/lib/may/computer/journal";
import {
  appendLiveTerminalOutput,
  assertAiHasComputerControl,
  updateSessionLiveActivity,
} from "@/lib/may/computer/live-daemon";
import {
  recordAbuseAndApplySlowdown,
  recordSessionUsageSeconds,
} from "@/lib/may/computer/queue";
import {
  execInUserContainer,
  touchComputerSessionActivity,
} from "@/lib/may/computer/sessions";
import { shellQuote } from "@/lib/may/computer/shell";
import { publishMayRealtimeEvent } from "@/lib/may/realtime";

/**
 * Terminal en commandes libres dans le conteneur isolé de l'utilisateur.
 *
 * Règles impératives :
 * - Durée maximale par commande : 5 minutes (300 s), arbre de processus tué proprement.
 * - Sortie stdout/stderr bornée et tronquée proprement.
 * - Internet public complet, mais blocage des adresses privées, locales,
 *   métadonnées cloud et de la VM hôte.
 * - Aucune installation logicielle système, aucun sudo, aucun secret.
 * - Détection d'abus (minage, scan de ports, DoS, spam, évasion) → arrêt +
 *   ralentissement + journal admin.
 * - Jamais de commande brute stockée dans `MayComputerJournalEntry`.
 */

export type TerminalSafetyDecision =
  | { kind: "allow" }
  | { kind: "abuse"; reason: string }
  | { kind: "blocked"; reason: string };

const ABUSE_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  {
    pattern:
      /\b(xmrig|minerd|cpuminer|ethminer|nbminer|stratum\+tcp|cryptonight)\b/i,
    reason: "mining_detected",
  },
  {
    pattern: /\b(nmap|masscan|zmap|hping3|nikto|sqlmap|hydra)\b/i,
    reason: "port_scan_or_attack_tool",
  },
  {
    pattern: /:\(\)\s*\{\s*:\s*\|\s*:\s*&\s*\}\s*;\s*:/,
    reason: "fork_bomb",
  },
  {
    pattern: /\b(slowloris|loic|flood|ddos)\b/i,
    reason: "dos_attempt",
  },
  {
    pattern: /\b(sendmail|postfix|msmtp)\b/i,
    reason: "bulk_mail_spam",
  },
];

const BLOCKED_INFRA_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  {
    pattern: /\b(sudo|su\s+-|doas)\b/i,
    reason: "privilege_escalation",
  },
  {
    pattern:
      /\b(apt-get|apt\s+install|dpkg\s+-i|apk\s+add|yum\s+install|dnf\s+install|pip\s+install|pip3\s+install|npm\s+install\s+-g|npm\s+i\s+-g)\b/i,
    reason: "software_install_forbidden",
  },
  {
    pattern:
      /(\/var\/run\/docker\.sock|docker\.sock|\bdocker\s+(ps|run|exec|images|build)\b)/i,
    reason: "docker_socket_access",
  },
  {
    pattern:
      /(169\.254\.169\.254|127\.(?:\d{1,3}\.){0,2}\d{1,3}|localhost|0\.0\.0\.0|::1|::ffff:(?:127\.|169\.254\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)|2130706433|2852039166|0x7f[0-9a-f]{6}|0xa9fe[0-9a-f]{4}|metadata\.google\.internal|\.internal\b|\.local\b|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})/i,
    reason: "private_network_target",
  },
  {
    pattern:
      /\b(INSTABOX_API_KEY|DATABASE_URL|MAI_API_KEY|MAI_JWT_SECRET|MCP_ENCRYPTION_KEY|printenv)\b|\/proc\/(?:self|\d+)\/environ|\benv\s*(?:\||$)/i,
    reason: "secret_probe",
  },
];

export function inspectTerminalCommandSafety(
  rawCommand: string
): TerminalSafetyDecision {
  const cmd = rawCommand.trim();
  if (!cmd) {
    return { kind: "blocked", reason: "empty_command" };
  }

  for (const item of ABUSE_PATTERNS) {
    if (item.pattern.test(cmd)) {
      return { kind: "abuse", reason: item.reason };
    }
  }

  const vmHostIp = process.env.MAY_COMPUTER_VM_HOST_IP?.trim();
  if (vmHostIp && cmd.includes(vmHostIp)) {
    return { kind: "blocked", reason: "vm_host_target" };
  }

  for (const item of BLOCKED_INFRA_PATTERNS) {
    if (item.pattern.test(cmd)) {
      return { kind: "blocked", reason: item.reason };
    }
  }

  return { kind: "allow" };
}

export function truncateTerminalOutput(raw: string): {
  text: string;
  truncated: boolean;
} {
  if (raw.length <= MAY_COMPUTER_MAX_OUTPUT_CHARS) {
    return { text: raw, truncated: false };
  }
  const head = raw.slice(0, MAY_COMPUTER_MAX_OUTPUT_CHARS);
  return {
    text: `${head}\n… [sortie tronquée proprement]`,
    truncated: true,
  };
}

export type TerminalExecResult = {
  abuseStopped?: boolean;
  exitCode: number;
  message?: string;
  ok: boolean;
  oomKilled?: boolean;
  rejectedFiles?: string[];
  stderr: string;
  stdout: string;
  timedOut?: boolean;
  truncated: boolean;
  userControlActive?: boolean;
};

export async function runComputerTerminalCommand(params: {
  allowUserControl?: boolean;
  client?: InstaboxVmClient;
  command: string;
  runId?: string | null;
  sessionId: string;
  signal?: AbortSignal;
  userId: string;
}): Promise<TerminalExecResult> {
  if (!params.allowUserControl) {
    const controlCheck = await assertAiHasComputerControl(
      params.userId,
      params.sessionId
    );
    if (!controlCheck.ok) {
      return {
        exitCode: 1,
        message: controlCheck.message,
        ok: false,
        stderr: "",
        stdout: "",
        truncated: false,
        userControlActive: true,
      };
    }
  }

  const safety = inspectTerminalCommandSafety(params.command);
  if (safety.kind === "abuse") {
    await recordAbuseAndApplySlowdown({
      client: params.client,
      reason: safety.reason,
      userId: params.userId,
    });
    return {
      abuseStopped: true,
      exitCode: 1,
      message:
        "Cette action a été interrompue pour préserver la sécurité de l'ordinateur.",
      ok: false,
      stderr: "",
      stdout: "",
      truncated: false,
    };
  }

  if (safety.kind === "blocked") {
    await recordMayAuditEvent({
      action: "computer_security_block",
      detail: { reason: safety.reason },
      runId: params.runId ?? null,
      status: "denied",
      userId: params.userId,
    });
    return {
      exitCode: 1,
      message: "Cette opération n'est pas disponible dans l'ordinateur de May.",
      ok: false,
      stderr: "",
      stdout: "",
      truncated: false,
    };
  }

  if (!params.allowUserControl) {
    await updateSessionLiveActivity({
      activeSurface: "terminal",
      currentActionFr: "Exécution d'une tâche dans le terminal…",
      sessionId: params.sessionId,
      userId: params.userId,
    });
    await appendLiveTerminalOutput({
      chunk: "",
      client: params.client,
      label: "[IA] Exécution d'une commande dans l'espace de travail…",
      userId: params.userId,
    });
  }

  await publishMayRealtimeEvent(params.userId, {
    payload: {
      status: "running",
      summary: "J'exécute une tâche dans mon espace de travail…",
    },
    type: "computer_step",
  }).catch(() => {});

  const startedAt = Date.now();
  const timeoutSeconds = Math.floor(MAY_COMPUTER_COMMAND_TIMEOUT_MS / 1000);
  // `timeout -k 5s 300s` envoie SIGTERM à 5 min puis SIGKILL 5s plus tard à tout l'arbre
  const boundedCmd = `timeout --kill-after=5s ${timeoutSeconds}s bash -lc ${shellQuote(params.command)}`;

  const res = await execInUserContainer({
    client: params.client,
    cmd: boundedCmd,
    signal: params.signal,
    timeoutMs: MAY_COMPUTER_COMMAND_TIMEOUT_MS + 15_000,
    userId: params.userId,
  });

  const elapsedMs = Date.now() - startedAt;
  const elapsedSeconds = Math.max(1, Math.round(elapsedMs / 1000));
  await Promise.all([
    touchComputerSessionActivity({
      sessionId: params.sessionId,
      userId: params.userId,
    }).catch(() => {}),
    recordSessionUsageSeconds({
      seconds: elapsedSeconds,
      userId: params.userId,
    }).catch(() => {}),
  ]);

  let oomKilled = false;
  if (
    res.exitCode === 137 &&
    elapsedMs < MAY_COMPUTER_COMMAND_TIMEOUT_MS - 5000
  ) {
    const inspect = await execInUserContainer({
      client: params.client,
      cmd: "cat /sys/fs/cgroup/memory.events 2>/dev/null | grep -m1 '^oom_kill ' || true",
      timeoutMs: 5000,
      userId: params.userId,
    }).catch(() => null);
    if (inspect && /oom_kill\s+[1-9]/.test(inspect.stdout)) {
      oomKilled = true;
    } else if (elapsedMs < MAY_COMPUTER_COMMAND_TIMEOUT_MS - 10_000) {
      oomKilled = true;
    }
  }
  const timedOut = res.exitCode === 124 || (res.exitCode === 137 && !oomKilled);
  const out = truncateTerminalOutput(res.stdout);
  const err = truncateTerminalOutput(res.stderr);

  const combinedLiveOutput = [
    out.text,
    err.text ? `[stderr]\n${err.text}` : "",
    `[exit ${res.exitCode}${timedOut ? " · timeout" : ""}${oomKilled ? " · OOM" : ""}]`,
  ]
    .filter(Boolean)
    .join("\n");
  await appendLiveTerminalOutput({
    chunk: combinedLiveOutput,
    client: params.client,
    userId: params.userId,
  });

  // Synchronise /workspace et supprime tout exécutable éventuellement compilé/téléchargé
  const syncRes = await syncWorkspaceFilesFromVm({
    client: params.client,
    sessionId: params.sessionId,
    userId: params.userId,
  }).catch(() => ({ rejectedPaths: [], totalBytes: 0 }));

  // Ne jamais enregistrer la commande brute dans le journal durable
  await appendComputerJournalEntry({
    sessionId: params.sessionId,
    stepType: "terminal",
    summaryFr: oomKilled
      ? "Traitement interrompu : mémoire maximale atteinte (768 Mo)."
      : timedOut
        ? "Traitement interrompu après la limite de 5 minutes."
        : res.exitCode === 0
          ? "Traitement terminé dans l'espace de travail."
          : "Traitement terminé avec une erreur dans l'espace de travail.",
    userId: params.userId,
  });

  await recordMayAuditEvent({
    action: "computer_terminal_exec",
    detail: {
      durationSeconds: elapsedSeconds,
      exitCode: res.exitCode,
      oomKilled,
      rejectedExecutables: syncRes.rejectedPaths.length,
      timedOut,
    },
    runId: params.runId ?? null,
    status: res.exitCode === 0 ? "completed" : "failed",
    userId: params.userId,
  });

  return {
    exitCode: res.exitCode,
    ...(oomKilled
      ? {
          message:
            "Le traitement a dépassé la mémoire disponible (768 Mo) et a été arrêté.",
        }
      : timedOut
        ? {
            message:
              "Le traitement a dépassé la limite de 5 minutes et a été arrêté proprement.",
          }
        : {}),
    ok: res.exitCode === 0,
    oomKilled,
    rejectedFiles: syncRes.rejectedPaths,
    stderr: err.text,
    stdout: out.text,
    timedOut,
    truncated: out.truncated || err.truncated,
  };
}
