import { Schema, SchemaAST, SchemaRepresentation } from "effect"
import { HttpMethod } from "effect/http"
import { HttpApiSchema } from "effect/http-api"
import { toCodeDocument } from "./code-document.js"

import {
  type InputField,
  type Output,
  type Alias,
  type EffectTypeReference,
  type EffectOutputType,
  type ResolvedEffectTypeReference,
  GenerationError,
  type Endpoint,
  type Group,
  type Slot,
  resolveHttpApiStatus,
  resolveHttpApiEncoding,
} from "./codegen-types.js"
import {
  spreadObject,
  normalizeType,
  identifierPart,
  codegenAst,
  promiseInput,
  promiseInputMode,
  isOpaquePayload,
  declaredErrorFields,
  isStreamSchema,
  streamDataSchema,
  renderEffectRequestPart,
  renderSchemas,
} from "./codegen-ast.js"
import {
  clientOperationKey,
  renderClientTree,
  deprecatedTypeAliasDoc,
  renderAliasedClient,
  renderGroupTree,
} from "./codegen-promise.js"

export function renderEffectShape(
  groups: ReadonlyArray<Group>,
  typeReferences: ReadonlyArray<EffectTypeReference>,
  outputTypes: Readonly<Record<string, EffectOutputType>> | undefined,
  aliases: ReadonlyArray<Alias>,
) {
  const references = effectTypeReferences(typeReferences)
  const imports = new Set<string>()
  const externalNames = new Set([
    "AppApi",
    "Effect",
    "JsonValue",
    "Stream",
    ...typeReferences.flatMap((reference) => reference.name.match(/^[A-Za-z_$][A-Za-z0-9_$]*/) ?? []),
    ...Object.values(outputTypes ?? {}).flatMap((output) => output.name.match(/^[A-Za-z_$][A-Za-z0-9_$]*/) ?? []),
  ])
  const generatedNames = groups.flatMap((group) => [
    groupShapeName(group),
    ...group.endpoints.flatMap((endpoint) => [
      ...(endpoint.operation.inputMode === "none" ? [] : [`${endpointTypeName(group, endpoint)}Input`]),
      `${endpointTypeName(group, endpoint)}Output`,
      groupShapeTypeName(group, endpoint),
    ]),
  ])
  const collision = generatedNames.find((name) => externalNames.has(name))
  if (collision !== undefined) {
    throw new GenerationError({ reason: `Generated Effect type collides with imported type: ${collision}` })
  }
  // An alias joins the interface of the deepest group above its old path, so code typed against that group keeps
  // compiling; an alias with no such group becomes a field of AppApi.
  type AliasField = { readonly path: ReadonlyArray<string>; readonly value: string; readonly alias: Alias }
  const groupAliases = new Map<Group, Array<AliasField>>()
  const rootAliases: Array<AliasField> = []
  for (const alias of aliases) {
    const value = `${groupShapeTypeName(alias.group, alias.endpoint)}<E>`
    const owner = groups
      .filter(
        (group) =>
          group.path.length > 0 &&
          group.path.length < alias.from.length &&
          group.path.every((name, index) => alias.from[index] === name),
      )
      .toSorted((a, b) => b.path.length - a.path.length)[0]
    if (owner === undefined) {
      rootAliases.push({ path: alias.from, value, alias })
      continue
    }
    groupAliases.set(owner, [
      ...(groupAliases.get(owner) ?? []),
      { path: alias.from.slice(owner.path.length), value, alias },
    ])
  }
  const rootNames = new Set(
    groups.flatMap((group) => group.endpoints.map((endpoint) => [...group.path, ...endpoint.clientPath][0])),
  )
  const unowned = rootAliases.find((item) => rootNames.has(item.path[0]))
  if (unowned !== undefined) {
    throw new GenerationError({ reason: `Client alias has no group to join: ${unowned.alias.from.join(".")}` })
  }
  const aliasTypes: Array<{ readonly name: string; readonly target: string; readonly generic?: true }> =
    aliases.flatMap((alias) => {
      const from = `${identifierPart(alias.fromGroup)}${alias.endpoint.clientPath.map(identifierPart).join("")}`
      const to = endpointTypeName(alias.group, alias.endpoint)
      return [
        ...(alias.endpoint.operation.inputMode === "none" ? [] : [{ name: `${from}Input`, target: `${to}Input` }]),
        { name: `${from}Output`, target: `${to}Output` },
        { name: `${from}Operation`, target: `${to}Operation`, generic: true as const },
      ]
    })
  // A group whose endpoints all moved into one group keeps its interface name as an alias of that group's.
  for (const fromGroup of new Set(aliases.map((alias) => alias.fromGroup))) {
    if (groups.some((group) => group.identifier === fromGroup)) continue
    const moved = aliases.filter((alias) => alias.fromGroup === fromGroup)
    const target = moved[0].group
    if (moved.some((alias) => alias.group !== target)) continue
    aliasTypes.push({ name: `${identifierPart(fromGroup)}Api`, target: groupShapeName(target), generic: true })
  }
  const takenNames = new Set([...externalNames, ...generatedNames])
  for (const { name } of aliasTypes) {
    if (takenNames.has(name)) throw new GenerationError({ reason: `Client type alias collision: ${name}` })
    takenNames.add(name)
  }
  const renderedAliasTypes = aliasTypes.map(
    (item) =>
      `${deprecatedTypeAliasDoc(item.target)}\nexport type ${item.name}${item.generic ? "<E = never>" : ""} = ${item.target}${item.generic ? "<E>" : ""}`,
  )
  const endpointTypes = groups.map((group) => {
    const endpoints = group.endpoints.map((endpoint) => {
      const prefix = endpointTypeName(group, endpoint)
      const input = endpoint.input
        .map((field) => {
          const schema = effectInputSchema(endpoint, field)
          if (schema === undefined) {
            throw new GenerationError({
              reason: `Missing Effect input schema: ${endpoint.group}.${endpoint.endpoint.identifier}.${field.name}`,
            })
          }
          return `readonly ${JSON.stringify(field.name)}${field.optional ? "?" : ""}: ${effectType(schema, references, imports)}`
        })
        .join("; ")
      const inputType = endpoint.operation.inputMode === "none" ? "" : `export type ${prefix}Input = { ${input} }`
      const output = effectOutputSchema(endpoint)
      const override = outputTypes?.[clientOperationKey(group, endpoint)]
      if (override !== undefined) imports.add(override.import)
      const outputType = `export type ${prefix}Output = ${override?.name ?? (output === undefined ? "void" : effectType(output, references, imports))}`
      return [
        endpoint.operation.inputMode === "none" ? "" : inputType,
        outputType,
        `export type ${groupShapeTypeName(group, endpoint)}<E = never> = (${endpoint.operation.inputMode === "none" ? "" : `input${endpoint.operation.inputMode === "optional" ? "?" : ""}: ${prefix}Input`}) => ${endpoint.operation.success === "stream" ? `Stream.Stream<${prefix}Output, E>` : `Effect.Effect<${prefix}Output, E>`}`,
      ]
        .filter(Boolean)
        .join("\n")
    })
    const methods = renderClientTree(
      group.endpoints,
      (endpoint) => `${groupShapeTypeName(group, endpoint)}<E>`,
      (name, value) => `readonly ${JSON.stringify(name)}: ${value}`,
      "\n",
      groupAliases.get(group),
    )
    return `${endpoints.join("\n\n")}\n\nexport interface ${groupShapeName(group)}<E = never> {\n${methods}\n}`
  })
  const clientFields = renderGroupTree(
    groups,
    (group) =>
      group.endpoints[0]?.topLevel
        ? {
            fields: renderClientTree(
              group.endpoints,
              (endpoint) => `${groupShapeTypeName(group, endpoint)}<E>`,
              (name, value) => `readonly ${JSON.stringify(name)}: ${value}`,
              "\n",
            ),
          }
        : { whole: `${groupShapeName(group)}<E>` },
    (name, value) => `readonly ${JSON.stringify(name)}: ${value}`,
    (wholes, fields) => [...wholes, ...(fields.length === 0 ? [] : [`{\n${fields.join("\n")}\n}`])].join(" & "),
    "\n",
  )
  const rootAliasFields = renderClientTree(
    [],
    () => "",
    (name, value) => `readonly ${JSON.stringify(name)}: ${value}`,
    "\n",
    rootAliases,
  )
  const declarations = [...endpointTypes, ...renderedAliasTypes]
  const jsonValue = declarations.some((declaration) => declaration.includes("JsonValue"))
    ? [
        "export type JsonValue = null | boolean | number | string | ReadonlyArray<JsonValue> | { readonly [key: string]: JsonValue }",
      ]
    : []
  return `// Generated by @mdevs/mai-httpapi-codegen. Do not edit.
import type { Effect, Stream } from "effect"
${[...imports].join("\n")}

${[...jsonValue, ...declarations].join("\n\n")}

export interface AppApi<E = never> {
${[clientFields, rootAliasFields].filter(Boolean).join("\n")}
}
`
}

