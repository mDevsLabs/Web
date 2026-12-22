import "server-only";

import { and, eq, inArray } from "drizzle-orm";
import { dbReady } from "@/lib/db/queries/connection";
import { mayComputerSession } from "@/lib/db/schema";
import {
  computerLivePathsForScope,
  MAY_COMPUTER_TERMINAL_BUFFER_MAX_BYTES,
  MAY_COMPUTER_VIEWPORT_HEIGHT,
  MAY_COMPUTER_VIEWPORT_WIDTH,
  type MayComputerActiveSurface,
  type MayComputerDaemonStatus,
  type MayComputerOwnerScope,
} from "@/lib/may/computer/constants";
import {
  getFallbackBrowserDaemonBase64,
  getFallbackDaemonPath,
} from "@/lib/may/computer/daemon-fallback";
import type { InstaboxVmClient } from "@/lib/may/computer/instabox-client";
import { execInUserContainer } from "@/lib/may/computer/sessions";
import { shellQuote } from "@/lib/may/computer/shell";

/**
 * Primitives bas niveau du mode live dans le conteneur utilisateur :
 * - Vérification que l'IA détient toujours le contrôle (`assertAiHasComputerControl`).
 * - Mise à jour légère des métadonnées live dans `MayComputerSession`.
 * - Communication IPC par socket Unix `/tmp/may-live/daemon.sock` avec
 *   `/opt/may-browser/daemon.mjs` (aucun port TCP exposé).
 * - Tampon circulaire terminal éphémère (64 Ko max dans `/tmp/may-live/terminal.log`).
 */

export type DaemonLiveMeta = {
  active?: boolean;
  seq: number;
  site: string | null;
  title: string | null;
  updatedAt: string | null;
  url: string | null;
  viewportHeight: number;
  viewportWidth: number;
};

export type AiControlCheck =
  { ok: true } | { code: "user_control_active"; message: string; ok: false };

export async function assertAiHasComputerControl(
  userId: string,
  sessionId?: string | null,
  ownerScope: MayComputerOwnerScope = "may"
): Promise<AiControlCheck> {
  const db = await dbReady();
  const [row] = await db
    .select({ controlOwner: mayComputerSession.controlOwner })
    .from(mayComputerSession)
    .where(
      sessionId
        ? and(
            eq(mayComputerSession.id, sessionId),
            eq(mayComputerSession.userId, userId)
          )
        : and(
            eq(mayComputerSession.userId, userId),
            eq(mayComputerSession.ownerScope, ownerScope),
            inArray(mayComputerSession.status, ["queued", "starting", "active"])
          )
    )
    .limit(1);

  if (row?.controlOwner === "user") {
    return {
      code: "user_control_active",
      message:
        "L'utilisateur a pris le contrôle de la machine virtuelle. Mets tes actions sur la VM en pause et attends qu'il clique sur « Rendre la main à l'IA ».",
      ok: false,
    };
  }
  return { ok: true };
}

export async function updateSessionLiveActivity(params: {
  activeSurface?: MayComputerActiveSurface;
  currentActionFr?: string | null;
  currentSite?: string | null;
  currentTitle?: string | null;
  currentUrl?: string | null;
  lastScreenAt?: Date | null;
  sessionId: string;
  userId: string;
  viewportHeight?: number;
  viewportWidth?: number;
}): Promise<void> {
  const db = await dbReady();
  const patch: Partial<typeof mayComputerSession.$inferInsert> = {
    lastActivityAt: new Date(),
    updatedAt: new Date(),
  };
  if (params.activeSurface !== undefined) {
    patch.activeSurface = params.activeSurface;
  }
  if (params.currentActionFr !== undefined) {
    patch.currentActionFr = params.currentActionFr
      ? params.currentActionFr.slice(0, 240)
      : null;
  }
  if (params.currentSite !== undefined) {
    patch.currentSite = params.currentSite
      ? params.currentSite.slice(0, 160)
      : null;
  }
  if (params.currentTitle !== undefined) {
    patch.currentTitle = params.currentTitle
      ? params.currentTitle.slice(0, 240)
      : null;
  }
  if (params.currentUrl !== undefined) {
    patch.currentUrl = params.currentUrl
      ? params.currentUrl.slice(0, 1000)
      : null;
  }
  if (params.lastScreenAt !== undefined) {
    patch.lastScreenAt = params.lastScreenAt;
  }
  if (params.viewportWidth !== undefined) {
    patch.viewportWidth = params.viewportWidth;
  }
  if (params.viewportHeight !== undefined) {
    patch.viewportHeight = params.viewportHeight;
  }

  await db
    .update(mayComputerSession)
    .set(patch)
    .where(
      and(
        eq(mayComputerSession.id, params.sessionId),
        eq(mayComputerSession.userId, params.userId)
      )
    )
    .catch(() => {});
}

