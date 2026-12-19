import { isAbsolute, join } from "node:path"
import { Context, Effect, FileSystem, PlatformError, Schema, SchemaAST } from "effect"
import { HttpApi, HttpApiEndpoint, HttpApiGroup, HttpApiSchema, OpenApi } from "effect/http-api"
import { format } from "prettier"

import {
  type InputField,
  type Output,
  type Contract,
  type Alias,
  type EffectTypeReference,
  type EffectOutputType,
  GenerationError,
  type Endpoint,
  Manifest,
  manifestName,
} from "./codegen-types.js"
import {
  renderEffectShape,
  assertPromiseEndpoint,
  operations,
  promiseOperations,
  renderEffectFiles,
  renderImportedEffectFiles,
} from "./codegen-emitters.js"
import {
  renderPromiseTypes,
  renderPromiseClient,
  clientOperationKey,
  clientEndpointPath,
  assertUniqueClientPaths,
  type GroupNode,
  groupTree,
} from "./codegen-promise.js"
import {
  identifierPart,
  normalizePromiseClientContent,
  normalizeTransport,
  isFlattenableStruct,
  inputFields,
  responseSchemas,
  assertPortable,
  isDataEnvelope,
  isStreamSchema,
  streamEffectPortable,
} from "./codegen-ast.js"

export {
  type InputField,
  type OperationInputField,
  type Operation,
  type Output,
  type Contract,
  type Alias,
  type EffectTypeReference,
  type EffectOutputType,
  GenerationError,
  type Endpoint,
  type Group,
} from "./codegen-types.js"

