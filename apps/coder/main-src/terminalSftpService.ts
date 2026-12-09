import { randomUUID } from "node:crypto";
import {
  existsSync,
  type FSWatcher,
  promises as fs,
  mkdirSync,
  readFileSync,
  watch,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { shell, type WebContents } from "electron";
import SftpClient from "ssh2-sftp-client";
import { getTerminalProfilePassword } from "./terminalProfileSecrets.js";

/**
 * Noms d'algorithmes exposés par `ssh2`.
 *
 * `ssh2` n'est PAS une dépendance directe de l'application : il arrive avec
 * `ssh2-sftp-client`. Sous un gestionnaire de paquets strict (pnpm), ce
 * sous-chemin interne n'est donc pas résolu depuis la racine du paquet — et
 * un `require` en tête de module faisait alors échouer TOUT le fichier, donc
 * l'enregistrement du registre IPC complet (les tests de fumée IPC
 * échouaient sur un `Cannot find module`).
 *
 * On charge donc la table de façon TOLÉRANTE. Sans elle, la validation des
 * algorithmes demandés par l'utilisateur est simplement désactivée : ssh2
 * reste seul juge de ce qu'il accepte, et une liste vide ne casse aucune
 * connexion.
 */
type Ssh2Constants = {
  SUPPORTED_CIPHER: string[];
  SUPPORTED_COMPRESSION: string[];
  SUPPORTED_KEX: string[];
  SUPPORTED_MAC: string[];
  SUPPORTED_SERVER_HOST_KEY: string[];
};

let ssh2Constants: Ssh2Constants | null = null;
try {
  ssh2Constants = require("ssh2/lib/protocol/constants") as Ssh2Constants;
} catch {
  ssh2Constants = null;
}

export type TerminalSftpProfileSnapshot = {
  id: string;
  name?: string;
  kind: "local" | "ssh";
  sshHost: string;
  sshPort: number;
  sshUser: string;
  sshIdentityFile?: string;
  sshIdentityFiles?: string[];
  sshAuthMode?: string;
  sshProxyCommand?: string;
  sshJumpHost?: string;
  sshReadyTimeout?: number;
  sshKeepAliveInterval?: number;
  sshKeepAliveCountMax?: number;
  sshAlgorithms?: {
    cipher?: string[];
    kex?: string[];
    hmac?: string[];
    serverHostKey?: string[];
    compression?: string[];
  };
};

export type TerminalSftpListEntry = {
  name: string;
  fullPath: string;
  type: string;
  size: number;
  modifyTime: number;
  rights?: {
    user?: string;
    group?: string;
    other?: string;
  };
};

type TerminalSftpConnection = {
  id: string;
  ownerWebContentsId: number;
  workspaceRoot: string | null;
  client: SftpClient;
  profile: TerminalSftpProfileSnapshot;
  editSessionIds: Set<string>;
};

type TerminalSftpEditSession = {
  id: string;
  connectionId: string;
  remotePath: string;
  localPath: string;
  mode: number | null;
  watcher: FSWatcher;
  timer: NodeJS.Timeout | null;
};

const connections = new Map<string, TerminalSftpConnection>();
const editSessions = new Map<string, TerminalSftpEditSession>();
const destroyedSftpHandlersByContents = new WeakMap<WebContents, () => void>();

function normalizeWorkspaceRoot(
  workspaceRoot?: string | null
): string | null {
  if (typeof workspaceRoot !== "string" || !workspaceRoot.trim()) {
    return null;
  }
  return path.resolve(workspaceRoot);
}

function getOwnedConnection(
  connectionId: string,
  ownerWebContentsId: number,
  currentWorkspaceRoot?: string | null
): TerminalSftpConnection {
  if (
    typeof connectionId !== "string" ||
    !connectionId ||
    typeof ownerWebContentsId !== "number" ||
    !Number.isInteger(ownerWebContentsId)
  ) {
    throw new Error("Accès refusé à cette connexion SFTP.");
  }
  const connection = connections.get(connectionId);
  if (!connection) {
    throw new Error("SFTP 连接已断开，请重新打开面板。");
  }
  if (connection.ownerWebContentsId !== ownerWebContentsId) {
    throw new Error("Accès refusé à cette connexion SFTP.");
  }
  if (currentWorkspaceRoot !== undefined) {
    const normalizedCurrent = normalizeWorkspaceRoot(currentWorkspaceRoot);
    if (connection.workspaceRoot !== normalizedCurrent) {
      throw new Error(
        "Cette connexion SFTP n’appartient plus à l’espace de travail actif."
      );
    }
  }
  return connection;
}

export function assertSftpOwnership(
  connectionId: string,
  ownerWebContentsId: number,
  currentWorkspaceRoot?: string | null
): void {
  getOwnedConnection(connectionId, ownerWebContentsId, currentWorkspaceRoot);
}

async function closeConnectionInstance(
  connection: TerminalSftpConnection
): Promise<void> {
  for (const editSessionId of connection.editSessionIds) {
    closeEditSession(editSessionId);
  }
  connections.delete(connection.id);
  await safeEnd(connection.client);
}

export async function revokeTerminalSftpConnectionsForWebContents(
  ownerWebContentsId: number
): Promise<number> {
  if (
    typeof ownerWebContentsId !== "number" ||
    !Number.isInteger(ownerWebContentsId)
  ) {
    return 0;
  }
  const owned = [...connections.values()].filter(
    (connection) => connection.ownerWebContentsId === ownerWebContentsId
  );
  await Promise.all(owned.map((connection) => closeConnectionInstance(connection)));
  return owned.length;
}

function registerSftpOwnerCleanup(contents: WebContents): void {
  if (destroyedSftpHandlersByContents.has(contents)) {
    return;
  }
  const cleanup = () => {
    void revokeTerminalSftpConnectionsForWebContents(contents.id);
    destroyedSftpHandlersByContents.delete(contents);
  };
  destroyedSftpHandlersByContents.set(contents, cleanup);
  if (typeof contents.once === "function") {
    contents.once("destroyed", cleanup);
  }
}
/**
 * Table des algorithmes acceptés, ou `null` si `ssh2` ne peut pas être lu.
 * Un ensemble vide signifierait « aucun algorithme autorisé» : c'est
 * exactement le contraire de ce qu'on veut, d'où le `null` explicite.
 */
const SUPPORTED_SFTP_ALGORITHMS: {
  cipher: Set<string>;
  compression: Set<string>;
  hmac: Set<string>;
  kex: Set<string>;
  serverHostKey: Set<string>;
} | null = ssh2Constants
  ? {
      cipher: new Set<string>(ssh2Constants.SUPPORTED_CIPHER),
      compression: new Set<string>(ssh2Constants.SUPPORTED_COMPRESSION),
      hmac: new Set<string>(ssh2Constants.SUPPORTED_MAC),
      kex: new Set<string>(ssh2Constants.SUPPORTED_KEX),
      serverHostKey: new Set<string>(ssh2Constants.SUPPORTED_SERVER_HOST_KEY),
    }
  : null;

export async function openTerminalSftpConnection(
  profile: TerminalSftpProfileSnapshot,
  options?: {
    passwordOverride?: string | null;
    ownerWebContentsId?: number;
    ownerWebContents?: WebContents;
    workspaceRoot?: string | null;
  }
): Promise<
  | { ok: true; connectionId: string; initialPath: string }
  | {
      ok: false;
      error: string;
      authRequired?: { kind: "password" | "passphrase"; prompt: string };
    }
> {
  const ownerWebContentsId =
    typeof options?.ownerWebContentsId === "number" &&
    Number.isInteger(options.ownerWebContentsId)
      ? options.ownerWebContentsId
      : options?.ownerWebContents &&
          typeof options.ownerWebContents.id === "number" &&
          Number.isInteger(options.ownerWebContents.id)
        ? options.ownerWebContents.id
        : null;
  if (ownerWebContentsId === null) {
    return {
      error: "Identifiant de fenêtre propriétaire requis pour SFTP.",
      ok: false,
    };
  }
  if (options?.ownerWebContents?.isDestroyed?.()) {
    return { error: "La fenêtre propriétaire est fermée.", ok: false };
  }
  if (!profile || profile.kind !== "ssh") {
    return { error: "SFTP 仅支持 SSH 连接。", ok: false };
  }
  if (profile.sshProxyCommand?.trim()) {
    return { error: "当前 SFTP 面板暂不支持 ProxyCommand。", ok: false };
  }
  if (profile.sshJumpHost?.trim()) {
    return { error: "当前 SFTP 面板暂不支持 Jump host。", ok: false };
  }

  const password =
    options?.passwordOverride?.trim() ||
    getTerminalProfilePassword(profile.id) ||
    "";
  const identityFile = resolveIdentityFile(profile);
  const agent = resolveAgentPath();
  const missingAuthState = resolveMissingAuthState(
    profile,
    password,
    identityFile,
    agent
  );
  if (missingAuthState === "missing-public-key") {
    return { error: "当前 SSH 配置没有可用的私钥文件。", ok: false };
  }
  if (missingAuthState === "missing-agent") {
    return {
      error: "当前 SSH 配置需要 SSH agent，但系统没有可用的 agent。",
      ok: false,
    };
  }
  if (missingAuthState) {
    return {
      authRequired: {
        kind: missingAuthState,
        prompt: buildAuthPromptText(missingAuthState, profile),
      },
      error: "需要密码",
      ok: false,
    };
  }

  const client = new SftpClient(
    `async-sftp:${profile.sshUser}@${profile.sshHost}`
  );
  try {
    await client.connect(
      buildConnectionConfig(profile, identityFile, password, agent)
    );
    if (options?.ownerWebContents?.isDestroyed?.()) {
      await safeEnd(client);
      return { error: "La fenêtre propriétaire est fermée.", ok: false };
    }
    const initialPath = normalizeRemotePath(
      (await client.cwd().catch(() => "/")) || "/"
    );
    if (options?.ownerWebContents) {
      registerSftpOwnerCleanup(options.ownerWebContents);
    }
    const connectionId = randomUUID();
    connections.set(connectionId, {
      client,
      editSessionIds: new Set(),
      id: connectionId,
      ownerWebContentsId,
      profile,
      workspaceRoot: normalizeWorkspaceRoot(options?.workspaceRoot),
    });
    return { connectionId, initialPath, ok: true };
  } catch (error) {
    await safeEnd(client);
    const message = error instanceof Error ? error.message : String(error);
    if (isAuthenticationError(message)) {
      const authKind =
        identityFile &&
        (profile.sshAuthMode === "publicKey" || profile.sshAuthMode === "auto")
          ? "passphrase"
          : "password";
      return {
        authRequired: {
          kind: authKind,
          prompt: buildAuthPromptText(authKind, profile),
        },
        error: message,
        ok: false,
      };
    }
    return { error: message, ok: false };
  }
}

export async function closeTerminalSftpConnection(
  connectionId: string,
  ownerWebContentsId: number,
  workspaceRoot?: string | null
): Promise<boolean> {
  const connection = getOwnedConnection(
    connectionId,
    ownerWebContentsId,
    workspaceRoot
  );
  await closeConnectionInstance(connection);
  return true;
}

export async function listTerminalSftpDirectory(
  connectionId: string,
  remotePath: string,
  ownerWebContentsId: number,
  workspaceRoot?: string | null
): Promise<TerminalSftpListEntry[]> {
  const connection = getOwnedConnection(
    connectionId,
    ownerWebContentsId,
    workspaceRoot
  );
  const targetPath = normalizeRemotePath(remotePath);
  const entries = (await connection.client.list(
    targetPath
  )) as unknown as Array<Record<string, unknown>>;
  return entries.map((entry) => mapListEntry(targetPath, entry));
}

export async function statTerminalSftpPath(
  connectionId: string,
  remotePath: string,
  ownerWebContentsId: number,
  workspaceRoot?: string | null
): Promise<TerminalSftpListEntry> {
  const connection = getOwnedConnection(
    connectionId,
    ownerWebContentsId,
    workspaceRoot
  );
  const targetPath = normalizeRemotePath(remotePath);
  const stats = (await connection.client.stat(targetPath)) as unknown as Record<
    string,
    unknown
  >;
  const type = inferStatType(stats);
  return {
    fullPath: targetPath,
    modifyTime: numericOrZero(stats.modifyTime),
    name: basenameRemote(targetPath),
    rights: mapRights(stats),
    size: numericOrZero(stats.size),
    type,
  };
}

export async function resolveTerminalSftpRealPath(
  connectionId: string,
  remotePath: string,
  ownerWebContentsId: number,
  workspaceRoot?: string | null
): Promise<string> {
  const connection = getOwnedConnection(
    connectionId,
    ownerWebContentsId,
    workspaceRoot
  );
  const targetPath = normalizeRemotePath(remotePath);
  const resolved = await connection.client.realPath(targetPath);
  return normalizeRemotePath(resolved || targetPath);
}

export async function createTerminalSftpDirectory(
  connectionId: string,
  remotePath: string,
  ownerWebContentsId: number,
  workspaceRoot?: string | null
): Promise<void> {
  const connection = getOwnedConnection(
    connectionId,
    ownerWebContentsId,
    workspaceRoot
  );
  await connection.client.mkdir(normalizeRemotePath(remotePath), false);
}

export async function deleteTerminalSftpPath(
  connectionId: string,
  remotePath: string,
  recursive = false,
  ownerWebContentsId?: number,
  workspaceRoot?: string | null
): Promise<void> {
  const connection = getOwnedConnection(
    connectionId,
    ownerWebContentsId as number,
    workspaceRoot
  );
  const targetPath = normalizeRemotePath(remotePath);
  const sftp = connection.client as SftpClient & {
    lstat?: (remotePath: string) => Promise<unknown>;
  };
  const rawStats =
    typeof sftp.lstat === "function"
      ? await sftp.lstat(targetPath)
      : await connection.client.stat(targetPath);
  const stats = rawStats as unknown as Record<string, unknown>;
  if (stats.isDirectory) {
    await connection.client.rmdir(targetPath, recursive);
    return;
  }
  await connection.client.delete(targetPath, true);
}

export async function renameTerminalSftpPath(
  connectionId: string,
  fromPath: string,
  toPath: string,
  ownerWebContentsId: number,
  workspaceRoot?: string | null
): Promise<void> {
  const connection = getOwnedConnection(
    connectionId,
    ownerWebContentsId,
    workspaceRoot
  );
  await connection.client.posixRename(
    normalizeRemotePath(fromPath),
    normalizeRemotePath(toPath)
  );
}

export async function uploadTerminalSftpFile(
  connectionId: string,
  localPath: string,
  remotePath: string,
  ownerWebContentsId: number,
  workspaceRoot?: string | null
): Promise<void> {
  const connection = getOwnedConnection(
    connectionId,
    ownerWebContentsId,
    workspaceRoot
  );
  await ensureLocalFile(localPath);
  await connection.client.put(localPath, normalizeRemotePath(remotePath));
}

export async function uploadTerminalSftpDirectory(
  connectionId: string,
  localPath: string,
  remotePath: string,
  ownerWebContentsId: number,
  workspaceRoot?: string | null
): Promise<void> {
  const connection = getOwnedConnection(
    connectionId,
    ownerWebContentsId,
    workspaceRoot
  );
  await ensureLocalDirectory(localPath);
  await connection.client.uploadDir(localPath, normalizeRemotePath(remotePath));
}

export async function downloadTerminalSftpFile(
  connectionId: string,
  remotePath: string,
  localPath: string,
  ownerWebContentsId: number,
  workspaceRoot?: string | null
): Promise<void> {
  const connection = getOwnedConnection(
    connectionId,
    ownerWebContentsId,
    workspaceRoot
  );
  mkdirSync(path.dirname(localPath), { recursive: true });
  await connection.client.get(normalizeRemotePath(remotePath), localPath);
}

export async function downloadTerminalSftpDirectory(
  connectionId: string,
  remotePath: string,
  localPath: string,
  ownerWebContentsId: number,
  workspaceRoot?: string | null
): Promise<void> {
  const connection = getOwnedConnection(
    connectionId,
    ownerWebContentsId,
    workspaceRoot
  );
  mkdirSync(localPath, { recursive: true });
  await connection.client.downloadDir(
    normalizeRemotePath(remotePath),
    localPath
  );
}

export async function startTerminalSftpEditSession(
  connectionId: string,
  remotePath: string,
  mode: number | null | undefined,
  ownerWebContentsId: number,
  workspaceRoot?: string | null
): Promise<{ localPath: string }> {
  getOwnedConnection(connectionId, ownerWebContentsId, workspaceRoot);
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "async-sftp-edit-"));
  const localPath = path.join(tempRoot, basenameRemote(remotePath));
  await downloadTerminalSftpFile(
    connectionId,
    remotePath,
    localPath,
    ownerWebContentsId,
    workspaceRoot
  );
  await shell.openPath(localPath);

  const editSessionId = randomUUID();
  const editSession: TerminalSftpEditSession = {
    connectionId,
    id: editSessionId,
    localPath,
    mode: typeof mode === "number" ? mode : null,
    remotePath: normalizeRemotePath(remotePath),
    timer: null,
    watcher: watch(localPath, () => {
      scheduleEditSessionUpload(editSessionId);
    }),
  };
  editSessions.set(editSessionId, editSession);
  const connection = getOwnedConnection(
    connectionId,
    ownerWebContentsId,
    workspaceRoot
  );
  connection.editSessionIds.add(editSessionId);
  return { localPath };
}

