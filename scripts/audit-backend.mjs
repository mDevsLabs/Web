/** Inventaire reproductible du backend déployé séparément et des routes Next. */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { dirname, relative, resolve } from "node:path";
import { parse } from "acorn";
import { transformSync } from "esbuild";

const root = resolve(import.meta.dirname, "..");
const rel = (file) => relative(root, file).replaceAll("\\", "/");
const methods = new Set([
  "get",
  "post",
  "put",
  "patch",
  "delete",
  "head",
  "options",
]);
const graph = new Map();
const routes = [];

function parseSourceToAst(file, rawText) {
  if (file.endsWith(".tsx") || file.endsWith(".jsx")) {
    const { code } = transformSync(rawText, {
      format: "esm",
      loader: file.endsWith(".tsx") ? "tsx" : "jsx",
      sourcefile: file,
      target: "esnext",
    });
    return {
      ast: parse(code, {
        ecmaVersion: "latest",
        locations: true,
        sourceType: "module",
      }),
      text: code,
    };
  }
  const stripped = stripTypeScriptTypes(rawText, { mode: "transform" });
  return {
    ast: parse(stripped, {
      ecmaVersion: "latest",
      locations: true,
      sourceType: "module",
    }),
    text: stripped,
  };
}

function readStaticString(node) {
  if (!node) return null;
  if (node.type === "Literal" && typeof node.value === "string") {
    return node.value;
  }
  if (
    node.type === "TemplateLiteral" &&
    node.expressions.length === 0 &&
    node.quasis.length === 1
  ) {
    return node.quasis[0].value.cooked ?? node.quasis[0].value.raw ?? "";
  }
  return null;
}

function walkAst(node, visitor) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const item of node) walkAst(item, visitor);
    return;
  }
  if (typeof node.type === "string") {
    visitor(node);
    for (const [key, value] of Object.entries(node)) {
      if (key === "type" || key === "start" || key === "end" || key === "loc") {
        continue;
      }
      walkAst(value, visitor);
    }
    return;
  }
  for (const value of Object.values(node)) {
    walkAst(value, visitor);
  }
}

function inspect(file, backend) {
  const rawText = readFileSync(file, "utf8");
  const { ast, text } = parseSourceToAst(file, rawText);
  const imports = [];
  const handlers = [];
  const registrations = [];

  walkAst(ast, (node) => {
    if (
      (node.type === "ImportDeclaration" ||
        node.type === "ExportNamedDeclaration" ||
        node.type === "ExportAllDeclaration") &&
      node.source &&
      typeof node.source.value === "string"
    ) {
      imports.push(node.source.value);
    }

    if (node.type === "ImportExpression") {
      const staticSource = readStaticString(node.source);
      if (staticSource !== null) imports.push(staticSource);
    }

    if (node.type === "CallExpression") {
      if (
        backend &&
        node.callee?.type === "MemberExpression" &&
        !node.callee.computed &&
        node.callee.object?.type === "Identifier" &&
        node.callee.object.name === "app" &&
        node.callee.property?.type === "Identifier"
      ) {
        const method = node.callee.property.name;
        if (methods.has(method)) {
          const argument = node.arguments[0];
          const staticPath = readStaticString(argument);
          routes.push({
            dynamic: staticPath === null,
            file: rel(file),
            line: node.loc?.start.line ?? 1,
            method: method.toUpperCase(),
            path:
              staticPath === null
                ? argument
                  ? text.slice(argument.start, argument.end)
                  : ""
                : staticPath,
          });
        }
      }

      if (
        backend &&
        node.callee?.type === "Identifier" &&
        node.callee.name === "registerMulti" &&
        node.arguments[1]?.type === "ArrayExpression"
      ) {
        const [methodArg, pathsArg] = node.arguments;
        const methodText = readStaticString(methodArg);
        if (methodText !== null && methods.has(methodText)) {
          for (const pathNode of pathsArg.elements) {
            if (!pathNode) continue;
            const staticPath = readStaticString(pathNode);
            routes.push({
              dynamic: staticPath === null,
              file: rel(file),
              line: node.loc?.start.line ?? 1,
              method: methodText.toUpperCase(),
              path:
                staticPath === null
                  ? text.slice(pathNode.start, pathNode.end)
                  : staticPath,
            });
          }
        }
      }

      if (
        backend &&
        node.callee?.type === "Identifier" &&
        /^register.*Routes$/.test(node.callee.name)
      ) {
        registrations.push(node.callee.name);
      }
    }

    if (node.type === "ExportNamedDeclaration") {
      if (Array.isArray(node.specifiers)) {
        for (const specifier of node.specifiers) {
          const exportedName =
            specifier.exported?.type === "Identifier"
              ? specifier.exported.name
              : specifier.exported?.value;
          if (exportedName && methods.has(exportedName.toLowerCase())) {
            handlers.push(exportedName);
          }
        }
      }
      if (
        node.declaration?.type === "FunctionDeclaration" &&
        node.declaration.id &&
        methods.has(node.declaration.id.name.toLowerCase())
      ) {
        handlers.push(node.declaration.id.name);
      }
      if (node.declaration?.type === "VariableDeclaration") {
        for (const declaration of node.declaration.declarations) {
          if (
            declaration.id?.type === "Identifier" &&
            methods.has(declaration.id.name.toLowerCase())
          ) {
            handlers.push(declaration.id.name);
          } else if (declaration.id?.type === "ObjectPattern") {
            for (const prop of declaration.id.properties) {
              if (
                prop.type === "Property" &&
                prop.value?.type === "Identifier" &&
                methods.has(prop.value.name.toLowerCase())
              ) {
                handlers.push(prop.value.name);
              }
            }
          }
        }
      }
    }
  });

  return {
    handlers: [...new Set(handlers)].sort(),
    imports: [...new Set(imports)].sort(),
    lines: rawText.split("\n").length,
    registrations: [...new Set(registrations)].sort(),
  };
}