export function compile<Id extends string, Groups extends HttpApiGroup.Constraint>(
  api: HttpApi.HttpApi<Id, Groups>,
  options?: {
    readonly groupNames?: Readonly<Record<string, string>>
    readonly omitEndpoints?: ReadonlySet<string>
    /**
     * Nests an endpoint's group under a client namespace, so `client.<group>.<method>` becomes
     * `client.<namespace>.<group>.<method>`. A group whose name equals the namespace is not repeated.
     */
    readonly namespace?: (endpoint: HttpApiEndpoint.Top) => string | undefined
    /**
     * Pre-namespace client paths that shipped, such as `generate.text`. Each keeps its path and generated type names
     * as deprecated aliases of the namespaced endpoint, so moving it into a namespace does not break callers.
     * Endpoints added after the move have no old path to keep.
     */
    readonly aliases?: ReadonlySet<string>
  },
): Contract {
  const endpoints: Array<Endpoint> = []
  const portable = new Map<SchemaAST.AST, boolean>()
  // Where each namespaced endpoint would sit without its namespace.
  const unnamespaced = new Map<Endpoint, { readonly group: string; readonly path: ReadonlyArray<string> }>()

  HttpApi.reflect(api, {
    onGroup() {},
    onEndpoint({ endpoint, errors, group, middleware }) {
      if (options?.omitEndpoints?.has(endpoint.identifier)) return
      const sourceName = options?.groupNames?.[group.identifier] ?? group.identifier
      const namespace = options?.namespace?.(endpoint)
      if (namespace === "" || namespace === "__proto__") {
        throw new GenerationError({ reason: `Invalid client namespace: ${JSON.stringify(namespace)}` })
      }
      const groupName = namespace === undefined || namespace === sourceName ? sourceName : `${namespace}.${sourceName}`
      const groupPath =
        namespace === undefined
          ? group.topLevel
            ? []
            : [sourceName]
          : group.topLevel || namespace === sourceName
            ? [namespace]
            : [namespace, sourceName]
      const name = `${groupName}.${endpoint.identifier}`
      const required = Array.from(middleware).find((item) => item.requiredForClient)
      if (required !== undefined) {
        throw new GenerationError({ reason: `Client middleware requires adapter: ${required.key}` })
      }

      const successSchemas = Array.from(endpoint.success)
      if (successSchemas.length === 0) successSchemas.push(HttpApiSchema.NoContent)
      if (successSchemas.length > 1) throw new GenerationError({ reason: `Multiple success schemas: ${name}` })

      const params = normalizeTransport(endpoint.params, "params", endpoint, name)
      const query = normalizeTransport(endpoint.query, "query", endpoint, name)
      const headers = normalizeTransport(endpoint.headers, "headers", endpoint, name)
      const sourcePayloads = Array.from(endpoint.payload.values()).flatMap(({ schemas }) => schemas)
      if (sourcePayloads.length > 1) {
        throw new GenerationError({ reason: `Multiple payload schemas: ${name}` })
      }
      const payloads = sourcePayloads.map((schema) => normalizeTransport(schema, "payload", endpoint, name)!)
      const success = normalizeTransport(successSchemas[0], "success", endpoint, name)!
      // Sort by status so output does not churn when middleware changes the declaration order.
      const errorSchemas = Array.from(errors)
        .toSorted(([a], [b]) => a - b)
        .flatMap(([status, schemas]) =>
          schemas.map((schema) => ({ status, ...normalizeTransport(schema, "error", endpoint, name)! })),
        )
      const inputs = [
        ...inputFields(params?.schema, "params", name),
        ...inputFields(query?.schema, "query", name),
        ...inputFields(headers?.schema, "headers", name),
        ...payloads.flatMap((item) => inputFields(item.schema, "payload", name)),
      ]
      const names = new Map<string, InputField["source"]>()
      for (const field of inputs) {
        const existing = names.get(field.name)
        if (existing !== undefined) {
          if (field.source === "payload" && payloads[0] !== undefined && !isFlattenableStruct(payloads[0].schema)) {
            throw new GenerationError({
              reason: `Opaque payload field collision: ${name}.payload conflicts with ${existing}.${field.name}`,
            })
          }
          throw new GenerationError({ reason: `Input field collision: ${field.name}` })
        }
        names.set(field.name, field.source)
      }

      const schemaPaths: Array<readonly [string, Schema.Top]> = [
        ...(params === undefined ? [] : [[`${name}.params`, params.schema] as const]),
        ...(query === undefined ? [] : [[`${name}.query`, query.schema] as const]),
        ...(headers === undefined ? [] : [[`${name}.headers`, headers.schema] as const]),
        ...payloads.map((item) => [`${name}.payload`, item.schema] as const),
        ...responseSchemas(success.schema, `${name}.success`),
        ...errorSchemas.map((item) => [`${name}.error.${item.status}`, item.schema] as const),
      ]
      const effectPortable =
        [params, query, headers, ...payloads, success, ...errorSchemas].every(
          (item) => item?.effectPortable !== false,
        ) && streamEffectPortable(success.schema)
      if (effectPortable) {
        for (const [path, schema] of schemaPaths) assertPortable(schema, path, portable)
      }

      const clientPath = clientEndpointPath(
        group.identifier,
        Context.getOrElse(endpoint.annotations, OpenApi.Identifier, () =>
          group.topLevel ? endpoint.identifier : `${group.identifier}.${endpoint.identifier}`,
        ),
      )
      const compiled: Endpoint = {
        group: groupName,
        groupPath,
        sourceGroup: group.identifier,
        topLevel: group.topLevel,
        endpoint,
        params: params?.schema,
        query: query?.schema,
        headers: headers?.schema,
        payloads: payloads.map((item) => item.schema),
        input: inputs,
        clientPath,
        unwrapData: isDataEnvelope(success.schema),
        successes: [success.schema],
        errors: errorSchemas.map((item) => ({ status: item.status, schema: item.schema })),
        effectPortable,
        operation: {
          group: groupName,
          name: clientPath.join("."),
          input: inputs.map(({ name, source }) => ({ name, source })),
          inputMode: inputs.length === 0 ? "none" : inputs.every((field) => field.optional) ? "optional" : "required",
          success: isStreamSchema(success.schema)
            ? "stream"
            : HttpApiSchema.isNoContent(success.schema.ast)
              ? "void"
              : "value",
          errors: [
            ...new Set([
              ...errorSchemas.flatMap((item) => {
                const identifier = SchemaAST.resolveIdentifier(item.schema.ast)
                return identifier === undefined ? [] : [identifier]
              }),
              "ClientError",
            ]),
          ],
        },
      }
      endpoints.push(compiled)
      if (namespace !== undefined && namespace !== sourceName) {
        unnamespaced.set(compiled, { group: sourceName, path: group.topLevel ? [] : [sourceName] })
      }
    },
  })

  const modules = new Set(["client", "client-error", "index"])
  const groups = Array.from(
    Map.groupBy(endpoints, (endpoint) => endpoint.group),
    ([identifier, endpoints]) => {
      if (new Set(endpoints.map((endpoint) => endpoint.sourceGroup)).size > 1) {
        throw new GenerationError({ reason: `Client group name collision: ${identifier}` })
      }
      const path = endpoints[0].groupPath
      if (endpoints.some((endpoint) => endpoint.groupPath.join("\0") !== path.join("\0"))) {
        throw new GenerationError({ reason: `Client group path conflict: ${identifier}` })
      }
      // Module names derive from the group identifier so unrelated groups never rename.
      const sanitized = identifier.replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "")
      const reserved = /^(aux|client|client-error|con|index|nul|prn|com[1-9]|lpt[1-9])$/i.test(sanitized)
      const module = sanitized === "" || reserved ? `group-${sanitized}` : sanitized
      if (modules.has(module.toLowerCase())) {
        throw new GenerationError({ reason: `Client module name collision: ${module}` })
      }
      modules.add(module.toLowerCase())
      return { identifier, path, sourceIdentifier: endpoints[0].sourceGroup, module, endpoints }
    },
  )
  const groupTypeNames = new Set<string>()
  const endpointTypeNames = new Set<string>()
  const operationKeys = new Set<string>()
  for (const group of groups) {
    if (group.identifier === "__proto__") {
      throw new GenerationError({ reason: "Client group name cannot be __proto__" })
    }
    const groupTypeName = identifierPart(group.identifier)
    if (groupTypeNames.has(groupTypeName)) {
      throw new GenerationError({ reason: `Client group type collision: ${groupTypeName}` })
    }
    groupTypeNames.add(groupTypeName)
    assertUniqueClientPaths(
      group.endpoints.map((endpoint) => endpoint.clientPath),
      (path) => `Client endpoint name collision: ${group.identifier}.${path.join(".")}`,
    )
    const typeNames = new Set<string>()
    for (const endpoint of group.endpoints) {
      const operationKey = clientOperationKey(group, endpoint)
      if (operationKeys.has(operationKey)) {
        throw new GenerationError({ reason: `Client operation key collision: ${operationKey}` })
      }
      operationKeys.add(operationKey)
      const name = endpoint.clientPath.map(identifierPart).join("")
      const endpointTypeName = `${groupTypeName}${name}`
      if (endpointTypeNames.has(endpointTypeName)) {
        throw new GenerationError({ reason: `Client endpoint type collision: ${endpointTypeName}` })
      }
      endpointTypeNames.add(endpointTypeName)
      if (typeNames.has(name)) {
        throw new GenerationError({ reason: `Client endpoint type collision: ${group.identifier}.${name}` })
      }
      typeNames.add(name)
    }
  }
  const visit = (node: GroupNode, path: ReadonlyArray<string>) => {
    const keys = new Set<string>()
    for (const entry of node.entries) {
      const names =
        typeof entry === "string" ? [entry] : [...new Set(entry.endpoints.map((item) => item.clientPath[0]))]
      for (const name of names) {
        if (keys.has(name)) throw new GenerationError({ reason: `Client name collision: ${[...path, name].join(".")}` })
        keys.add(name)
      }
    }
    for (const [name, child] of node.children) visit(child, [...path, name])
  }
  visit(groupTree(groups), [])
  const shipped = options?.aliases
  if (shipped === undefined) return { groups }
  const aliases = groups.flatMap((group) =>
    group.endpoints.flatMap((endpoint): Array<Alias> => {
      const previous = unnamespaced.get(endpoint)
      if (previous === undefined) return []
      const from = [...previous.path, ...endpoint.clientPath]
      if (!shipped.has(from.join("."))) return []
      return [
        {
          from,
          to: [...group.path, ...endpoint.clientPath],
          fromGroup: previous.group,
          group,
          endpoint,
        },
      ]
    }),
  )
  const paths = groups.flatMap((group) => group.endpoints.map((endpoint) => [...group.path, ...endpoint.clientPath]))
  for (const alias of aliases) {
    const key = alias.from.join("\0")
    const conflict = paths.some((path) => {
      const other = path.join("\0")
      return other === key || other.startsWith(`${key}\0`) || key.startsWith(`${other}\0`)
    })
    if (conflict) throw new GenerationError({ reason: `Client alias collision: ${alias.from.join(".")}` })
  }
  assertUniqueClientPaths(
    aliases.map((alias) => alias.from),
    (path) => `Client alias collision: ${path.join(".")}`,
  )
  return { groups, aliases }
}

