import { Schema, SchemaAST } from "effect"

import {
  type InputField,
  type Alias,
  GenerationError,
  type Endpoint,
  type Group,
  resolveHttpApiStatus,
} from "./codegen-types.js"
import {
  spreadObject,
  identifierPart,
  structuralTypes,
  structuralType,
  includesUndefined,
  isBinaryPayload,
  promiseInput,
  promiseInputMode,
  promiseWildcardInput,
  isBinarySchema,
  promisePath,
  isOpaquePayload,
  declaredErrorFields,
  isStreamSchema,
  streamEncodedDataSchema,
} from "./codegen-ast.js"

export function renderPromiseTypes(
  groups: ReadonlyArray<Group>,
  outputTypes?: Readonly<Record<string, { readonly name: string; readonly import: string }>>,
  mutableOutputs = false,
  aliases: ReadonlyArray<Alias> = [],
) {
  const types = new Map<SchemaAST.AST, string>()
  const typeOf = (schema: Schema.Top, decoded = false) => {
    const projected = decoded ? Schema.toType(schema) : Schema.toEncoded(schema)
    const cached = types.get(projected.ast)
    if (cached !== undefined) return cached
    const type = structuralType(projected)
    types.set(projected.ast, type)
    return type
  }
  const fieldTypeOf = (schema: Schema.Top, name: string, decoded: boolean) => {
    const ast = (decoded ? Schema.toType(schema) : Schema.toEncoded(schema)).ast
    const property = SchemaAST.isObjects(ast)
      ? ast.propertySignatures.find((property) => property.name === name)
      : undefined
    if (property === undefined) return `(${typeOf(schema, decoded)})[${JSON.stringify(name)}]`
    const type = Schema.make<Schema.Top>(property.type)
    // Indexing an optional property includes undefined, so keep it when the field schema omits it.
    if (!SchemaAST.isOptional(property.type) || includesUndefined(property.type)) return typeOf(type)
    return typeOf(Schema.UndefinedOr(type))
  }
  const outputMarkers = new Map<SchemaAST.AST, string>()
  const outputSchemas: Array<Schema.Top> = []
  const opaqueOutputs = new Set<number>()
  const outputTypeOf = (schema: Schema.Top, opaque = false) => {
    const projected = Schema.toEncoded(schema)
    const cached = outputMarkers.get(projected.ast)
    if (cached !== undefined) return cached
    const index = outputSchemas.length
    const marker = `__PROMISE_TYPE_${index}__`
    if (opaque) opaqueOutputs.add(index)
    outputSchemas.push(projected)
    outputMarkers.set(projected.ast, marker)
    return marker
  }
  const errors = new Map(
    groups.flatMap((group) =>
      group.endpoints.flatMap((endpoint) =>
        endpoint.errors.flatMap((error) => {
          const tagged = declaredErrorFields(error.schema)
          return tagged === undefined ? [] : [[tagged.tag, tagged] as const]
        }),
      ),
    ),
  )
  const errorTypes = Array.from(errors.values()).map((error) => {
    const fields = error.fields
      .map(([name, schema, optional]) => `readonly ${JSON.stringify(name)}${optional ? "?" : ""}: ${typeOf(schema)}`)
      .join("; ")
    return `export type ${error.identifier} = { readonly ${JSON.stringify(error.key)}: ${JSON.stringify(error.tag)}; ${fields} }\nexport const is${error.identifier} = (value: unknown): value is ${error.identifier} => typeof value === "object" && value !== null && ${JSON.stringify(error.key)} in value && value[${JSON.stringify(error.key)}] === ${JSON.stringify(error.tag)}`
  })
  const operations = groups
    .flatMap((group) =>
      group.endpoints.flatMap((endpoint) => {
        const prefix = promiseTypePrefix(group.identifier, endpoint.clientPath)
        const schemas = {
          params: endpoint.params,
          query: endpoint.query,
          headers: endpoint.headers,
          payload: endpoint.payloads[0],
        }
        const input = promiseInput(endpoint)
          .map((field) => {
            if (field.source === "wildcard") return `readonly ${JSON.stringify(field.name)}: string`
            const schema = schemas[field.source]
            if (schema === undefined)
              throw new GenerationError({ reason: `Missing input schema: ${prefix}.${field.name}` })
            // A binary body goes to fetch as-is, so a Blob or File streams without being read into memory first.
            if (field.source === "payload" && isBinaryPayload(endpoint))
              return `readonly ${JSON.stringify(field.name)}${field.optional ? "?" : ""}: globalThis.Uint8Array | globalThis.Blob`
            return `readonly ${JSON.stringify(field.name)}${field.optional ? "?" : ""}: ${isOpaquePayload(endpoint) && field.source === "payload" ? typeOf(schema) : fieldTypeOf(schema, field.name, field.source === "query")}`
          })
          .join("; ")
        const successSchema = endpoint.successes[0]
        const success =
          outputTypes?.[clientOperationKey(group, endpoint)]?.name ??
          outputTypeOf(
            isStreamSchema(successSchema) && successSchema._tag === "StreamSse"
              ? successSchema.sseMode === "data"
                ? streamEncodedDataSchema(successSchema)
                : Schema.make<Schema.Top>(successSchema.events.ast)
              : successSchema,
            isStreamSchema(successSchema) && successSchema._tag === "StreamSse" && successSchema.sseMode === "data",
          )
        return [
          ...(promiseInputMode(endpoint) === "none" ? [] : [`export type ${prefix}Input = { ${input} }`]),
          `export type ${prefix}Output = ${endpoint.unwrapData ? `(${success})["data"]` : success}`,
        ]
      }),
    )
    .join("\n\n")
  const reservedNames = new Set([
    "ClientError",
    "JsonValue",
    ...errors.keys(),
    ...groups.flatMap((group) =>
      group.endpoints.flatMap((endpoint) => {
        const prefix = promiseTypePrefix(group.identifier, endpoint.clientPath)
        return [`${prefix}Input`, `${prefix}Output`]
      }),
    ),
    ...Object.values(outputTypes ?? {}).map((output) => output.name),
  ])
  const aliasTypes = aliases.flatMap((alias) => {
    const from = promiseTypePrefix(alias.fromGroup, alias.endpoint.clientPath)
    const to = promiseTypePrefix(alias.group.identifier, alias.endpoint.clientPath)
    return [...(promiseInputMode(alias.endpoint) === "none" ? [] : ["Input"]), "Output"].map(
      (suffix) => [`${from}${suffix}`, `${to}${suffix}`] as const,
    )
  })
  for (const [name] of aliasTypes) {
    if (reservedNames.has(name)) throw new GenerationError({ reason: `Client type alias collision: ${name}` })
    reservedNames.add(name)
  }
  const rendered = structuralTypes(outputSchemas, mutableOutputs, reservedNames)
  // Le fil CSS d'un SSE retire l'encodage : `Unknown` devient `Schema.Json` dans
  // Effect 4.2. Sur le fil, ce champ reste opaque pour le contrat publié.
  const resolvedTypes = rendered.types.map((type, index) =>
    opaqueOutputs.has(index) ? type.replaceAll("JsonValue", "any") : type,
  )
  const resolve = (source: string) =>
    resolvedTypes.reduce((result, type, index) => result.replaceAll(`__PROMISE_TYPE_${index}__`, type), source)
  const resolvedErrors = errorTypes.map(resolve)
  const resolvedOperations = resolve(operations)
  const json = [...rendered.definitions, ...resolvedErrors, resolvedOperations].some((type) =>
    type.includes("JsonValue"),
  )
    ? `export type JsonValue = null | boolean | number | string | ${mutableOutputs ? "Array<JsonValue> | { [key: string]: JsonValue }" : "ReadonlyArray<JsonValue> | { readonly [key: string]: JsonValue }"}`
    : ""
  const imports = [...new Set(Object.values(outputTypes ?? {}).map((override) => override.import))]
  const resolvedAliases = aliasTypes
    .map(([from, to]) => `${deprecatedTypeAliasDoc(to)}\nexport type ${from} = ${to}`)
    .join("\n\n")
  return [...imports, json, ...rendered.definitions, ...resolvedErrors, resolvedOperations, resolvedAliases]
    .filter(Boolean)
    .join("\n\n")
}

