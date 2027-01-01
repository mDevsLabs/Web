import { tool } from "ai";
import { z } from "zod";
import { checkRegexPatternSafety } from "@/lib/security/regex-guard";

/**
 * Outil IA déterministe de schémas et formats de configuration :
 * - validation JSON contre un JSON Schema déclaratif (avec garde anti-ReDoS),
 * - inférence d'interfaces TypeScript depuis un échantillon JSON,
 * - conversions JSON ↔ YAML simple et JSON ↔ TOML simple.
 */

const MAX_SCHEMA_INPUT_CHARS = 100_000;
const MAX_RECURSION_DEPTH = 16;

type JsonSchemaNode = {
  enum?: unknown[];
  items?: JsonSchemaNode;
  maxLength?: number;
  maximum?: number;
  minLength?: number;
  minimum?: number;
  pattern?: string;
  properties?: Record<string, JsonSchemaNode>;
  required?: string[];
  type?: string | string[];
};

function matchesJsonType(value: unknown, expected: string): boolean {
  if (expected === "null") return value === null;
  if (expected === "array") return Array.isArray(value);
  if (expected === "integer") {
    return typeof value === "number" && Number.isInteger(value);
  }
  if (expected === "object") {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  }
  return typeof value === expected;
}

function validateNode(
  value: unknown,
  schema: JsonSchemaNode,
  path: string,
  errors: string[],
  depth: number
): void {
  if (depth > MAX_RECURSION_DEPTH) {
    errors.push(`${path} : profondeur maximale de validation dépassée.`);
    return;
  }

  if (schema.type !== undefined) {
    const allowed = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!allowed.some((t) => matchesJsonType(value, t))) {
      errors.push(`${path} : type attendu ${allowed.join(" | ")}.`);
      return;
    }
  }

  if (Array.isArray(schema.enum)) {
    const ok = schema.enum.some(
      (candidate) => JSON.stringify(candidate) === JSON.stringify(value)
    );
    if (!ok) {
      errors.push(
        `${path} : valeur hors de la liste autorisée (${schema.enum.map(String).join(", ")}).`
      );
    }
  }

  if (typeof value === "string") {
    if (
      typeof schema.minLength === "number" &&
      value.length < schema.minLength
    ) {
      errors.push(`${path} : longueur minimale ${schema.minLength}.`);
    }
    if (
      typeof schema.maxLength === "number" &&
      value.length > schema.maxLength
    ) {
      errors.push(`${path} : longueur maximale ${schema.maxLength}.`);
    }
    if (typeof schema.pattern === "string") {
      const safety = checkRegexPatternSafety(schema.pattern);
      if (safety.ok) {
        try {
          if (!new RegExp(schema.pattern).test(value)) {
            errors.push(
              `${path} : ne correspond pas au motif ${schema.pattern}.`
            );
          }
        } catch {
          errors.push(`${path} : motif regex invalide.`);
        }
      } else {
        errors.push(`${path} : motif regex refusé (${safety.reason}).`);
      }
    }
  }

  if (typeof value === "number") {
    if (typeof schema.minimum === "number" && value < schema.minimum) {
      errors.push(`${path} : doit être >= ${schema.minimum}.`);
    }
    if (typeof schema.maximum === "number" && value > schema.maximum) {
      errors.push(`${path} : doit être <= ${schema.maximum}.`);
    }
  }

  if (Array.isArray(value) && schema.items) {
    for (let i = 0; i < value.length; i += 1) {
      validateNode(value[i], schema.items, `${path}[${i}]`, errors, depth + 1);
    }
  }

  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    const obj = value as Record<string, unknown>;
    if (Array.isArray(schema.required)) {
      for (const reqKey of schema.required) {
        if (!(reqKey in obj)) {
          errors.push(`${path}.${reqKey} : champ requis manquant.`);
        }
      }
    }
    if (schema.properties) {
      for (const [propKey, propSchema] of Object.entries(schema.properties)) {
        if (propKey in obj) {
          validateNode(
            obj[propKey],
            propSchema,
            `${path}.${propKey}`,
            errors,
            depth + 1
          );
        }
      }
    }
  }
}

function inferTypeString(value: unknown, depth = 0): string {
  if (depth > MAX_RECURSION_DEPTH) return "unknown";
  if (value === null) return "null";
  if (typeof value === "string") return "string";
  if (typeof value === "number") return "number";
  if (typeof value === "boolean") return "boolean";
  if (Array.isArray(value)) {
    if (value.length === 0) return "unknown[]";
    const elementTypes = [
      ...new Set(value.map((v) => inferTypeString(v, depth + 1))),
    ];
    return elementTypes.length === 1
      ? `${elementTypes[0]}[]`
      : `(${elementTypes.join(" | ")})[]`;
  }
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) return "Record<string, unknown>";
    const indent = "  ".repeat(depth + 1);
    const closingIndent = "  ".repeat(depth);
    const lines = entries.map(([key, val]) => {
      const safeKey = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key)
        ? key
        : JSON.stringify(key);
      return `${indent}${safeKey}: ${inferTypeString(val, depth + 1)};`;
    });
    return `{\n${lines.join("\n")}\n${closingIndent}}`;
  }
  return "unknown";
}