function scheduleEditSessionUpload(editSessionId: string): void {
  const editSession = editSessions.get(editSessionId);
  if (!editSession) {
    return;
  }
  if (editSession.timer) {
    clearTimeout(editSession.timer);
  }
  editSession.timer = setTimeout(async () => {
    const latest = editSessions.get(editSessionId);
    if (!latest) {
      return;
    }
    const connection = connections.get(latest.connectionId);
    if (!connection) {
      return;
    }
    try {
      await uploadTerminalSftpFile(
        latest.connectionId,
        latest.localPath,
        latest.remotePath,
        connection.ownerWebContentsId,
        connection.workspaceRoot
      );
      if (latest.mode != null) {
        await connection.client.chmod(latest.remotePath, latest.mode);
      }
    } catch {
      /* ignore background sync failures */
    }
  }, 700);
}

function closeEditSession(editSessionId: string): void {
  const editSession = editSessions.get(editSessionId);
  if (!editSession) {
    return;
  }
  if (editSession.timer) {
    clearTimeout(editSession.timer);
  }
  try {
    editSession.watcher.close();
  } catch {
    /* ignore */
  }
  editSessions.delete(editSessionId);
  const connection = connections.get(editSession.connectionId);
  connection?.editSessionIds.delete(editSessionId);
}

