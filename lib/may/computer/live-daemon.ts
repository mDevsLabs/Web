import "server-only";

import { and, eq, inArray } from "drizzle-orm";
import { dbReady } from "@/lib/db/queries/connection";
import { mayComputerSession } from "@/lib/db/schema";
import {
  MAY_COMPUTER_LIVE_DIR,
  MAY_COMPUTER_LIVE_META_PATH,
  MAY_COMPUTER_LIVE_SCREEN_PATH,
  MAY_COMPUTER_LIVE_SOCKET_PATH,
  MAY_COMPUTER_LIVE_TERMINAL_PATH,
  MAY_COMPUTER_TERMINAL_BUFFER_MAX_BYTES,
  MAY_COMPUTER_VIEWPORT_HEIGHT,
  MAY_COMPUTER_VIEWPORT_WIDTH,
  type MayComputerActiveSurface,
} from "@/lib/may/computer/constants";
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
  sessionId?: string | null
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
  payload: Record<string, unknown>;
  signal?: AbortSignal;
  startIfMissing?: boolean;
  timeoutMs?: number;
  userId: string;
}): Promise<
  | { available: true; data: Record<string, unknown> }
  | { available: false; reason: "daemon_missing" | "exec_failed" }
> {
  const encoded = Buffer.from(JSON.stringify(params.payload), "utf8").toString(
    "base64"
  );
  const startSnippet =
    params.startIfMissing === false
      ? `if [ ! -S ${shellQuote(MAY_COMPUTER_LIVE_SOCKET_PATH)} ]; then echo '{"ok":false,"daemonMissing":true}'; exit 0; fi`
      : [
          `if [ ! -f /opt/may-browser/daemon.mjs ]; then echo '{"ok":false,"daemonMissing":true}'; exit 0; fi`,
          `mkdir -p ${shellQuote(MAY_COMPUTER_LIVE_DIR)} && chmod 700 ${shellQuote(MAY_COMPUTER_LIVE_DIR)}`,
          `if [ ! -S ${shellQuote(MAY_COMPUTER_LIVE_SOCKET_PATH)} ]; then (nohup node /opt/may-browser/daemon.mjs >/dev/null 2>&1 &) ; for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do [ -S ${shellQuote(MAY_COMPUTER_LIVE_SOCKET_PATH)} ] && break; sleep 0.1; done; fi`,
        ].join(" ; ");

  // Petit client socket Unix inline (aucune dépendance externe, timeout borné).
  const rpcCmd = [
    startSnippet,
    `if [ ! -S ${shellQuote(MAY_COMPUTER_LIVE_SOCKET_PATH)} ]; then echo '{"ok":false,"daemonMissing":true}'; exit 0; fi`,
    `printf %s ${shellQuote(encoded)} | base64 -d | node -e 'const fs=require("node:fs"),net=require("node:net");const input=fs.readFileSync(0,"utf8");const s=net.createConnection(${JSON.stringify(MAY_COMPUTER_LIVE_SOCKET_PATH)});s.setTimeout(${Math.max(5000, (params.timeoutMs ?? 45_000) - 2000)});let d="";s.on("connect",()=>s.write(input+"\\n"));s.on("data",c=>d+=c);s.on("end",()=>{process.stdout.write(d.trim()||JSON.stringify({ok:false,error:"Réponse vide du démon."}));});s.on("timeout",()=>{s.destroy();process.stdout.write(JSON.stringify({ok:false,error:"Délai dépassé du démon navigateur."}));});s.on("error",()=>{process.stdout.write(JSON.stringify({ok:false,daemonMissing:true}));});'`,
  ].join(" ; ");

  const res = await execInUserContainer({
    client: params.client,
    cmd: rpcCmd,
    signal: params.signal,
    timeoutMs: params.timeoutMs ?? 45_000,
    userId: params.userId,
  });

  if (res.exitCode !== 0 && !res.stdout.trim()) {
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
    return { available: true, data: parsed };
  } catch {
    return { available: false, reason: "exec_failed" };
  }
}