export function effectTypeReferences(input: ReadonlyArray<EffectTypeReference>) {
  const names = new Map<string, ResolvedEffectTypeReference>()
  const asts = new Map<SchemaAST.AST, ResolvedEffectTypeReference>()
  for (const reference of input) {
    if (SchemaAST.resolveIdentifier(reference.schema.ast) === undefined) continue
    const projected = Schema.toType(reference.schema)
    const document = toCodeDocument(SchemaRepresentation.toRepresentations([codegenAst(projected.ast)]))
    const name = document.codes[0]?.Type
    const rawType =
      name === undefined ? undefined : document.references.nonRecursives.find((item) => item.$ref === name)?.code.Type
    const type = rawType === undefined ? undefined : normalizeType(rawType)
    const value = { name: reference.name, import: reference.import, ast: reference.schema.ast, type }
    asts.set(reference.schema.ast, value)
    asts.set(projected.ast, value)
    if (name === undefined || type === undefined || !/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name)) continue
    const previous = names.get(name)
    if (previous !== undefined) {
      if (previous.ast !== reference.schema.ast) {
        throw new GenerationError({ reason: `Conflicting Effect type reference: ${name}` })
      }
      continue
    }
    names.set(name, value)
  }
  return { names, asts }
}

export function effectType(
  schema: Schema.Top,
  references: ReturnType<typeof effectTypeReferences>,
  imports: Set<string>,
) {
  const projected = Schema.toType(schema)
  const direct = references.asts.get(schema.ast) ?? references.asts.get(projected.ast)
  if (direct !== undefined) {
    imports.add(direct.import)
    return direct.name
  }
  const document = toCodeDocument(SchemaRepresentation.toRepresentations([codegenAst(projected.ast)]))
  const source = new Map(document.references.nonRecursives.map((reference) => [reference.$ref, reference.code.Type]))
  const expand = (type: string, seen = new Set<string>()): string => {
    for (const [name, value] of source) {
      const pattern = new RegExp(
        `(?<![A-Za-z0-9_$.'"])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z0-9_$.'"])`,
        "g",
      )
      if (!pattern.test(type)) continue
      // Optional/encoded occurrences can acquire a numeric suffix. Reuse the named
      // type only when its definition matches; a suffix can also denote a different shape.
      const candidate = references.names.get(name.replace(/_\d+$/, ""))
      const reference = references.names.get(name) ?? (candidate?.type === value ? candidate : undefined)
      if (reference !== undefined) {
        imports.add(reference.import)
        type = type.replace(pattern, reference.name)
        continue
      }
      if (seen.has(name)) continue
      type = type.replace(pattern, `(${expand(value, new Set([...seen, name]))})`)
    }
    return type
  }
  const expanded = normalizeType(expand(document.codes[0].Type))
  if (expanded.includes("DateTime.")) imports.add('import type { DateTime } from "effect"')
  if (expanded.includes("Schema.")) imports.add('import type { Schema } from "effect"')
  return expanded
}