function resolveIdentityFile(
  profile: TerminalSftpProfileSnapshot
): string | null {
  const files = [
    ...(Array.isArray(profile.sshIdentityFiles)
      ? profile.sshIdentityFiles
      : []),
    profile.sshIdentityFile || "",
  ]
    .map((item) => String(item || "").trim())
    .filter(Boolean);
  for (const file of files) {
    if (existsSync(file)) {
      return file;
    }
  }
  return null;
}

function resolveAgentPath(): string | undefined {
  const value = process.env.SSH_AUTH_SOCK?.trim();
  return value ? value : undefined;
}

function resolveMissingAuthState(
  profile: TerminalSftpProfileSnapshot,
  password: string,
  identityFile: string | null,
  agent: string | undefined
): "password" | "passphrase" | "missing-public-key" | "missing-agent" | null {
  if (password) {
    return null;
  }
  const mode = profile.sshAuthMode || "auto";
  if (mode === "password" || mode === "keyboardInteractive") {
    return "password";
  }
  if (mode === "agent") {
    return agent ? null : "missing-agent";
  }
  if (mode === "publicKey") {
    if (identityFile) {
      return "passphrase";
    }
    return agent ? null : "missing-public-key";
  }
  return !identityFile && !agent ? "password" : null;
}

function buildConnectionConfig(
  profile: TerminalSftpProfileSnapshot,
  identityFile: string | null,
  password: string,
  agent: string | undefined
): Record<string, unknown> {
  const algorithms = buildAlgorithms(profile.sshAlgorithms);
  const mode = profile.sshAuthMode || "auto";
  const config: Record<string, unknown> = {
    host: profile.sshHost.trim(),
    keepaliveCountMax:
      profile.sshKeepAliveCountMax && profile.sshKeepAliveCountMax > 0
        ? profile.sshKeepAliveCountMax
        : 3,
    keepaliveInterval:
      profile.sshKeepAliveInterval && profile.sshKeepAliveInterval > 0
        ? profile.sshKeepAliveInterval * 1000
        : 0,
    port: profile.sshPort > 0 ? profile.sshPort : 22,
    readyTimeout:
      profile.sshReadyTimeout && profile.sshReadyTimeout > 0
        ? profile.sshReadyTimeout
        : 20_000,
    tryKeyboard: mode === "keyboardInteractive" || mode === "auto",
    username: profile.sshUser.trim(),
  };
  if (Object.keys(algorithms).length > 0) {
    config.algorithms = algorithms;
  }
  if ((mode === "agent" || mode === "auto") && agent) {
    config.agent = agent;
  }
  if (identityFile) {
    config.privateKey = readFileSync(identityFile, "utf8");
    if (password) {
      config.passphrase = password;
    }
  }
  if (
    (mode === "password" ||
      mode === "keyboardInteractive" ||
      mode === "auto") &&
    password
  ) {
    config.password = password;
  }
  return config;
}