export function renderPromiseClient(groups: ReadonlyArray<Group>, aliases: ReadonlyArray<Alias> = []) {
  const imports = groups.flatMap((group) =>
    group.endpoints.flatMap((endpoint) => {
      const prefix = promiseTypePrefix(group.identifier, endpoint.clientPath)
      return [...(promiseInputMode(endpoint) === "none" ? [] : [`${prefix}Input`]), `${prefix}Output`]
    }),
  )
  const groupFields = new Map<Group, string>()
  for (const group of groups) {
    const methods = group.endpoints.map((endpoint) => {
      const prefix = promiseTypePrefix(group.identifier, endpoint.clientPath)
      const inputMode = promiseInputMode(endpoint)
      const argument =
        inputMode === "none"
          ? "requestOptions?: RequestOptions"
          : `input${inputMode === "optional" ? "?" : ""}: ${prefix}Input, requestOptions?: RequestOptions`
      const path = promisePath(endpoint.endpoint.path, endpoint.input, promiseWildcardInput(endpoint))
      const access = (name: string) => `input${inputMode === "optional" ? "?." : ""}[${JSON.stringify(name)}]`
      const part = (source: InputField["source"]) => {
        const inputs = endpoint.input.filter((field) => field.source === source)
        return inputs.length === 0
          ? source === "payload" && endpoint.payloads.length > 0
            ? "{ }"
            : undefined
          : isOpaquePayload(endpoint) && source === "payload"
            ? access(inputs[0].name)
            : `{ ${inputs.map((field) => `${JSON.stringify(field.name)}: ${access(field.name)}`).join(", ")} }`
      }
      const parts = [
        endpoint.query === undefined ? undefined : `query: ${part("query")}`,
        endpoint.headers === undefined ? undefined : `headers: ${part("headers")}`,
        endpoint.payloads.length === 0 ? undefined : `body: ${part("payload")}`,
      ].filter((value): value is string => value !== undefined)
      const declaredStatuses = [...new Set(endpoint.errors.map((error) => error.status))]
      const descriptor = `{ method: ${JSON.stringify(endpoint.endpoint.method)}, path: ${path}${parts.length === 0 ? "" : `, ${parts.join(", ")}`}, successStatus: ${resolveHttpApiStatus(endpoint.successes[0].ast) ?? 200}, declaredStatuses: [${declaredStatuses.join(", ")}], empty: ${endpoint.operation.success === "void"}${isBinarySchema(endpoint.successes[0]) ? ", binary: true" : ""}${isBinaryPayload(endpoint) ? ", binaryBody: true" : ""} }`
      if (endpoint.operation.success === "stream") {
        const success = endpoint.successes[0]
        if (!isStreamSchema(success) || success._tag !== "StreamSse" || success.sseMode !== "data") {
          throw new GenerationError({
            reason: `Promise stream emission is not implemented: ${group.identifier}.${endpoint.endpoint.identifier}`,
          })
        }
        return `(${argument}): AsyncIterable<${prefix}Output> => sse<${prefix}Output>(${descriptor}, requestOptions)`
      }
      const unwrap = endpoint.unwrapData ? ".then((value) => value.data)" : ""
      return `(${argument}) => request<${endpoint.unwrapData ? `{ readonly data: ${prefix}Output }` : `${prefix}Output`}>(${descriptor}, requestOptions)${unwrap}`
    })
    groupFields.set(
      group,
      renderClientTree(
        group.endpoints,
        (_endpoint, endpointIndex) => methods[endpointIndex],
        (name, value) => `${JSON.stringify(name)}: ${value}`,
        ", ",
      ),
    )
  }
  const fields = renderGroupTree(
    groups,
    (group) => ({ fields: groupFields.get(group)! }),
    (name, value) => `${JSON.stringify(name)}: ${value}`,
    spreadObject,
    ", ",
  )
  const returned =
    aliases.length === 0
      ? `return { ${fields} }`
      : `const client = { ${fields} }\n  return ${renderAliasedClient(groups, aliases, "client")}`
  return `import type { ${imports.join(", ")} } from "./types.js"\nimport { ClientError } from "./client-error.js"\n\nexport interface ClientOptions {\n  readonly baseUrl: string\n  readonly fetch?: typeof globalThis.fetch\n  readonly headers?: RequestInit["headers"]\n}\n\nexport interface RequestOptions {\n  readonly signal?: AbortSignal\n  readonly headers?: RequestInit["headers"]\n  /** Reports every chunk a streaming response receives, including keepalive comments that yield no event. */\n  readonly onActivity?: () => void\n}\n\ninterface RequestDescriptor {\n  readonly method: string\n  readonly path: string\n  readonly query?: Record<string, unknown>\n  readonly headers?: Record<string, unknown>\n  readonly body?: unknown\n  readonly successStatus: number\n  readonly declaredStatuses: ReadonlyArray<number>\n  readonly empty: boolean\n}\n\nconst maxSseEventBytes = 16 * 1024 * 1024\n\nexport function make(options: ClientOptions) {\n  const fetch = options.fetch ?? globalThis.fetch\n\n  const prepare = (descriptor: RequestDescriptor, requestOptions?: RequestOptions) => {\n    // A leading slash would replace any path prefix on baseUrl, so join relative to it.\n    const baseUrl = new URL(options.baseUrl)\n    if (!baseUrl.pathname.endsWith("/")) baseUrl.pathname += "/"\n    const url = new URL(descriptor.path.slice(1), baseUrl)\n    for (const [key, value] of Object.entries(descriptor.query ?? {})) appendQuery(url.searchParams, key, value)\n    const headers = new Headers(options.headers)\n    for (const [key, value] of Object.entries(descriptor.headers ?? {})) {\n      if (value !== undefined && value !== null) headers.set(key, String(value))\n    }\n    for (const [key, value] of new Headers(requestOptions?.headers)) headers.set(key, value)\n    if (descriptor.body !== undefined && !headers.has("content-type")) headers.set("content-type", "application/json")\n    return {\n      url,\n      init: {\n        method: descriptor.method,\n        signal: requestOptions?.signal,\n        headers,\n        body: descriptor.body === undefined ? undefined : JSON.stringify(descriptor.body),\n      } satisfies RequestInit,\n    }\n  }\n\n  const execute = async (descriptor: RequestDescriptor, requestOptions?: RequestOptions) => {\n    try {\n      const prepared = prepare(descriptor, requestOptions)\n      return await fetch(prepared.url, prepared.init)\n    } catch (cause) {\n      throw new ClientError("Transport", { cause })\n    }\n  }\n\n  const responseError = async (response: Response, descriptor: RequestDescriptor): Promise<never> => {\n    if (descriptor.declaredStatuses.includes(response.status)) throw declared(await json(response) as DeclaredErrorBody)\n    try {\n      await response.body?.cancel()\n    } catch {}\n    throw new ClientError("UnexpectedStatus", { cause: { status: response.status }, detail: String(response.status) })\n  }\n\n  const request = async <A>(descriptor: RequestDescriptor, requestOptions?: RequestOptions): Promise<A> => {\n    const response = await execute(descriptor, requestOptions)\n    if (response.status !== descriptor.successStatus) return responseError(response, descriptor)\n    if (descriptor.empty) {\n      try {\n        await response.body?.cancel()\n      } catch {}\n      return undefined as A\n    }\n    return await json(response) as A\n  }\n\n  const sse = <A>(descriptor: RequestDescriptor, requestOptions?: RequestOptions): AsyncIterable<A> => ({\n    async *[Symbol.asyncIterator]() {\n      const response = await execute(descriptor, requestOptions)\n      if (response.status !== descriptor.successStatus) await responseError(response, descriptor)\n      if (!isContentType(response, "text/event-stream")) {\n        try {\n          await response.body?.cancel()\n        } catch {}\n        throw new ClientError("UnsupportedContentType", { detail: response.headers.get("content-type") })\n      }\n      if (response.body === null) throw new ClientError("MalformedResponse")\n      const reader = response.body.getReader()\n      const decoder = new TextDecoder()\n      let buffer = ""\n      try {\n        while (true) {\n          let next: ReadableStreamReadResult<Uint8Array>\n          try {\n            next = await reader.read()\n          } catch (cause) {\n            throw new ClientError("Transport", { cause })\n          }\n          if (!next.done) requestOptions?.onActivity?.()\n          buffer += decoder.decode(next.value, { stream: !next.done })\n          if (buffer.length > maxSseEventBytes) throw new ClientError("SseEventTooLarge")\n          const trailingCarriageReturn = !next.done && buffer.endsWith("\\r")\n          if (trailingCarriageReturn) buffer = buffer.slice(0, -1)\n          buffer = buffer.replaceAll("\\r\\n", "\\n").replaceAll("\\r", "\\n")\n          if (trailingCarriageReturn) buffer += "\\r"\n          if (next.done && buffer !== "") buffer += "\\n\\n"\n          let boundary = buffer.indexOf("\\n\\n")\n          while (boundary >= 0) {\n            const block = buffer.slice(0, boundary)\n            buffer = buffer.slice(boundary + 2)\n            const data = block.split("\\n").flatMap((line) => line.startsWith("data:") ? [line.slice(5).trimStart()] : []).join("\\n")\n            if (data !== "") {\n              try {\n                yield JSON.parse(data) as A\n              } catch (cause) {\n                throw new ClientError("MalformedResponse", { cause })\n              }\n            }\n            boundary = buffer.indexOf("\\n\\n")\n          }\n          if (next.done) return\n        }\n      } finally {\n        try {\n          await reader.cancel()\n        } catch {}\n        reader.releaseLock()\n      }\n    },\n  })\n\n  ${returned}\n}\n\nfunction appendQuery(params: URLSearchParams, key: string, value: unknown): void {\n  if (value === undefined) return\n  if (value === null) {\n    params.append(key, "null")\n    return\n  }\n  if (Array.isArray(value)) {\n    for (const item of value) appendQuery(params, key, item)\n    return\n  }\n  if (typeof value === "object") {\n    for (const [child, item] of Object.entries(value)) appendQuery(params, \`\${key}[\${child}]\`, item)\n    return\n  }\n  params.append(key, String(value))\n}\n\nasync function json(response: Response): Promise<unknown> {\n  if (!isContentType(response, "application/json") && !response.headers.get("content-type")?.includes("+json")) {\n    try {\n      await response.body?.cancel()\n    } catch {}\n    throw new ClientError("UnsupportedContentType", { detail: response.headers.get("content-type") })\n  }\n  let text: string\n  try {\n    text = await response.text()\n  } catch (cause) {\n    throw new ClientError("Transport", { cause })\n  }\n  if (text === "") throw new ClientError("MalformedResponse")\n  try {\n    return JSON.parse(text)\n  } catch (cause) {\n    throw new ClientError("MalformedResponse", { cause })\n  }\n}\n\ntype DeclaredErrorBody = { readonly _tag?: string; readonly message?: string; readonly data?: { readonly message?: string } }\n\n/** Throw declared error bodies as Errors. The body's fields stay on the error, so narrowing on \`_tag\` or \`name\` still works. */\nfunction declared(body: DeclaredErrorBody) {\n  const error = Object.assign(new Error(body.message ?? body.data?.message), body)\n  if (body._tag) error.name = body._tag\n  return error\n}\n\nfunction isContentType(response: Response, expected: string) {\n  return response.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase() === expected\n}\n`
}