export function effectInputSchema(endpoint: Endpoint, field: InputField): Schema.Top | undefined {
  const schema =
    field.source === "params"
      ? endpoint.params
      : field.source === "query"
        ? endpoint.query
        : field.source === "headers"
          ? endpoint.headers
          : endpoint.payloads[0]
  if (schema === undefined) return undefined
  if (isOpaquePayload(endpoint) && field.source === "payload") return schema
  const ast = Schema.toType(schema).ast
  if (!SchemaAST.isObjects(ast)) return undefined
  const property = ast.propertySignatures.find((property) => property.name === field.name)
  return property === undefined ? undefined : Schema.make<Schema.Top>(property.type)
}

export function effectOutputSchema(endpoint: Endpoint): Schema.Top | undefined {
  const schema = endpoint.successes[0]
  if (HttpApiSchema.isNoContent(schema.ast)) return undefined
  if (isStreamSchema(schema)) {
    if (schema._tag === "StreamUint8Array") return Schema.Uint8Array
    return schema.sseMode === "data" ? streamDataSchema(schema) : Schema.make<Schema.Top>(schema.events.ast)
  }
  if (!endpoint.unwrapData) return schema
  const ast = Schema.toType(schema).ast
  if (!SchemaAST.isObjects(ast)) return undefined
  const data = ast.propertySignatures.find((property) => property.name === "data")
  return data === undefined ? undefined : Schema.make<Schema.Top>(data.type)
}

export function groupShapeName(group: Group) {
  return `${identifierPart(group.identifier)}Api`
}