/**
 * Démarre le démon navigateur si présent dans l'image Docker (`/opt/may-browser/daemon.mjs`)
 * et envoie une requête JSON sur la socket Unix privée.
 * Retourne `{ available: false }` si l'image en place est encore l'ancienne version sans démon.
 */
export async function sendDaemonCommand(params: {
  client?: InstaboxVmClient;
  ownerScope?: MayComputerOwnerScope;
  payload: Record<string, unknown>;
  signal?: AbortSignal;
  startIfMissing?: boolean;
  timeoutMs?: number;
  userId: string;
}): Promise<
  | { available: true; data: Record<string, unknown> }
  | {
      available: false;
      diagnostic?: string;
      reason: "daemon_missing" | "daemon_start_timeout" | "exec_failed";
    }
> {
  const paths = computerLivePathsForScope(params.ownerScope ?? "may");
  const encoded = Buffer.from(JSON.stringify(params.payload), "utf8").toString(
    "base64"
  );
  const fallbackDaemonPath = getFallbackDaemonPath();
  const fallbackDaemonB64 =
    params.startIfMissing === false ? null : getFallbackBrowserDaemonBase64();
  const resolveDaemonSnippet = fallbackDaemonB64
    ? [
        `DAEMON_BIN="/opt/may-browser/daemon.mjs"`,
        `if [ ! -f "$DAEMON_BIN" ]; then if [ -d /opt/may-browser/node_modules/playwright-core ]; then mkdir -p /tmp/may-live/runtime && chmod 700 /tmp/may-live/runtime && printf %s ${shellQuote(fallbackDaemonB64)} | base64 -d > ${shellQuote(fallbackDaemonPath)} && chmod 600 ${shellQuote(fallbackDaemonPath)} && DAEMON_BIN=${shellQuote(fallbackDaemonPath)}; else echo '{"ok":false,"daemonMissing":true}'; exit 0; fi; fi`,
      ]
    : [
        `DAEMON_BIN="/opt/may-browser/daemon.mjs"`,
        `if [ ! -f "$DAEMON_BIN" ]; then echo '{"ok":false,"daemonMissing":true}'; exit 0; fi`,
      ];

  const startSnippet =
    params.startIfMissing === false
      ? `if [ ! -S ${shellQuote(paths.socketPath)} ]; then echo '{"ok":false,"daemonMissing":true}'; exit 0; fi`
      : [
          ...resolveDaemonSnippet,
          `mkdir -p ${shellQuote(paths.liveDir)} && chmod 700 ${shellQuote(paths.liveDir)}`,
          `if [ ! -S ${shellQuote(paths.socketPath)} ]; then (MAY_LIVE_DIR=${shellQuote(paths.liveDir)} nohup node "$DAEMON_BIN" >${shellQuote(paths.daemonErrPath)} 2>&1 &) ; for i in $(seq 1 60); do [ -S ${shellQuote(paths.socketPath)} ] && break; sleep 0.1; done; fi`,
        ].join(" ; ");

  // Petit client socket Unix inline (aucune dépendance externe, timeout borné).
  const rpcCmd = [
    startSnippet,
    `if [ ! -S ${shellQuote(paths.socketPath)} ]; then ERR=""; if [ -f ${shellQuote(paths.daemonErrPath)} ]; then ERR=$(tail -c 240 ${shellQuote(paths.daemonErrPath)} | tr '\\n\\r"' '   ' 2>/dev/null || true); fi; echo "{\\"ok\\":false,\\"daemonTimeout\\":true,\\"err\\":\\"$ERR\\"}"; exit 0; fi`,
    `printf %s ${shellQuote(encoded)} | base64 -d | node -e 'const fs=require("node:fs"),net=require("node:net");const input=fs.readFileSync(0,"utf8");const s=net.createConnection(${JSON.stringify(paths.socketPath)});s.setTimeout(${Math.max(5000, (params.timeoutMs ?? 45_000) - 2000)});let d="";s.on("connect",()=>s.write(input+"\\n"));s.on("data",c=>d+=c);s.on("end",()=>{process.stdout.write(d.trim()||JSON.stringify({ok:false,error:"Réponse vide du démon."}));});s.on("timeout",()=>{s.destroy();process.stdout.write(JSON.stringify({ok:false,error:"Délai dépassé du démon navigateur."}));});s.on("error",()=>{process.stdout.write(JSON.stringify({ok:false,daemonMissing:true}));});'`,
  ].join(" ; ");

  const res = await execInUserContainer({
    client: params.client,
    cmd: rpcCmd,
    signal: params.signal,
    timeoutMs: params.timeoutMs ?? 45_000,
    userId: params.userId,
  });

  if (res.exitCode !== 0 && !res.stdout.trim()) {
    console.warn(
      `[may-computer] sendDaemonCommand exec_failed (scope=${params.ownerScope ?? "may"}, exit=${res.exitCode})`
    );
    return { available: false, reason: "exec_failed" };
  }

  const lastLine = res.stdout
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .at(-1);
  if (!lastLine) {
    return { available: false, reason: "exec_failed" };
  }

  try {
    const parsed = JSON.parse(lastLine) as Record<string, unknown>;
    if (parsed.daemonMissing === true) {
      return { available: false, reason: "daemon_missing" };
    }
    if (parsed.daemonTimeout === true) {
      const diag =
        typeof parsed.err === "string" && parsed.err.trim()
          ? parsed.err.trim().slice(0, 160)
          : undefined;
      console.warn(
        `[may-computer] daemon_start_timeout (scope=${params.ownerScope ?? "may"})${diag ? ` : ${diag}` : ""}`
      );
      return {
        available: false,
        diagnostic: diag,
        reason: "daemon_start_timeout",
      };
    }
    return { available: true, data: parsed };
  } catch {
    return { available: false, reason: "exec_failed" };
  }
}