function formatYamlScalar(value: unknown): string {
  if (value === null) return "null";
  if (typeof value === "boolean" || typeof value === "number") {
    return String(value);
  }
  const str = String(value);
  if (
    str === "" ||
    /[:#\n\r\t]|^\s|\s$|^(true|false|null|yes|no|-?\d+(?:\.\d+)?)$/i.test(str)
  ) {
    return JSON.stringify(str);
  }
  return str;
}

function toYaml(value: unknown, indent = 0): string {
  const pad = "  ".repeat(indent);
  if (value === null || typeof value !== "object") {
    return formatYamlScalar(value);
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return "[]";
    return value
      .map((item) => {
        if (item !== null && typeof item === "object") {
          const nested = toYaml(item, indent + 1);
          return `${pad}-\n${nested}`;
        }
        return `${pad}- ${formatYamlScalar(item)}`;
      })
      .join("\n");
  }
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length === 0) return "{}";
  return entries
    .map(([key, val]) => {
      if (val !== null && typeof val === "object") {
        if (Array.isArray(val) && val.length === 0) return `${pad}${key}: []`;
        if (!Array.isArray(val) && Object.keys(val).length === 0) {
          return `${pad}${key}: {}`;
        }
        return `${pad}${key}:\n${toYaml(val, indent + 1)}`;
      }
      return `${pad}${key}: ${formatYamlScalar(val)}`;
    })
    .join("\n");
}

function parseSimpleScalar(raw: string): unknown {
  const t = raw.trim();
  if (t === "" || t === "null" || t === "~") return null;
  if (t === "true") return true;
  if (t === "false") return false;
  if (/^-?\d+(?:\.\d+)?$/.test(t)) return Number(t);
  if (
    (t.startsWith('"') && t.endsWith('"')) ||
    (t.startsWith("'") && t.endsWith("'"))
  ) {
    return t.slice(1, -1);
  }
  if (t.startsWith("[") && t.endsWith("]")) {
    try {
      return JSON.parse(t);
    } catch {
      return t
        .slice(1, -1)
        .split(",")
        .map((s) => parseSimpleScalar(s))
        .filter((v) => v !== null);
    }
  }
  return t;
}