export function promiseTypePrefix(group: string, path: ReadonlyArray<string>) {
  return `${identifierPart(group)}${path.map(identifierPart).join("")}`
}

export function clientOperationKey(group: Group, endpoint: Endpoint) {
  return [group.identifier, ...endpoint.clientPath].join(".")
}

export function clientEndpointPath(group: string, name: string) {
  const parts = name.split(".")
  if (parts[0] === "v2") parts.shift()
  const index = parts.lastIndexOf(group.slice(group.lastIndexOf(".") + 1))
  const result = index < 0 ? parts : parts.slice(index + 1)
  if (result.length === 0 || result.some((part) => part.length === 0)) {
    throw new GenerationError({ reason: "Client endpoint path must contain non-empty names" })
  }
  if (result.some((part) => part === "__proto__")) {
    throw new GenerationError({ reason: "Client endpoint path cannot contain __proto__" })
  }
  return result as [string, ...Array<string>]
}

export function assertUniqueClientPaths(
  paths: ReadonlyArray<ReadonlyArray<string>>,
  reason: (path: ReadonlyArray<string>) => string,
) {
  const seen = new Set<string>()
  for (const path of paths) {
    const key = path.join("\0")
    for (const existing of seen) {
      if (existing === key || existing.startsWith(`${key}\0`) || key.startsWith(`${existing}\0`)) {
        throw new GenerationError({ reason: reason(path) })
      }
    }
    seen.add(key)
  }
}