// Generated symbol names derive from group and endpoint identity, never from traversal
// position, so adding an endpoint or group cannot rename unrelated generated code.
// Uniqueness is validated by compile (groupTypeNames/endpointTypeNames).
export function groupTypeName(group: Group) {
  return identifierPart(group.identifier)
}

export function endpointTypeName(group: Group, endpoint: Endpoint) {
  return `${groupTypeName(group)}${endpoint.clientPath.map(identifierPart).join("")}`
}

export function endpointAdapterName(group: Group, endpoint: Endpoint) {
  return `Endpoint${endpointTypeName(group, endpoint)}`
}

export function groupShapeTypeName(group: Group, endpoint: Endpoint) {
  return `${endpointTypeName(group, endpoint)}Operation`
}

export function assertPromiseEndpoint(endpoint: Endpoint) {
  const name = `${endpoint.group}.${endpoint.endpoint.identifier}`
  const payload = endpoint.payloads[0]
  const payloadEncoding =
    payload === undefined
      ? undefined
      : (resolveHttpApiEncoding(payload.ast)?._tag ??
        (HttpMethod.hasBody(endpoint.endpoint.method) ? "Json" : "FormUrlEncoded"))
  if (payloadEncoding !== undefined && payloadEncoding !== "Json" && payloadEncoding !== "Uint8Array") {
    throw new GenerationError({ reason: `Unsupported Promise payload encoding: ${name}` })
  }
  const success = endpoint.successes[0]
  if (isStreamSchema(success)) {
    if (
      success._tag !== "StreamSse" ||
      success.sseMode !== "data" ||
      !SchemaAST.isNever(Schema.toType(success.error).ast)
    ) {
      throw new GenerationError({ reason: `Unsupported Promise stream: ${name}` })
    }
  } else if (!HttpApiSchema.isNoContent(success.ast)) {
    const encoding = resolveHttpApiEncoding(success.ast)?._tag ?? "Json"
    if (encoding !== "Json" && encoding !== "Uint8Array") {
      throw new GenerationError({ reason: `Unsupported Promise success encoding: ${name}` })
    }
  }
  for (const error of endpoint.errors) {
    if (declaredErrorFields(error.schema) === undefined) {
      throw new GenerationError({ reason: `Promise error must have a literal discriminator: ${name}` })
    }
    if ((resolveHttpApiEncoding(error.schema.ast)?._tag ?? "Json") !== "Json") {
      throw new GenerationError({ reason: `Unsupported Promise error encoding: ${name}` })
    }
  }
}

export function operations(groups: ReadonlyArray<Group>) {
  return groups.flatMap((group) => group.endpoints.map((endpoint) => endpoint.operation))
}

export function promiseOperations(groups: ReadonlyArray<Group>) {
  return groups.flatMap((group) =>
    group.endpoints.map((endpoint) => ({
      ...endpoint.operation,
      input: promiseInput(endpoint).map(({ name, source }) => ({ name, source })),
      inputMode: promiseInputMode(endpoint),
    })),
  )
}

export function renderEffectFiles(groups: ReadonlyArray<Group>, aliases: ReadonlyArray<Alias>): Output["files"] {
  return [
    ...groups.map((group) => ({ path: `${group.module}.ts`, content: renderGroup(group) })),
    {
      path: "client-error.ts",
      content:
        'import { Schema } from "effect"\n\nexport class ClientError extends Schema.TaggedError<ClientError>()("ClientError", {\n  cause: Schema.Defect(),\n}) {}\n',
    },
    { path: "client.ts", content: renderClient(groups, aliases) },
    {
      path: "index.ts",
      content: 'export { ClientError } from "./client-error.js"\nexport * as MaiCode from "./client.js"\n',
    },
  ]
}