function parseSimpleYaml(source: string): Record<string, unknown> {
  const root: Record<string, unknown> = {};
  const stack: Array<{ indent: number; obj: Record<string, unknown> }> = [
    { indent: -1, obj: root },
  ];
  const lines = source.split(/\r?\n/);

  for (const rawLine of lines) {
    const cleaned = rawLine.replace(/\s+#.*$/, "");
    if (!cleaned.trim() || cleaned.trim().startsWith("#")) continue;

    const indent = cleaned.length - cleaned.trimStart().length;
    const trimmed = cleaned.trim();

    while (stack.length > 1) {
      const top = stack.at(-1);
      if (!top || top.indent < indent) break;
      stack.pop();
    }
    const parent = stack.at(-1)?.obj ?? root;

    if (trimmed.startsWith("- ")) {
      const lastKey = Object.keys(parent).at(-1);
      if (lastKey) {
        const current = parent[lastKey];
        const arr = Array.isArray(current) ? current : [];
        arr.push(parseSimpleScalar(trimmed.slice(2)));
        parent[lastKey] = arr;
      }
      continue;
    }

    const colonIdx = trimmed.indexOf(":");
    if (colonIdx <= 0) continue;
    const key = trimmed.slice(0, colonIdx).trim();
    const rest = trimmed.slice(colonIdx + 1).trim();

    if (rest === "") {
      const child: Record<string, unknown> = {};
      parent[key] = child;
      stack.push({ indent, obj: child });
    } else {
      parent[key] = parseSimpleScalar(rest);
    }
  }

  return root;
}

function formatTomlValue(value: unknown): string {
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(formatTomlValue).join(", ")}]`;
  }
  return JSON.stringify(value);
}

function jsonToToml(obj: Record<string, unknown>): string {
  const rootLines: string[] = [];
  const sectionBlocks: string[] = [];

  for (const [key, val] of Object.entries(obj)) {
    if (val !== null && typeof val === "object" && !Array.isArray(val)) {
      const subLines = [`[${key}]`];
      for (const [subKey, subVal] of Object.entries(
        val as Record<string, unknown>
      )) {
        subLines.push(`${subKey} = ${formatTomlValue(subVal)}`);
      }
      sectionBlocks.push(subLines.join("\n"));
    } else {
      rootLines.push(`${key} = ${formatTomlValue(val)}`);
    }
  }

  return [
    ...rootLines,
    ...(rootLines.length && sectionBlocks.length ? [""] : []),
    ...sectionBlocks,
  ].join("\n");
}

function tomlToJson(source: string): Record<string, unknown> {
  const root: Record<string, unknown> = {};
  let current: Record<string, unknown> = root;

  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const sectionMatch = /^\[([a-zA-Z0-9_.-]+)\]$/.exec(line);
    if (sectionMatch) {
      const sectionName = sectionMatch[1];
      const nextObj: Record<string, unknown> = {};
      root[sectionName] = nextObj;
      current = nextObj;
      continue;
    }
    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    const rawVal = line
      .slice(eqIdx + 1)
      .replace(/\s+#.*$/, "")
      .trim();
    current[key] = parseSimpleScalar(rawVal);
  }

  return root;
}

export const schemaFormatToolboxSchema = z.object({
  input: z
    .string()
    .min(1)
    .max(MAX_SCHEMA_INPUT_CHARS)
    .describe("Document JSON, YAML ou TOML à traiter."),
  operation: z
    .enum([
      "validate_json_schema",
      "infer_typescript",
      "json_to_yaml",
      "yaml_to_json",
      "json_to_toml",
      "toml_to_json",
    ])
    .describe("Opération de schéma ou conversion de format."),
  rootTypeName: z
    .string()
    .regex(/^[A-Za-z_][A-Za-z0-9_]{0,60}$/)
    .optional()
    .describe("Nom du type TypeScript racine (pour `infer_typescript`)."),
  schemaJson: z
    .string()
    .max(MAX_SCHEMA_INPUT_CHARS)
    .optional()
    .describe("JSON Schema déclaratif (requis pour `validate_json_schema`)."),
});

export type SchemaFormatToolboxInput = z.infer<
  typeof schemaFormatToolboxSchema
>;

export function runSchemaFormatToolbox(input: SchemaFormatToolboxInput) {
  switch (input.operation) {
    case "validate_json_schema": {
      if (!input.schemaJson) {
        return { error: "Le paramètre `schemaJson` est requis." };
      }
      let data: unknown;
      let schema: JsonSchemaNode;
      try {
        data = JSON.parse(input.input);
      } catch {
        return { error: "JSON d'entrée invalide." };
      }
      try {
        schema = JSON.parse(input.schemaJson) as JsonSchemaNode;
      } catch {
        return { error: "JSON Schema invalide." };
      }
      const errors: string[] = [];
      validateNode(data, schema, "$", errors, 0);
      return {
        errorCount: errors.length,
        errors: errors.slice(0, 50),
        operation: "validate_json_schema" as const,
        valid: errors.length === 0,
      };
    }

    case "infer_typescript": {
      let data: unknown;
      try {
        data = JSON.parse(input.input);
      } catch {
        return { error: "JSON invalide pour l'inférence TypeScript." };
      }
      const name = input.rootTypeName ?? "GeneratedPayload";
      const typeExpr = inferTypeString(data, 0);
      const typescript = typeExpr.startsWith("{")
        ? `export interface ${name} ${typeExpr}`
        : `export type ${name} = ${typeExpr};`;
      return {
        operation: "infer_typescript" as const,
        rootTypeName: name,
        typescript,
      };
    }

    case "json_to_yaml": {
      try {
        const parsed: unknown = JSON.parse(input.input);
        return {
          operation: "json_to_yaml" as const,
          yaml: toYaml(parsed, 0),
        };
      } catch {
        return { error: "JSON invalide pour la conversion YAML." };
      }
    }

    case "yaml_to_json": {
      const obj = parseSimpleYaml(input.input);
      return {
        json: JSON.stringify(obj, null, 2),
        operation: "yaml_to_json" as const,
        value: obj,
      };
    }

    case "json_to_toml": {
      try {
        const parsed: unknown = JSON.parse(input.input);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          return {
            error: "La conversion TOML attend un objet JSON à la racine.",
          };
        }
        return {
          operation: "json_to_toml" as const,
          toml: jsonToToml(parsed as Record<string, unknown>),
        };
      } catch {
        return { error: "JSON invalide pour la conversion TOML." };
      }
    }

    case "toml_to_json": {
      const obj = tomlToJson(input.input);
      return {
        json: JSON.stringify(obj, null, 2),
        operation: "toml_to_json" as const,
        value: obj,
      };
    }
  }
}

export const schemaFormatToolbox = tool({
  description:
    "Boîte à outils schémas & formats déterministe : validation JSON Schema (anti-ReDoS), inférence de types TypeScript depuis JSON, et conversions JSON ↔ YAML ↔ TOML.",
  execute: async (input) => runSchemaFormatToolbox(input),
  inputSchema: schemaFormatToolboxSchema,
});