const IGNORED_LOCAL_ROOT_IMPORTS = new Set([
  "./aiModels.ts",
  "./maiModels.ts",
  "./main-projects.ts",
]);

function explore(file) {
  if (graph.has(file)) return;
  const item = inspect(file, true);
  graph.set(file, item);
  for (const dependency of item.imports) {
    if (!dependency.startsWith(".")) continue;
    const target = resolve(dirname(file), dependency);
    if (!existsSync(target)) {
      if (IGNORED_LOCAL_ROOT_IMPORTS.has(dependency)) {
        if (!graph.has(target)) {
          graph.set(target, {
            handlers: [],
            imports: [],
            lines: 0,
            missingIgnoredFile: true,
            registrations: [],
          });
        }
        continue;
      }
      throw new Error(`Import local absent : ${rel(file)} → ${dependency}`);
    }
    explore(target);
  }
}
explore(resolve(root, "main.ts"));

const next = [];
function walk(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const file = resolve(directory, entry.name);
    if (entry.isDirectory()) walk(file);
    else if (entry.name === "route.ts" || entry.name === "route.tsx") {
      const item = inspect(file, false);
      const path = `/${rel(file)
        .replace(/^app\//, "")
        .replace(/\/route\.tsx?$/, "")
        .split("/")
        .filter((segment) => !segment.startsWith("("))
        .join("/")}`;
      next.push({
        file: rel(file),
        imports: item.imports,
        methods: item.handlers,
        path,
      });
    }
  }
}
walk(resolve(root, "app"));

const inventory = {
  entrypoint: "main.ts",
  files: [...graph.entries()]
    .map(([file, item]) => ({ file: rel(file), ...item }))
    .sort((a, b) => a.file.localeCompare(b.file)),
  limitations: [
    "Les chemins sont relevés dans les appels app.<méthode> ; les chemins calculés sont signalés.",
    "Cet inventaire statique ne certifie ni les réponses des services externes, ni le déploiement Val Town.",
    "Les imports des routes Next permettent d'identifier BFF et accès directs ; toutes les routes Next ne sont pas des proxys.",
  ],
  nextRoutes: next.sort((a, b) => a.path.localeCompare(b.path)),
  routes: routes.sort(
    (a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method)
  ),
  runtime: "Hono / Val Town (imports Deno)",
};
writeFileSync(
  resolve(root, "docs/1-web/API_INVENTORY.json"),
  `${JSON.stringify(inventory, null, 2)}\n`
);
console.log(
  `${inventory.files.length} modules backend, ${inventory.routes.length} déclarations de routes, ${next.length} routes Next inventoriés.`
);