export function renderImportedEffectFiles(
  groups: ReadonlyArray<Group>,
  aliases: ReadonlyArray<Alias>,
  options:
    | { readonly module: string; readonly api: string; readonly shapeModule?: string }
    | { readonly module: string; readonly group: string; readonly shapeModule?: string }
    | {
        readonly module: string
        readonly endpoints: Readonly<Record<string, string>>
        readonly shapeModule?: string
      },
): Output["files"] {
  // An imported Api or group keeps its source group names; a projection rebuilds groups under their client names.
  const rawKey = (group: Group) => JSON.stringify("endpoints" in options ? group.identifier : group.sourceIdentifier)
  const adapters = groups.map((group) => {
    const rawGroup = group.endpoints[0]?.topLevel ? "RawClient" : `RawClient[${rawKey(group)}]`
    const methods = group.endpoints.map((item) => {
      const prefix = endpointTypeName(group, item)
      const adapter = endpointAdapterName(group, item)
      const schemaBySource = {
        params: item.params,
        query: item.query,
        headers: item.headers,
        payload: item.payloads[0],
      }
      const request = (["params", "query", "headers", "payload"] as const)
        .map((source) =>
          renderEffectRequestPart(
            item.input,
            item.operation.inputMode,
            source,
            isOpaquePayload(item),
            schemaBySource[source] !== undefined,
          ),
        )
        .filter((part): part is string => part !== undefined)
        .join(", ")
      const input = item.input
        .map(
          (field) =>
            `readonly ${JSON.stringify(field.name)}${field.optional ? "?" : ""}: ${prefix}Request[${JSON.stringify(field.source)}]${isOpaquePayload(item) && field.source === "payload" ? "" : `[${JSON.stringify(field.name)}]`}`,
        )
        .join("; ")
      const argument =
        item.operation.inputMode === "none"
          ? ""
          : `input${item.operation.inputMode === "optional" ? "?" : ""}: ${prefix}Input`
      // HttpApiClient distributes union payloads into union request objects, while rebuilding a flattened input
      // produces one object containing a union value. The shapes are equivalent but TypeScript cannot correlate them.
      const rawCall = `raw[${JSON.stringify(item.endpoint.identifier)}]({ ${request} }${isOpaquePayload(item) ? ` as ${prefix}Request` : ""})`
      const mapped = `${rawCall}.pipe(Effect.mapError(mapClientError)${item.unwrapData ? ", Effect.map((value) => value.data)" : ""})`
      const result =
        item.operation.success === "stream"
          ? `Stream.unwrap(${rawCall}.pipe(Effect.mapError(mapClientError), Effect.map((stream) => stream.pipe(Stream.mapError(mapClientError)))))`
          : mapped
      const output =
        options.shapeModule === undefined
          ? result
          : `${item.operation.success === "stream" ? "preserveStream" : "preserveEffect"}<${prefix}Output>()(${result})`
      const declarations =
        options.shapeModule === undefined && item.operation.inputMode !== "none"
          ? `type ${prefix}Request = Parameters<${rawGroup}[${JSON.stringify(item.endpoint.identifier)}]>[0]\ntype ${prefix}Input = { ${input} }\n`
          : isOpaquePayload(item)
            ? `type ${prefix}Request = Parameters<${rawGroup}[${JSON.stringify(item.endpoint.identifier)}]>[0] & { readonly responseMode?: "decoded-only" }\n`
            : ""
      return `${declarations}const ${adapter} = (raw: ${rawGroup}) => (${argument}) => ${output}`
    })
    const fields = renderClientTree(
      group.endpoints,
      (item) => `${endpointAdapterName(group, item)}(raw)`,
      (name, value) => `${JSON.stringify(name)}: ${value}`,
      ", ",
    )
    return `${methods.join("\n\n")}\n\nconst adaptGroup${groupTypeName(group)} = (raw: ${rawGroup}) => ({ ${fields} })`
  })
  const fields = renderGroupTree(
    groups,
    (group) =>
      group.endpoints[0]?.topLevel
        ? { fields: `...adaptGroup${groupTypeName(group)}(raw)` }
        : { whole: `adaptGroup${groupTypeName(group)}(raw[${rawKey(group)}])` },
    (name, value) => `${JSON.stringify(name)}: ${value}`,
    spreadObject,
    ", ",
  )
  const usesStream = groups.some((group) => group.endpoints.some((item) => item.operation.success === "stream"))
  const imported = "api" in options
  const projection = imported
    ? undefined
    : "group" in options
      ? renderImportedGroup(options.group)
      : renderImportedProjection(groups, options.endpoints)
  const api = imported ? options.api : "Api"
  const adapterNames = new Set(
    groups.flatMap((group) => group.endpoints.map((endpoint) => endpointAdapterName(group, endpoint))),
  )
  const adapterCollision = (projection?.imports ?? [api]).find((name) => adapterNames.has(name))
  if (adapterCollision !== undefined) {
    throw new GenerationError({
      reason: `Generated Effect adapter collides with imported endpoint: ${adapterCollision}`,
    })
  }
  const imports =
    projection === undefined
      ? `import { ${api} } from ${JSON.stringify(options.module)}`
      : `import { HttpApi, HttpApiClient${"endpoints" in options ? ", HttpApiGroup" : ""} } from "effect/http-api"\nimport { ${projection.imports.join(", ")} } from ${JSON.stringify(options.module)}`
  const httpApiImport = projection === undefined ? 'import { HttpApiClient } from "effect/http-api"\n' : ""
  const shapeTypes = groups.flatMap((group) =>
    group.endpoints.flatMap((endpoint) => [
      ...(endpoint.operation.inputMode === "none" ? [] : [`${endpointTypeName(group, endpoint)}Input`]),
      `${endpointTypeName(group, endpoint)}Output`,
    ]),
  )
  const shapeImport =
    options.shapeModule === undefined
      ? ""
      : `import type { ${shapeTypes.join(", ")} } from ${JSON.stringify(options.shapeModule)}\n`
  const preserve =
    options.shapeModule === undefined
      ? ""
      : `const preserveEffect = <A>() => <Actual extends A, E, R>(effect: Effect.Effect<Actual, E, R> & ([A] extends [Actual] ? unknown : { readonly __generatedOutputWiderThanContract: [expected: Actual, generated: A] })): Effect.Effect<A, E, R> => effect\n${usesStream ? "const preserveStream = <A>() => <Actual extends A, E, R>(stream: Stream.Stream<Actual, E, R> & ([A] extends [Actual] ? unknown : { readonly __generatedOutputWiderThanContract: [expected: Actual, generated: A] })): Stream.Stream<A, E, R> => stream\n" : ""}\n`
  const client = `// Generated by @mdevs/mai-httpapi-codegen. Do not edit.\nimport { Effect${usesStream ? ", Stream" : ""}, Schema } from "effect"\nimport { Sse } from "effect/encoding"\nimport { HttpClientError } from "effect/http"\n${httpApiImport}${imports}\n${shapeImport}import { ClientError } from "./client-error.js"\n\n${projection?.source ?? ""}type RawClient = HttpApiClient.ForApi<typeof ${api}>\n\nconst mapClientError = <E>(error: E) => HttpClientError.isHttpClientError(error) || Schema.isSchemaError(error) || Sse.Retry.is(error) ? new ClientError({ cause: error }) : error\n\n${preserve}${adapters.join("\n\n")}\n\nconst adaptClient = ${aliases.length === 0 ? `(raw: RawClient) => ({ ${fields} })` : `(raw: RawClient) => {\n  const client = { ${fields} }\n  return ${renderAliasedClient(groups, aliases, "client")}\n}`}\n\nexport const make = (options?: { readonly baseUrl?: URL | string }) => HttpApiClient.make(${api}, options).pipe(Effect.map(adaptClient))\n`
  return [
    {
      path: "client-error.ts",
      content:
        'import { Schema } from "effect"\n\nexport class ClientError extends Schema.TaggedError<ClientError>()("ClientError", {\n  cause: Schema.Defect(),\n}) {}\n',
    },
    { path: "client.ts", content: client },
    {
      path: "index.ts",
      content: 'export { ClientError } from "./client-error.js"\nexport * as MaiCode from "./client.js"\n',
    },
  ]
}