export function emitEffect(contract: Contract): Output {
  const endpoint = contract.groups.flatMap((group) => group.endpoints).find((endpoint) => !endpoint.effectPortable)
  if (endpoint !== undefined) {
    throw new GenerationError({
      reason: `Effect schema requires authoritative import: ${endpoint.group}.${endpoint.endpoint.identifier}`,
    })
  }
  return { operations: operations(contract.groups), files: renderEffectFiles(contract.groups, contract.aliases ?? []) }
}

export function emitEffectImported(
  contract: Contract,
  options:
    | { readonly module: string; readonly api: string; readonly shapeModule?: string }
    | { readonly module: string; readonly group: string; readonly shapeModule?: string }
    | {
        readonly module: string
        readonly endpoints: Readonly<Record<string, string>>
        readonly shapeModule?: string
      },
): Output {
  return {
    operations: operations(contract.groups),
    files: renderImportedEffectFiles(contract.groups, contract.aliases ?? [], options),
  }
}

export function emitEffectShape(
  contract: Contract,
  options?: {
    readonly typeReferences?: ReadonlyArray<EffectTypeReference>
    readonly outputTypes?: Readonly<Record<string, EffectOutputType>>
  },
): Output {
  return {
    operations: operations(contract.groups),
    files: [
      {
        path: "api.ts",
        content: renderEffectShape(
          contract.groups,
          options?.typeReferences ?? [],
          options?.outputTypes,
          contract.aliases ?? [],
        ),
      },
    ],
  }
}