export async function readDaemonLiveMeta(params: {
  client?: InstaboxVmClient;
  ownerScope?: MayComputerOwnerScope;
  userId: string;
}): Promise<{
  daemonAvailable: boolean;
  daemonDiagnostic: string | null;
  daemonStatus: MayComputerDaemonStatus;
  hasScreenFile: boolean;
  meta: DaemonLiveMeta | null;
}> {
  const paths = computerLivePathsForScope(params.ownerScope ?? "may");
  const cmd = [
    `if [ -f /opt/may-browser/daemon.mjs ]; then echo "DAEMON=1"; elif [ -d /opt/may-browser/node_modules/playwright-core ]; then echo "DAEMON=FALLBACK"; else echo "DAEMON=0"; fi`,
    `if [ -S ${shellQuote(paths.socketPath)} ]; then echo "SOCK=1"; else echo "SOCK=0"; fi`,
    `if [ -f ${shellQuote(paths.screenPath)} ]; then echo "SCREEN=1"; else echo "SCREEN=0"; fi`,
    `if [ -f ${shellQuote(paths.metaPath)} ]; then echo "META=$(tr -d '\\n' < ${shellQuote(paths.metaPath)})"; else echo "META="; fi`,
    `if [ -f ${shellQuote(paths.daemonErrPath)} ]; then echo "DERR=$(tail -c 160 ${shellQuote(paths.daemonErrPath)} | tr '\\n\\r' '  ' 2>/dev/null || true)"; else echo "DERR="; fi`,
  ].join(" ; ");

  const res = await execInUserContainer({
    client: params.client,
    cmd,
    timeoutMs: 8000,
    userId: params.userId,
  }).catch((err) => {
    console.warn(
      `[may-computer] readDaemonLiveMeta failed (scope=${params.ownerScope ?? "may"}):`,
      err instanceof Error ? err.message : "unknown"
    );
    return null;
  });

  if (res?.exitCode !== 0) {
    return {
      daemonAvailable: false,
      daemonDiagnostic: null,
      daemonStatus: "exec_failed",
      hasScreenFile: false,
      meta: null,
    };
  }

  let daemonAvailable = false;
  let socketPresent = false;
  let hasScreenFile = false;
  let metaRaw = "";
  let daemonErr = "";
  for (const line of res.stdout.split("\n")) {
    if (line.startsWith("DAEMON=")) {
      const value = line.slice(7).trim();
      daemonAvailable =
        value === "1" ||
        (value === "FALLBACK" && getFallbackBrowserDaemonBase64() !== null);
    } else if (line.startsWith("SOCK=")) {
      socketPresent = line.slice(5).trim() === "1";
    } else if (line.startsWith("SCREEN=")) {
      hasScreenFile = line.slice(7).trim() === "1";
    } else if (line.startsWith("META=")) {
      metaRaw = line.slice(5).trim();
    } else if (line.startsWith("DERR=")) {
      daemonErr = line.slice(5).trim();
    }
  }

  const daemonStatus: MayComputerDaemonStatus = daemonAvailable
    ? socketPresent || hasScreenFile
      ? "ready"
      : "starting"
    : hasScreenFile
      ? "ready"
      : "missing";

  if (!metaRaw) {
    return {
      daemonAvailable,
      daemonDiagnostic: daemonErr ? daemonErr.slice(0, 160) : null,
      daemonStatus,
      hasScreenFile,
      meta: null,
    };
  }

  try {
    const parsed = JSON.parse(metaRaw) as Partial<DaemonLiveMeta>;
    return {
      daemonAvailable,
      daemonDiagnostic: daemonErr ? daemonErr.slice(0, 160) : null,
      daemonStatus,
      hasScreenFile,
      meta: {
        active: Boolean(parsed.active),
        seq: typeof parsed.seq === "number" ? parsed.seq : 0,
        site: typeof parsed.site === "string" ? parsed.site : null,
        title: typeof parsed.title === "string" ? parsed.title : null,
        updatedAt:
          typeof parsed.updatedAt === "string" ? parsed.updatedAt : null,
        url: typeof parsed.url === "string" ? parsed.url : null,
        viewportHeight:
          typeof parsed.viewportHeight === "number"
            ? parsed.viewportHeight
            : MAY_COMPUTER_VIEWPORT_HEIGHT,
        viewportWidth:
          typeof parsed.viewportWidth === "number"
            ? parsed.viewportWidth
            : MAY_COMPUTER_VIEWPORT_WIDTH,
      },
    };
  } catch {
    return {
      daemonAvailable,
      daemonDiagnostic: daemonErr ? daemonErr.slice(0, 160) : null,
      daemonStatus,
      hasScreenFile,
      meta: null,
    };
  }
}