export function renderImportedGroup(group: string) {
  return {
    imports: [group],
    source: `const Api = HttpApi.make("generated").add(${group})\n\n`,
  }
}

export function renderImportedProjection(groups: ReadonlyArray<Group>, endpoints: Readonly<Record<string, string>>) {
  const imports = groups.flatMap((group) =>
    group.endpoints.map((endpoint) => {
      const name = endpoints[`${group.identifier}.${endpoint.endpoint.identifier}`]
      if (name === undefined) {
        throw new GenerationError({
          reason: `Missing imported endpoint: ${group.identifier}.${endpoint.endpoint.identifier}`,
        })
      }
      return name
    }),
  )
  const source = `const Api = HttpApi.make("generated").${groups
    .map((group) => {
      const options = group.endpoints[0]?.topLevel ? ", { topLevel: true }" : ""
      return `add(HttpApiGroup.make(${JSON.stringify(group.identifier)}${options})${group.endpoints.map((endpoint) => `.add(${endpoints[`${group.identifier}.${endpoint.endpoint.identifier}`]})`).join("")})`
    })
    .join(".")}\n\n`
  return { imports: [...new Set(imports)], source }
}

export function renderGroup(group: Group) {
  const slots: Array<Slot> = []
  const adapters: Array<string> = []
  const endpointSources = group.endpoints.map((operation) => {
    const {
      endpoint,
      errors,
      headers: endpointHeaders,
      params: endpointParams,
      payloads: endpointPayloads,
      query: endpointQuery,
      successes,
    } = operation
    const prefix = `Endpoint${operation.clientPath.map(identifierPart).join("")}`
    const params = addSlot(endpointParams, `${prefix}Params`)
    const query = addSlot(endpointQuery, `${prefix}Query`)
    const headers = addSlot(endpointHeaders, `${prefix}Headers`)
    const payloads = endpointPayloads.map((schema, index) => addSlot(schema, `${prefix}Payload${index}`)!)
    const success = renderSuccess(successes[0], `${prefix}Success`)
    const errorSlots = errors.map((error, index) => addSlot(error.schema, `${prefix}Error${index}`)!)
    const options = [
      params === undefined ? undefined : `params: ${params.name}`,
      query === undefined ? undefined : `query: ${query.name}`,
      headers === undefined ? undefined : `headers: ${headers.name}`,
      payloads.length === 0
        ? undefined
        : `payload: ${payloads.length === 1 ? payloads[0].name : `[${payloads.map((slot) => slot.name).join(", ")}]`}`,
      `success: ${success.source}`,
      errorSlots.length === 0
        ? undefined
        : `error: ${errorSlots.length === 1 ? errorSlots[0].name : `[${errorSlots.map((slot) => slot.name).join(", ")}]`}`,
    ].filter((option): option is string => option !== undefined)
    const schemaBySource = { params, query, headers, payload: payloads[0] }
    const inputType = operation.input
      .map((field) => {
        const slot = schemaBySource[field.source]
        if (slot === undefined) {
          throw new GenerationError({ reason: `Missing input schema: ${group.identifier}.${endpoint.identifier}` })
        }
        return `readonly ${JSON.stringify(field.name)}${field.optional ? "?" : ""}: ${isOpaquePayload(operation) && field.source === "payload" ? `typeof ${slot.name}.Type` : `(typeof ${slot.name}.Type)[${JSON.stringify(field.name)}]`}`
      })
      .join("; ")
    const argument =
      operation.operation.inputMode === "none"
        ? ""
        : `input${operation.operation.inputMode === "optional" ? "?" : ""}: ${prefix}Input`
    const request = (["params", "query", "headers", "payload"] as const)
      .map((source) =>
        renderEffectRequestPart(
          operation.input,
          operation.operation.inputMode,
          source,
          isOpaquePayload(operation),
          schemaBySource[source] !== undefined,
        ),
      )
      .filter((part): part is string => part !== undefined)
      .join(", ")
    const declared = [...errorSlots, ...(success.streamError === undefined ? [] : [success.streamError])]
    const declaredSchema =
      declared.length === 0 ? "Schema.Never" : `Schema.Union([${declared.map((slot) => slot.name).join(", ")}])`
    const opaquePayload = isOpaquePayload(operation)
    // HttpApiClient distributes union payloads into union request objects, while rebuilding a flattened input
    // produces one object containing a union value. The shapes are equivalent but TypeScript cannot correlate them.
    const rawCall = `raw[${JSON.stringify(endpoint.identifier)}]({ ${request} }${opaquePayload ? ` as ${prefix}Request` : ""})`
    const mapped = `${rawCall}.pipe(Effect.mapError(map${prefix}Error)${operation.unwrapData ? ", Effect.map((value) => value.data)" : ""})`
    const inputDeclaration =
      operation.operation.inputMode === "none"
        ? ""
        : `${opaquePayload ? `type ${prefix}Request = Parameters<RawGroup[${JSON.stringify(endpoint.identifier)}]>[0] & { readonly responseMode?: "decoded-only" }\n` : ""}type ${prefix}Input = { ${inputType} }\n`
    adapters.push(
      `${inputDeclaration}const ${prefix}DeclaredError = ${declaredSchema}\nconst map${prefix}Error = (error: unknown) => HttpClientError.isHttpClientError(error) || Schema.isSchemaError(error) || Sse.Retry.is(error) ? new ClientError({ cause: error }) : Schema.is(${prefix}DeclaredError)(error) ? error : new ClientError({ cause: error })\nconst ${prefix} = (raw: RawGroup) => (${argument}) => ${operation.operation.success === "stream" ? `Stream.unwrap(${rawCall}.pipe(Effect.mapError(map${prefix}Error), Effect.map((stream) => stream.pipe(Stream.mapError(map${prefix}Error)))))` : mapped}`,
    )
    return `HttpApiEndpoint.make(${JSON.stringify(endpoint.method)})(${JSON.stringify(endpoint.identifier)}, ${JSON.stringify(endpoint.path)}, { ${options.join(", ")} })`
  })

  function addSlot(schema: Schema.Top | undefined, name: string) {
    if (schema === undefined) return undefined
    const slot = { name, schema }
    slots.push(slot)
    return slot
  }

  function renderSuccess(schema: Schema.Top, name: string) {
    if (!isStreamSchema(schema)) return { source: addSlot(schema, name)!.name }
    const status = resolveHttpApiStatus(schema.ast) ?? 200
    const annotate = status === 200 ? "" : `.pipe(HttpApiSchema.status(${status}))`
    if (schema._tag === "StreamUint8Array") {
      return {
        source: `HttpApiSchema.StreamUint8Array({ contentType: ${JSON.stringify(schema.contentType)} })${annotate}`,
      }
    }
    const value = addSlot(
      schema.sseMode === "data" ? streamDataSchema(schema) : Schema.make<Schema.Top>(schema.events.ast),
      `${name}${schema.sseMode === "data" ? "Data" : "Events"}`,
    )!
    const error = addSlot(schema.error, `${name}Error`)!
    return {
      source: `HttpApiSchema.StreamSse({ ${schema.sseMode}: ${value.name}, error: ${error.name}, contentType: ${JSON.stringify(schema.contentType)} })${annotate}`,
      streamError: error,
    }
  }

  const declarations = renderSchemas(slots)
  const groupSource = `HttpApiGroup.make(${JSON.stringify(group.identifier)}, { topLevel: ${group.endpoints[0]?.topLevel ?? false} })${endpointSources.map((endpoint) => `.add(${endpoint})`).join("")}`
  const usesHttpApiSchema = endpointSources.some((source) => source.includes("HttpApiSchema."))
  const methods = renderClientTree(
    group.endpoints,
    (item) => `Endpoint${item.clientPath.map(identifierPart).join("")}(raw)`,
    (name, value) => `${JSON.stringify(name)}: ${value}`,
    ", ",
  )
  const name = groupTypeName(group)
  const rawGroup = group.endpoints[0]?.topLevel
    ? `HttpApiClient.Client<typeof Group${name}>`
    : `HttpApiClient.Client.Group<typeof Group${name}, never, never>`
  const usesStream = group.endpoints.some((item) => item.operation.success === "stream")
  return `// Generated by @mdevs/mai-httpapi-codegen. Do not edit.\nimport { Effect, Schema${usesStream ? ", Stream" : ""} } from "effect"\nimport { Sse } from "effect/encoding"\nimport { HttpClientError } from "effect/http"\nimport { HttpApiClient, HttpApiEndpoint, HttpApiGroup${usesHttpApiSchema ? ", HttpApiSchema" : ""} } from "effect/http-api"\nimport { ClientError } from "./client-error.js"\n\n${declarations}\n\nexport const Group${name} = ${groupSource}\n\ntype RawGroup = ${rawGroup}\n\n${adapters.join("\n\n")}\n\nexport const adaptGroup${name} = (raw: RawGroup) => ({ ${methods} })\n`
}