export async function readDaemonLiveMeta(params: {
  client?: InstaboxVmClient;
  userId: string;
}): Promise<{ daemonAvailable: boolean; meta: DaemonLiveMeta | null }> {
  const cmd = [
    `if [ -f /opt/may-browser/daemon.mjs ]; then echo "DAEMON=1"; else echo "DAEMON=0"; fi`,
    `if [ -f ${shellQuote(MAY_COMPUTER_LIVE_META_PATH)} ]; then echo "META=$(tr -d '\\n' < ${shellQuote(MAY_COMPUTER_LIVE_META_PATH)})"; else echo "META="; fi`,
  ].join(" ; ");

  const res = await execInUserContainer({
    client: params.client,
    cmd,
    timeoutMs: 8000,
    userId: params.userId,
  }).catch(() => null);

  if (res?.exitCode !== 0) {
    return { daemonAvailable: false, meta: null };
  }

  let daemonAvailable = false;
  let metaRaw = "";
  for (const line of res.stdout.split("\n")) {
    if (line.startsWith("DAEMON=")) {
      daemonAvailable = line.slice(7).trim() === "1";
    } else if (line.startsWith("META=")) {
      metaRaw = line.slice(5).trim();
    }
  }

  if (!metaRaw) {
    return { daemonAvailable, meta: null };
  }

  try {
    const parsed = JSON.parse(metaRaw) as Partial<DaemonLiveMeta>;
    return {
      daemonAvailable,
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
    return { daemonAvailable, meta: null };
  }
}

export async function readLiveScreenFileBase64(params: {
  client?: InstaboxVmClient;
  maxBytes: number;
  userId: string;
}): Promise<{ base64: string; seq: number } | null> {
  const cmd = [
    `if [ ! -f ${shellQuote(MAY_COMPUTER_LIVE_SCREEN_PATH)} ]; then echo "MISSING"; exit 0; fi`,
    `SIZE=$(wc -c < ${shellQuote(MAY_COMPUTER_LIVE_SCREEN_PATH)} 2>/dev/null || echo 0)`,
    `if [ "$SIZE" -le 0 ] || [ "$SIZE" -gt ${params.maxBytes} ]; then echo "TOO_LARGE"; exit 0; fi`,
    "SEQ=0",
    `if [ -f ${shellQuote(MAY_COMPUTER_LIVE_META_PATH)} ]; then SEQ=$(node -e 'try{const j=JSON.parse(require("node:fs").readFileSync(${JSON.stringify(MAY_COMPUTER_LIVE_META_PATH)},"utf8"));console.log(Number(j.seq)||0)}catch{console.log(0)}' 2>/dev/null || echo 0); fi`,
    `echo "SEQ=$SEQ"`,
    `base64 -w 0 ${shellQuote(MAY_COMPUTER_LIVE_SCREEN_PATH)} 2>/dev/null || base64 ${shellQuote(MAY_COMPUTER_LIVE_SCREEN_PATH)} | tr -d '\\n'`,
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
  const seq = Number(header.slice(4)) || 0;
  return { base64, seq };
}

/**
 * Ajoute un bloc borné dans le tampon terminal éphémère `/tmp/may-live/terminal.log`
 * (rotation circulaire 64 Ko, permissions 0600, jamais persisté en base).
 */
export async function appendLiveTerminalOutput(params: {
  chunk: string;
  client?: InstaboxVmClient;
  label?: string;
  userId: string;
}): Promise<void> {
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
    `mkdir -p ${shellQuote(MAY_COMPUTER_LIVE_DIR)} && chmod 700 ${shellQuote(MAY_COMPUTER_LIVE_DIR)}`,
    `printf %s ${shellQuote(encoded)} | base64 -d >> ${shellQuote(MAY_COMPUTER_LIVE_TERMINAL_PATH)}`,
    `chmod 600 ${shellQuote(MAY_COMPUTER_LIVE_TERMINAL_PATH)} 2>/dev/null || true`,
    `SIZE=$(wc -c < ${shellQuote(MAY_COMPUTER_LIVE_TERMINAL_PATH)} 2>/dev/null || echo 0)`,
    `if [ "$SIZE" -gt ${MAY_COMPUTER_TERMINAL_BUFFER_MAX_BYTES} ]; then tail -c ${MAY_COMPUTER_TERMINAL_BUFFER_MAX_BYTES} ${shellQuote(MAY_COMPUTER_LIVE_TERMINAL_PATH)} > ${shellQuote(`${MAY_COMPUTER_LIVE_TERMINAL_PATH}.tmp`)} && mv ${shellQuote(`${MAY_COMPUTER_LIVE_TERMINAL_PATH}.tmp`)} ${shellQuote(MAY_COMPUTER_LIVE_TERMINAL_PATH)} && chmod 600 ${shellQuote(MAY_COMPUTER_LIVE_TERMINAL_PATH)} 2>/dev/null || true; fi`,
  ].join(" ; ");

  await execInUserContainer({
    client: params.client,
    cmd,
    timeoutMs: 8000,
    userId: params.userId,
  }).catch(() => {});
}

export async function readLiveTerminalBuffer(params: {
  client?: InstaboxVmClient;
  userId: string;
}): Promise<string | null> {
  const cmd = `if [ -f ${shellQuote(MAY_COMPUTER_LIVE_TERMINAL_PATH)} ]; then tail -c ${MAY_COMPUTER_TERMINAL_BUFFER_MAX_BYTES} ${shellQuote(MAY_COMPUTER_LIVE_TERMINAL_PATH)}; fi`;
  const res = await execInUserContainer({
    client: params.client,
    cmd,
    timeoutMs: 8000,
    userId: params.userId,
  }).catch(() => null);

  if (res?.exitCode !== 0) {
    return null;
  }
  return res.stdout || "";
}