export async function readLiveScreenFileBase64(params: {
  client?: InstaboxVmClient;
  maxBytes: number;
  ownerScope?: MayComputerOwnerScope;
  userId: string;
}): Promise<{ base64: string; seq: number } | null> {
  const paths = computerLivePathsForScope(params.ownerScope ?? "may");
  const cmd = [
    `if [ ! -f ${shellQuote(paths.screenPath)} ]; then echo "MISSING"; exit 0; fi`,
    `SIZE=$(wc -c < ${shellQuote(paths.screenPath)} 2>/dev/null || echo 0)`,
    `if [ "$SIZE" -le 0 ] || [ "$SIZE" -gt ${params.maxBytes} ]; then echo "TOO_LARGE"; exit 0; fi`,
    "SEQ=1",
    `if [ -f ${shellQuote(paths.metaPath)} ]; then SEQ=$(node -e 'try{const j=JSON.parse(require("node:fs").readFileSync(${JSON.stringify(paths.metaPath)},"utf8"));console.log(Number(j.seq)||1)}catch{console.log(1)}' 2>/dev/null || echo 1); fi`,
    `echo "SEQ=$SEQ"`,
    `base64 -w 0 ${shellQuote(paths.screenPath)} 2>/dev/null || base64 ${shellQuote(paths.screenPath)} | tr -d '\\n'`,
  ].join(" ; ");

  const res = await execInUserContainer({
    client: params.client,
    cmd,
    timeoutMs: 12_000,
    userId: params.userId,
  }).catch(() => null);

  if (res?.exitCode !== 0) {
    return null;
  }

  const trimmed = res.stdout.trim();
  if (!trimmed || trimmed === "MISSING" || trimmed === "TOO_LARGE") {
    return null;
  }

  const nl = trimmed.indexOf("\n");
  if (nl === -1) {
    return null;
  }
  const header = trimmed.slice(0, nl).trim();
  const base64 = trimmed.slice(nl + 1).replace(/\s+/g, "");
  if (!header.startsWith("SEQ=") || !base64) {
    return null;
  }
  const seq = Number(header.slice(4)) || 1;
  return { base64, seq };
}

