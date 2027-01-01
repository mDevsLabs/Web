import "server-only";

import { readFileSync } from "node:fs";
import path from "node:path";
import { isCloudflareRuntime } from "@/lib/runtime/platform";

/**
 * Repli runtime léger du démon navigateur : si l'image Docker active sur la VM
 * est antérieure à l'ajout de `/opt/may-browser/daemon.mjs` mais contient déjà
 * `playwright-core`, ce module expose le source vérifié du démon afin de le
 * déployer de manière éphémère dans le tmpfs isolé `/tmp/may-live/runtime/`.
 */

const FALLBACK_DAEMON_PATH = "/tmp/may-live/runtime/daemon.mjs";
let cachedBase64: string | null | undefined;

export function getFallbackDaemonPath(): string {
  return FALLBACK_DAEMON_PATH;
}

export function getFallbackBrowserDaemonBase64(): string | null {
  if (isCloudflareRuntime()) {
    return null;
  }
  if (cachedBase64 !== undefined) {
    return cachedBase64;
  }
  try {
    const filePath = path.join(
      process.cwd(),
      "scripts",
      "may-computer",
      "browser-daemon.mjs"
    );
    const content = readFileSync(filePath);
    if (content.byteLength === 0) {
      cachedBase64 = null;
      return null;
    }
    cachedBase64 = content.toString("base64");
    return cachedBase64;
  } catch {
    cachedBase64 = null;
    return null;
  }
}