/**
 * Renders a group's methods as nested fields. `aliases` adds deprecated fields at their path relative to the tree;
 * a field that holds only aliases carries the deprecation note.
 */
export function renderClientTree(
  endpoints: ReadonlyArray<Endpoint>,
  leaf: (endpoint: Endpoint, index: number) => string,
  field: (name: string, value: string) => string,
  separator: string,
  aliases: ReadonlyArray<{ readonly path: ReadonlyArray<string>; readonly value: string; readonly alias: Alias }> = [],
) {
  type Node = {
    endpoint?: { readonly value: Endpoint; readonly index: number }
    alias?: { readonly value: string; readonly alias: Alias; readonly depth: number }
    real: boolean
    readonly children: Map<string, Node>
  }
  const root: Node = { real: false, children: new Map() }
  const insert = (path: ReadonlyArray<string>, real: boolean) =>
    path.reduce((parent, name) => {
      const child: Node = parent.children.get(name) ?? { real: false, children: new Map() }
      child.real ||= real
      parent.children.set(name, child)
      return child
    }, root)
  endpoints.forEach((endpoint, index) => {
    insert(endpoint.clientPath, true).endpoint = { value: endpoint, index }
  })
  for (const item of aliases) {
    const node = insert(item.path, false)
    if (node.endpoint !== undefined || node.alias !== undefined || node.children.size > 0) {
      throw new GenerationError({ reason: `Client alias collision: ${item.alias.from.join(".")}` })
    }
    node.alias = { value: item.value, alias: item.alias, depth: item.path.length }
  }
  const firstAlias = (node: Node): { readonly alias: Alias; readonly depth: number } =>
    node.alias ?? firstAlias(node.children.values().next().value!)
  const render = (node: Node, depth: number): string =>
    Array.from(node.children, ([name, child]) => {
      const value =
        child.endpoint !== undefined
          ? leaf(child.endpoint.value, child.endpoint.index)
          : child.alias !== undefined
            ? child.alias.value
            : `{ ${render(child, depth + 1)} }`
      if (child.real) return field(name, value)
      const { alias, depth: aliasDepth } = firstAlias(child)
      return `\n${deprecatedAliasDoc(alias.to.slice(0, alias.to.length - (aliasDepth - depth - 1)))}\n${field(name, value)}`
    }).join(separator)
  return render(root, 0)
}