function buildAlgorithms(
  algorithms: TerminalSftpProfileSnapshot["sshAlgorithms"]
): Record<string, string[]> {
  if (!algorithms) {
    return {};
  }
  const next: Record<string, string[]> = {};
  // La table peut être absente (voir SUPPORTED_SFTP_ALGORITHMS) : on lit
  // chaque entrée via un accès optionnel plutôt que de dupliquer le test.
  const supported = SUPPORTED_SFTP_ALGORITHMS;
  const cipher = filterSupportedAlgorithmList(
    algorithms.cipher,
    supported?.cipher ?? null
  );
  if (cipher.length) {
    next.cipher = cipher;
  }
  const kex = filterSupportedAlgorithmList(
    algorithms.kex,
    supported?.kex ?? null
  );
  if (kex.length) {
    next.kex = kex;
  }
  const hmac = filterSupportedAlgorithmList(
    algorithms.hmac,
    supported?.hmac ?? null
  );
  if (hmac.length) {
    next.hmac = hmac;
  }
  const serverHostKey = filterSupportedAlgorithmList(
    algorithms.serverHostKey,
    supported?.serverHostKey ?? null
  );
  if (serverHostKey.length) {
    next.serverHostKey = serverHostKey;
  }
  const compression = filterSupportedAlgorithmList(
    algorithms.compression,
    supported?.compression ?? null
  );
  if (compression.length) {
    next.compress = compression;
  }
  return next;
}

