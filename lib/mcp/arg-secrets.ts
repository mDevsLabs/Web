// Extraction pure des secrets contenus dans les arguments CLI (`args`) d'un
// serveur MCP. Aucun import `server-only` ou DB afin de rester réutilisable
// par les modules runtime et par le script CLI de purge historique.

import { isMcpSecretKey, redactMcpText } from "./redaction";

export const SECRET_ARG_REF_PREFIX = "${secret:arg:";
export const SECRET_ARG_REF_PATTERN = /\$\{secret:arg:([A-Za-z0-9_-]+)\}/g;

function isMaskedPlaceholder(value: string): boolean {
  return (
    value === "***" ||
    /^[•*]{3,}$/.test(value.trim()) ||
    /^\$\{secret:arg:[A-Za-z0-9_-]+\}$/.test(value.trim())
  );
}

function isSensitiveFlagName(flag: string): boolean {
  const bare = flag.replace(/^-+/, "").trim();
  if (!bare) {
    return false;
  }
  return (
    isMcpSecretKey(bare) ||
    isMcpSecretKey(bare.replace(/-/g, "_")) ||
    /^header$/i.test(bare) ||
    /^bearer$/i.test(bare)
  );
}

function allocateArgSecretKey(
  usedKeys: Set<string>,
  rawName: string,
  index: number
): string {
  const base =
    rawName
      .replace(/^-+/, "")
      .replace(/[^A-Za-z0-9_-]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 48) || `arg_${index}`;
  let candidate = base;
  let suffix = 2;
  while (usedKeys.has(candidate)) {
    candidate = `${base}_${suffix}`;
    suffix += 1;
  }
  usedKeys.add(candidate);
  return candidate;
}

export function extractArgSecrets(rawArgs: unknown): {
  args: string[];
  values: Array<{ key: string; kind: "arg"; value: string }>;
} {
  if (!Array.isArray(rawArgs)) {
    return { args: [], values: [] };
  }
  const normalized = rawArgs.filter((v): v is string => typeof v === "string");
  const nextArgs: string[] = [];
  const values: Array<{ key: string; kind: "arg"; value: string }> = [];
  const usedKeys = new Set<string>();

  for (const arg of normalized) {
    for (const match of arg.matchAll(SECRET_ARG_REF_PATTERN)) {
      if (match[1]) {
        usedKeys.add(match[1]);
      }
    }
  }

  for (let i = 0; i < normalized.length; i += 1) {
    const arg = normalized[i] ?? "";

    const eq = arg.indexOf("=");
    if (eq > 0) {
      const flag = arg.slice(0, eq);
      const val = arg.slice(eq + 1);
      if (
        val &&
        !isMaskedPlaceholder(val) &&
        (isSensitiveFlagName(flag) || redactMcpText(val, 2000) !== val)
      ) {
        const key = allocateArgSecretKey(usedKeys, flag, i);
        values.push({ key, kind: "arg", value: val });
        nextArgs.push(`${flag}=${SECRET_ARG_REF_PREFIX}${key}}`);
        continue;
      }
      nextArgs.push(arg);
      continue;
    }

    const colon = arg.indexOf(":");
    if (colon > 0 && !arg.slice(colon + 1).startsWith("//")) {
      const flag = arg.slice(0, colon);
      const val = arg.slice(colon + 1);
      if (
        val &&
        !isMaskedPlaceholder(val) &&
        (isSensitiveFlagName(flag) || redactMcpText(val, 2000) !== val)
      ) {
        const key = allocateArgSecretKey(usedKeys, flag, i);
        values.push({ key, kind: "arg", value: val });
        nextArgs.push(`${flag}:${SECRET_ARG_REF_PREFIX}${key}}`);
        continue;
      }
      nextArgs.push(arg);
      continue;
    }

    if (
      arg.startsWith("-") &&
      isSensitiveFlagName(arg) &&
      i + 1 < normalized.length
    ) {
      const nextVal = normalized[i + 1] ?? "";
      if (
        nextVal &&
        !nextVal.startsWith("-") &&
        !isMaskedPlaceholder(nextVal)
      ) {
        const key = allocateArgSecretKey(usedKeys, arg, i + 1);
        values.push({ key, kind: "arg", value: nextVal });
        nextArgs.push(arg);
        nextArgs.push(`${SECRET_ARG_REF_PREFIX}${key}}`);
        i += 1;
        continue;
      }
    }

    if (
      !arg.startsWith("-") &&
      !isMaskedPlaceholder(arg) &&
      redactMcpText(arg, 2000) !== arg
    ) {
      const key = allocateArgSecretKey(usedKeys, `arg_${i}`, i);
      values.push({ key, kind: "arg", value: arg });
      nextArgs.push(`${SECRET_ARG_REF_PREFIX}${key}}`);
      continue;
    }

    nextArgs.push(arg);
  }

  return { args: nextArgs, values };
}

export function preserveMaskedArgSecretRefs(
  nextArgs: unknown,
  previousArgs: unknown
): unknown {
  if (!Array.isArray(nextArgs) || !Array.isArray(previousArgs)) {
    return nextArgs;
  }
  return nextArgs.map((item, idx) => {
    if (typeof item !== "string") {
      return item;
    }
    const prev = previousArgs[idx];
    if (typeof prev !== "string") {
      return item;
    }
    if (item === "***" && /^\$\{secret:arg:[A-Za-z0-9_-]+\}$/.test(prev)) {
      return prev;
    }
    const eq = item.indexOf("=");
    if (eq > 0 && item.slice(eq + 1) === "***") {
      const prefix = item.slice(0, eq + 1);
      if (
        prev.startsWith(prefix) &&
        /^\$\{secret:arg:[A-Za-z0-9_-]+\}$/.test(prev.slice(prefix.length))
      ) {
        return prev;
      }
    }
    const colon = item.indexOf(":");
    if (colon > 0 && item.slice(colon + 1) === "***") {
      const prefix = item.slice(0, colon + 1);
      if (
        prev.startsWith(prefix) &&
        /^\$\{secret:arg:[A-Za-z0-9_-]+\}$/.test(prev.slice(prefix.length))
      ) {
        return prev;
      }
    }
    return item;
  });
}