export function emitPromise(
  contract: Contract,
  options?: {
    readonly outputTypes?: Readonly<Record<string, { readonly name: string; readonly import: string }>>
    readonly mutableOutputs?: boolean
  },
): Output {
  const groups = contract.groups
  for (const group of groups) {
    for (const endpoint of group.endpoints) assertPromiseEndpoint(endpoint)
  }
  return {
    operations: promiseOperations(groups),
    files: [
      {
        path: "types.ts",
        content: renderPromiseTypes(groups, options?.outputTypes, options?.mutableOutputs ?? false, contract.aliases),
      },
      {
        path: "client-error.ts",
        content: `export type ClientErrorReason = "Transport" | "UnexpectedStatus" | "UnsupportedContentType" | "MalformedResponse" | "SseEventTooLarge"\n\nexport class ClientError extends Error {\n  override readonly name = "ClientError"\n  constructor(readonly reason: ClientErrorReason, options?: ErrorOptions & { readonly detail?: string | null }) {\n    const detail = options?.detail ?? (options?.cause instanceof Error ? options.cause.message : undefined)\n    super(detail ? \`\${reason}: \${detail}\` : reason, options)\n  }\n}\n`,
      },
      {
        path: "client.ts",
        content: normalizePromiseClientContent(renderPromiseClient(groups, contract.aliases), groups),
      },
      {
        path: "index.ts",
        content:
          'export { ClientError, type ClientErrorReason } from "./client-error.js"\nexport * as MaiCode from "./client.js"\nexport * from "./types.js"\n',
      },
    ],
  }
}