function filterSupportedAlgorithmList(
  source: string[] | undefined,
  supported: Set<string> | null
): string[] {
  if (!Array.isArray(source) || !source.length) {
    return [];
  }
  // Sans table de référence (module `ssh2` illisible), on ne filtre pas :
  // ssh2 appliquera sa propre liste et refusera ce qu'il ne connaît pas.
  if (!supported) {
    return source.filter((item) => typeof item === "string");
  }
  return source.filter(
    (item) => typeof item === "string" && supported.has(item)
  );
}

function mapListEntry(
  parentPath: string,
  entry: Record<string, unknown>
): TerminalSftpListEntry {
  return {
    fullPath: joinRemotePath(parentPath, String(entry.name || "")),
    modifyTime: numericOrZero(entry.modifyTime),
    name: String(entry.name || ""),
    rights: mapRights(entry),
    size: numericOrZero(entry.size),
    type: String(entry.type || "-"),
  };
}

function mapRights(
  source: Record<string, unknown>
): TerminalSftpListEntry["rights"] | undefined {
  const rights = source.rights;
  if (!rights || typeof rights !== "object") {
    return;
  }
  const record = rights as Record<string, unknown>;
  return {
    group: typeof record.group === "string" ? record.group : undefined,
    other: typeof record.other === "string" ? record.other : undefined,
    user: typeof record.user === "string" ? record.user : undefined,
  };
}