export function deprecatedAliasDoc(replacement: ReadonlyArray<string>) {
  return `/** @deprecated Use \`client.${replacement.join(".")}\`. Removed in the next minor. */`
}

export function deprecatedTypeAliasDoc(replacement: string) {
  return `/** @deprecated Use \`${replacement}\`. Removed in the next minor. */`
}

export function propertyAccess(root: string, path: ReadonlyArray<string>) {
  return path.reduce(
    (result, name) =>
      /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name) ? `${result}.${name}` : `${result}[${JSON.stringify(name)}]`,
    root,
  )
}

/**
 * Renders the runtime client with its aliases: `{ ...client, <alias fields> }`, where each alias is the namespaced
 * function itself and an existing object on an alias path is spread rather than replaced.
 */
export function renderAliasedClient(groups: ReadonlyArray<Group>, aliases: ReadonlyArray<Alias>, client: string) {
  const existing = new Set(
    groups.flatMap((group) =>
      group.endpoints.flatMap((endpoint) => {
        const path = [...group.path, ...endpoint.clientPath]
        return path.slice(0, -1).map((_, index) => path.slice(0, index + 1).join("\0"))
      }),
    ),
  )
  type Node = { alias?: Alias; readonly children: Map<string, Node> }
  const root: Node = { children: new Map() }
  for (const alias of aliases) {
    const node = alias.from.reduce((parent, name) => {
      const child: Node = parent.children.get(name) ?? { children: new Map() }
      parent.children.set(name, child)
      return child
    }, root)
    node.alias = alias
  }
  const firstAlias = (node: Node): Alias => node.alias ?? firstAlias(node.children.values().next().value!)
  const render = (node: Node, path: ReadonlyArray<string>): string =>
    Array.from(node.children, ([name, child]) => {
      const childPath = [...path, name]
      const key = JSON.stringify(name)
      if (child.alias !== undefined) {
        return `\n${deprecatedAliasDoc(child.alias.to)}\n${key}: ${propertyAccess(client, child.alias.to)}`
      }
      if (existing.has(childPath.join("\0"))) {
        return `${key}: { ...${propertyAccess(client, childPath)}, ${render(child, childPath)} }`
      }
      const alias = firstAlias(child)
      const replacement = alias.to.slice(0, alias.to.length - (alias.from.length - childPath.length))
      return `\n${deprecatedAliasDoc(replacement)}\n${key}: { ${render(child, childPath)} }`
    }).join(", ")
  return `{ ...${client}, ${render(root, [])} }`
}