/**
 * Ajoute un bloc borné dans le tampon terminal éphémère isolé par canal
 * (rotation circulaire 64 Ko, permissions 0600, jamais persisté en base).
 */
export async function appendLiveTerminalOutput(params: {
  chunk: string;
  client?: InstaboxVmClient;
  label?: string;
  ownerScope?: MayComputerOwnerScope;
  userId: string;
}): Promise<void> {
  const paths = computerLivePathsForScope(params.ownerScope ?? "may");
  const pieces: string[] = [];
  if (params.label) {
    pieces.push(params.label);
  }
  if (params.chunk) {
    pieces.push(params.chunk.slice(0, 16_000));
  }
  const text = pieces.join("\n");
  if (!text.trim()) return;

  const encoded = Buffer.from(`${text}\n`, "utf8").toString("base64");
  const cmd = [
    `mkdir -p ${shellQuote(paths.liveDir)} && chmod 700 ${shellQuote(paths.liveDir)}`,
    `printf %s ${shellQuote(encoded)} | base64 -d >> ${shellQuote(paths.terminalPath)}`,
    `chmod 600 ${shellQuote(paths.terminalPath)} 2>/dev/null || true`,
    `SIZE=$(wc -c < ${shellQuote(paths.terminalPath)} 2>/dev/null || echo 0)`,
    `if [ "$SIZE" -gt ${MAY_COMPUTER_TERMINAL_BUFFER_MAX_BYTES} ]; then tail -c ${MAY_COMPUTER_TERMINAL_BUFFER_MAX_BYTES} ${shellQuote(paths.terminalPath)} > ${shellQuote(`${paths.terminalPath}.tmp`)} && mv ${shellQuote(`${paths.terminalPath}.tmp`)} ${shellQuote(paths.terminalPath)} && chmod 600 ${shellQuote(paths.terminalPath)} 2>/dev/null || true; fi`,
  ].join(" ; ");

  await execInUserContainer({
    client: params.client,
    cmd,
    timeoutMs: 8000,
    userId: params.userId,
  }).catch((err) => {
    console.warn(
      `[may-computer] appendLiveTerminalOutput failed (scope=${params.ownerScope ?? "may"}):`,
      err instanceof Error ? err.message : "unknown"
    );
  });
}

export async function readLiveTerminalBuffer(params: {
  client?: InstaboxVmClient;
  ownerScope?: MayComputerOwnerScope;
  userId: string;
}): Promise<string | null> {
  const paths = computerLivePathsForScope(params.ownerScope ?? "may");
  const cmd = `if [ -f ${shellQuote(paths.terminalPath)} ]; then tail -c ${MAY_COMPUTER_TERMINAL_BUFFER_MAX_BYTES} ${shellQuote(paths.terminalPath)}; fi`;
  const res = await execInUserContainer({
    client: params.client,
    cmd,
    timeoutMs: 8000,
    userId: params.userId,
  }).catch((err) => {
    console.warn(
      `[may-computer] readLiveTerminalBuffer failed (scope=${params.ownerScope ?? "may"}):`,
      err instanceof Error ? err.message : "unknown"
    );
    return null;
  });

  if (res?.exitCode !== 0) {
    return null;
  }
  return res.stdout || "";
}