function inferStatType(stats: Record<string, unknown>): string {
  if (stats.isDirectory) {
    return "d";
  }
  if (stats.isSymbolicLink) {
    return "l";
  }
  return "-";
}

function numericOrZero(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function basenameRemote(remotePath: string): string {
  if (remotePath === "/") {
    return "/";
  }
  const trimmed = remotePath.replace(/\/+$/, "");
  const segments = trimmed.split("/").filter(Boolean);
  return segments[segments.length - 1] || "/";
}

function normalizeRemotePath(remotePath: string): string {
  const raw = String(remotePath || "").trim();
  if (!raw || raw === ".") {
    return "/";
  }
  const input = raw.replace(/\\/g, "/");
  const absolute = input.startsWith("/") ? input : `/${input}`;
  const segments = absolute.split("/");
  const next: string[] = [];
  for (const segment of segments) {
    if (!segment || segment === ".") {
      continue;
    }
    if (segment === "..") {
      next.pop();
      continue;
    }
    next.push(segment);
  }
  return `/${next.join("/")}` || "/";
}

function joinRemotePath(basePath: string, name: string): string {
  return normalizeRemotePath(
    `${normalizeRemotePath(basePath)}/${String(name || "").replace(/^\/+/, "")}`
  );
}

async function ensureLocalFile(localPath: string): Promise<void> {
  const stats = await fs.stat(localPath);
  if (!stats.isFile()) {
    throw new Error("请选择文件。");
  }
}

async function ensureLocalDirectory(localPath: string): Promise<void> {
  const stats = await fs.stat(localPath);
  if (!stats.isDirectory()) {
    throw new Error("请选择文件夹。");
  }
}

async function safeEnd(client: SftpClient): Promise<void> {
  try {
    await client.end();
  } catch {
    /* ignore */
  }
}

function isAuthenticationError(message: string): boolean {
  return /auth|authentication|configured authentication methods failed|permission denied/i.test(
    message
  );
}

function buildAuthPromptText(
  kind: "password" | "passphrase",
  profile: TerminalSftpProfileSnapshot
): string {
  const target = `${profile.sshUser}@${profile.sshHost}`;
  return kind === "passphrase"
    ? `Passphrase for ${target}`
    : `Password for ${target}`;
}