// A node of the public client object: groups whose methods sit at this path, and nested
// namespaces, kept in declaration order so adding a group never reorders unrelated output.
export type GroupNode = {
  readonly entries: Array<Group | string>
  readonly children: Map<string, GroupNode>
}

export function groupTree(groups: ReadonlyArray<Group>) {
  const root: GroupNode = { entries: [], children: new Map() }
  for (const group of groups) {
    const node = group.path.reduce((parent, name) => {
      const existing = parent.children.get(name)
      if (existing !== undefined) return existing
      const child: GroupNode = { entries: [], children: new Map() }
      parent.children.set(name, child)
      parent.entries.push(name)
      return child
    }, root)
    node.entries.push(group)
  }
  return root
}

/**
 * Renders the client object from its groups. A group either renders as one whole value (a
 * reference or call) or as fields; a node holding exactly one whole and nothing else collapses
 * to that whole, anything else goes through `combine`.
 */
export function renderGroupTree(
  groups: ReadonlyArray<Group>,
  member: (group: Group) => { readonly whole: string } | { readonly fields: string },
  field: (name: string, value: string) => string,
  combine: (wholes: ReadonlyArray<string>, fields: ReadonlyArray<string>) => string,
  separator: string,
) {
  const parts = (node: GroupNode) => {
    const wholes: Array<string> = []
    const fields: Array<string> = []
    for (const entry of node.entries) {
      if (typeof entry === "string") {
        fields.push(field(entry, value(node.children.get(entry)!)))
        continue
      }
      const rendered = member(entry)
      if ("whole" in rendered) wholes.push(rendered.whole)
      else if (rendered.fields !== "") fields.push(rendered.fields)
    }
    return { wholes, fields }
  }
  const value = (node: GroupNode): string => {
    const { wholes, fields } = parts(node)
    return wholes.length === 1 && fields.length === 0 ? wholes[0] : combine(wholes, fields)
  }
  const root = parts(groupTree(groups))
  if (root.wholes.length > 0) throw new GenerationError({ reason: "Client root cannot hold a nested group" })
  return root.fields.join(separator)
}