export function write(
  output: Output,
  directory: string,
): Effect.Effect<void, GenerationError | PlatformError.PlatformError, FileSystem.FileSystem> {
  return Effect.gen(function* () {
    const paths = new Set<string>()
    const normalizedPaths = new Set<string>()
    for (const file of output.files) {
      if (!isSafeOutputPath(file.path)) yield* new GenerationError({ reason: `Unsafe output path: ${file.path}` })
      const path = file.path.toLowerCase()
      if (normalizedPaths.has(path)) yield* new GenerationError({ reason: `Duplicate output path: ${file.path}` })
      normalizedPaths.add(path)
      paths.add(file.path)
    }
    const fs = yield* FileSystem.FileSystem
    yield* fs.makeDirectory(directory, { recursive: true })
    const manifest = join(directory, manifestName)
    const previous = (yield* fs.exists(manifest))
      ? yield* fs.readFileString(manifest).pipe(
          Effect.flatMap(Schema.decodeUnknownEffect(Manifest)),
          Effect.mapError(() => new GenerationError({ reason: `Invalid generated file manifest: ${manifest}` })),
        )
      : []
    if (previous.some((path) => !isSafeOutputPath(path))) {
      yield* new GenerationError({ reason: `Invalid generated file manifest: ${manifest}` })
    }
    yield* Effect.forEach(
      previous.filter((path) => !paths.has(path)),
      (path) => fs.remove(join(directory, path), { force: true }),
      { concurrency: 8, discard: true },
    )
    yield* Effect.forEach(
      output.files,
      (file) =>
        fs.exists(join(directory, file.path)).pipe(
          Effect.flatMap((exists) => (exists ? fs.stat(join(directory, file.path)) : Effect.undefined)),
          Effect.flatMap((info) =>
            info?.type === "SymbolicLink"
              ? new GenerationError({ reason: `Unsafe output path: ${file.path}` })
              : Effect.void,
          ),
        ),
      { concurrency: 8, discard: true },
    )
    yield* Effect.forEach(
      output.files,
      (file) =>
        Effect.tryPromise({
          try: () => format(file.content, { filepath: file.path, parser: "typescript", semi: false, printWidth: 120 }),
          catch: (error) => new GenerationError({ reason: `Failed to format ${file.path}: ${String(error)}` }),
        }).pipe(Effect.flatMap((content) => fs.writeFileString(join(directory, file.path), content))),
      { concurrency: 8, discard: true },
    )
    // Format the manifest with the same prettier settings as the repo-wide
    // format pass, so `check:generated` stays clean after the generate bot
    // reformats the tree.
    const manifestJson = JSON.stringify(output.files.map((file) => file.path).sort())
    const manifestContent = yield* Effect.tryPromise({
      try: () => format(manifestJson, { filepath: manifest, parser: "json", printWidth: 120 }),
      catch: (error) => new GenerationError({ reason: `Failed to format ${manifest}: ${String(error)}` }),
    })
    yield* fs.writeFileString(manifest, manifestContent)
  })
}

export function isSafeOutputPath(path: string) {
  return path !== manifestName && !isAbsolute(path) && path !== "." && path !== ".." && !/[\\/]/.test(path)
}

export function generate<Id extends string, Groups extends HttpApiGroup.Constraint>(
  api: HttpApi.HttpApi<Id, Groups>,
  options: { readonly directory: string },
): Effect.Effect<void, GenerationError | PlatformError.PlatformError, FileSystem.FileSystem> {
  return Effect.try({
    try: () => emitEffect(compile(api)),
    catch: (error) => (error instanceof GenerationError ? error : new GenerationError({ reason: String(error) })),
  }).pipe(Effect.flatMap((output) => write(output, options.directory)))
}