export function renderClient(groups: ReadonlyArray<Group>, aliases: ReadonlyArray<Alias>) {
  const imports = groups
    .map(
      (group) =>
        `import { adaptGroup${groupTypeName(group)}, Group${groupTypeName(group)} } from ${JSON.stringify(`./${group.module}`)}`,
    )
    .join("\n")
  const api = `HttpApi.make("generated")${groups.map((group) => `.add(Group${groupTypeName(group)})`).join("")}`
  const fields = renderGroupTree(
    groups,
    (group) => {
      if (!group.endpoints[0]?.topLevel) {
        return { whole: `adaptGroup${groupTypeName(group)}(raw[${JSON.stringify(group.identifier)}])` }
      }
      const raw = `{ ${group.endpoints.map((item) => `${JSON.stringify(item.endpoint.identifier)}: raw[${JSON.stringify(item.endpoint.identifier)}]`).join(", ")} }`
      return { fields: `...adaptGroup${groupTypeName(group)}(${raw})` }
    },
    (name, value) => `${JSON.stringify(name)}: ${value}`,
    spreadObject,
    ", ",
  )
  return `// Generated by @mdevs/mai-httpapi-codegen. Do not edit.\nimport { Effect } from "effect"\nimport { HttpApi, HttpApiClient } from "effect/http-api"\n${imports}\n\nconst Api = ${api}\nconst adaptClient = ${aliases.length === 0 ? `(raw: HttpApiClient.ForApi<typeof Api>) => ({ ${fields} })` : `(raw: HttpApiClient.ForApi<typeof Api>) => {\n  const client = { ${fields} }\n  return ${renderAliasedClient(groups, aliases, "client")}\n}`}\n\nexport const make = (options?: { readonly baseUrl?: URL | string }) =>\n  HttpApiClient.make(Api, options).pipe(Effect.map(adaptClient))\n`
}
