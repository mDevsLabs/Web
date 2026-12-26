import { Schema, SchemaAST, SchemaRepresentation } from "effect"
import { type HttpRouter } from "effect/http"
import { HttpApiEndpoint, HttpApiSchema } from "effect/http-api"
import { toCodeDocument } from "./code-document.js"

import {
  type InputField,
  type Operation,
  GenerationError,
  type Endpoint,
  type Group,
  type Slot,
  type PromiseInputField,
  resolveHttpApiStatus,
  resolveHttpApiEncoding,
} from "./codegen-types.js"

export function mutableType(type: string) {
  return type.replaceAll("ReadonlyArray<", "Array<").replaceAll(/\breadonly\s+/g, "")
}

export function spreadObject(wholes: ReadonlyArray<string>, fields: ReadonlyArray<string>) {
  return `{ ${[...wholes.map((whole) => `...${whole}`), ...fields].join(", ")} }`
}

// Effect 4.2 qualifie les tableaux par `globalThis` et laisse `unknown` dans le
// type généré : le contrat publié par ce paquet reste inchangé.
export function normalizeType(type: string) {
  return type
    .replaceAll("globalThis.ReadonlyArray", "ReadonlyArray")
    .replaceAll("globalThis.Array", "Array")
    .replaceAll("Schema.Json", "JsonValue")
    .replaceAll(/(?<!["'])\bunknown\b(?!["'])/g, "any")
}

export function identifierPart(value: string) {
  const identifier = value
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((part) => `${part[0]?.toUpperCase() ?? ""}${part.slice(1)}`)
    .join("")
  return /^[A-Za-z_$]/.test(identifier) ? identifier : `_${identifier}`
}

export function structuralTypes(
  schemas: ReadonlyArray<Schema.Top>,
  mutable: boolean,
  reservedNames: ReadonlySet<string>,
) {
  if (schemas.length === 0) return { types: [], definitions: [] }
  const representations = SchemaRepresentation.toRepresentations(
    promiseTypeAsts(schemas) as [SchemaAST.AST, ...Array<SchemaAST.AST>],
  )
  const document = toCodeDocument(representations)
  if (document.artifacts.length > 0 || Object.keys(document.references.recursives).length > 0) {
    throw new GenerationError({ reason: "Referenced Promise types are not implemented" })
  }
  const anonymous = new Set(
    Object.entries(representations.references)
      .filter(([, reference]) => {
        if (!("annotations" in reference) || reference.annotations === undefined) return true
        return reference.annotations.identifier === undefined && reference.annotations["~identifier"] === undefined
      })
      .map(([name]) => name),
  )
  const anonymousTypes = new Map(
    document.references.nonRecursives
      .filter((reference) => anonymous.has(reference.$ref))
      .map((reference) => [reference.$ref, reference.code.Type]),
  )
  const inlineAnonymous = expandReferences(anonymousTypes)
  const names = new Map<string, string>()
  const usedNames = new Set(reservedNames)
  const references = document.references.nonRecursives.filter((reference) => !anonymous.has(reference.$ref))
  const referenceNames = new Set(references.map((reference) => reference.$ref))
  for (const reference of references) {
    const seed = identifierPart(reference.$ref)
    const name = uniqueTypeName(seed, usedNames)
    names.set(reference.$ref, name)
    usedNames.add(name)
  }
  const namePattern = referencePattern(names.keys())
  const render = (type: string) => {
    const output = type.replace(namePattern, (reference) => names.get(reference) ?? reference)
    return mutable
      ? mutableType(preserveStringSuggestions(normalizeType(output)))
      : preserveStringSuggestions(normalizeType(output))
  }
  const equivalent = new Map<string, string>()
  for (const reference of references) {
    const base = reference.$ref.replace(/_\d+$/, "")
    const identifier = referenceNames.has(base) ? base : reference.$ref
    const key = `${identifier}\0${render(inlineAnonymous(reference.code.Type))}`
    const existing = equivalent.get(key)
    if (existing !== undefined) {
      names.set(reference.$ref, existing)
      continue
    }
    const name = names.get(reference.$ref)
    if (name === undefined) throw new GenerationError({ reason: `Missing Promise type name: ${reference.$ref}` })
    equivalent.set(key, name)
  }
  const emitted = new Set<string>()
  return {
    types: document.codes.map((code) => render(inlineAnonymous(code.Type))),
    definitions: references.flatMap((reference) => {
      const name = names.get(reference.$ref)
      if (name === undefined) throw new GenerationError({ reason: `Missing Promise type name: ${reference.$ref}` })
      if (emitted.has(name)) return []
      emitted.add(name)
      return [`export type ${name} = ${render(inlineAnonymous(reference.code.Type))}`]
    }),
  }
}

// Replaces every reference to a named type with its parenthesized definition, recursively.
export function expandReferences(references: ReadonlyMap<string, string>) {
  const pattern = referencePattern(references.keys())
  const expand = (type: string, seen: ReadonlySet<string> = new Set()): string =>
    type.replace(pattern, (reference) => {
      if (seen.has(reference)) {
        throw new GenerationError({ reason: `Recursive Promise types are not implemented: ${reference}` })
      }
      return `(${expand(references.get(reference) ?? reference, new Set([...seen, reference]))})`
    })
  return expand
}

// Matches any of the references as a whole token in one pass. Building a RegExp per reference for every type made
// emitting the Server contract cost types x references regexes, hundreds of milliseconds.
export function referencePattern(references: Iterable<string>) {
  const alternatives = Array.from(references, (reference) => reference.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
  if (alternatives.length === 0) return /(?!)/g
  return new RegExp(
    `(?<![A-Za-z0-9_$.'"])(?:${alternatives.toSorted((a, b) => b.length - a.length).join("|")})(?![A-Za-z0-9_$.'"])`,
    "g",
  )
}

export function uniqueTypeName(seed: string, used: ReadonlySet<string>, suffix = 1): string {
  const name = suffix === 1 ? seed : `${seed}${suffix}`
  return used.has(name) ? uniqueTypeName(seed, used, suffix + 1) : name
}

export function structuralType(schema: Schema.Top) {
  const document = toCodeDocument(SchemaRepresentation.toRepresentations([promiseTypeAst(schema)]))
  if (document.artifacts.length > 0 || Object.keys(document.references.recursives).length > 0) {
    throw new GenerationError({ reason: "Referenced Promise types are not implemented" })
  }
  const expand = expandReferences(
    new Map(document.references.nonRecursives.map((reference) => [reference.$ref, reference.code.Type])),
  )
  return preserveStringSuggestions(normalizeType(expand(document.codes[0].Type)))
}

export function includesUndefined(ast: SchemaAST.AST): boolean {
  if (SchemaAST.isUndefined(ast)) return true
  return SchemaAST.isUnion(ast) && ast.types.some(includesUndefined)
}

export function promiseTypeAst(schema: Schema.Top) {
  return codegenAst(schema.ast)
}

export function promiseTypeAsts(schemas: ReadonlyArray<Schema.Top>) {
  return codegenAsts(schemas.map((schema) => schema.ast))
}

export function codegenAst(root: SchemaAST.AST) {
  return codegenAsts([root])[0]
}

export function codegenAsts(roots: ReadonlyArray<SchemaAST.AST>) {
  const cache = new WeakMap<SchemaAST.AST, SchemaAST.AST>()
  const references = new Map<string, SchemaAST.AST>()
  const recur = (ast: SchemaAST.AST): SchemaAST.AST => {
    const cached = cache.get(ast)
    if (cached !== undefined) return cached
    const identifier = SchemaAST.resolveIdentifier(ast)
    const output = normalize(ast)
    const referenceKey =
      identifier === undefined
        ? undefined
        : `${identifier}\0${ast.context?.isOptional === true}\0${ast.context?.isMutable === true}\0${representationEncoding(output)}`
    const reference = referenceKey === undefined ? undefined : references.get(referenceKey)
    if (reference !== undefined) {
      cache.set(ast, reference)
      return reference
    }
    cache.set(ast, output)
    if (referenceKey !== undefined) references.set(referenceKey, output)
    return output
  }
  const normalize = (ast: SchemaAST.AST): SchemaAST.AST => {
    if (SchemaAST.isDeclaration(ast) && ast.annotations?.toCode === undefined) {
      const representation = ast.annotations?.representation
      if (
        typeof representation === "object" &&
        representation !== null &&
        "id" in representation &&
        representation.id === "effect/schema/Json"
      ) {
        return ast.context === undefined
          ? Schema.Json.ast
          : ({ ...Schema.Json.ast, context: ast.context } as SchemaAST.AST)
      }
      if (ast.annotations?.["~constructor"] !== undefined && ast.typeParameters[0] !== undefined) {
        const identifier = SchemaAST.resolveIdentifier(ast)
        const fields = recur(ast.typeParameters[0])
        if (identifier === undefined) return fields
        return Schema.make<Schema.Top>(fields).annotate({ identifier }).ast
      }
    }
    if (!("recur" in ast) || typeof ast.recur !== "function") return ast
    return ast.recur(recur)
  }
  return roots.map(recur)
}

export function preserveStringSuggestions(type: string) {
  return type.replaceAll(/((?:"(?:\\.|[^"\\])*"\s*\|\s*)+)string\b/g, "$1(string & {})")
}

export function normalizePromiseClientContent(content: string, groups: ReadonlyArray<Group>) {
  const endpoints = groups.flatMap((group) => group.endpoints)
  const usesBinary = endpoints.some((endpoint) => isBinarySchema(endpoint.successes[0]))
  const usesWildcard = endpoints.some((endpoint) => promiseWildcardInput(endpoint) !== undefined)

  const sseReady = replaceOne(content, "let next: ReadableStreamReadResult<Uint8Array>", "let next")
  const binaryReady = usesBinary
    ? replaceOne(
        replaceOne(sseReady, "readonly empty: boolean\n}", "readonly empty: boolean\n  readonly binary?: true\n}"),
        "if (descriptor.empty) {",
        "if (descriptor.binary) return new Uint8Array(await response.arrayBuffer()) as A\n    if (descriptor.empty) {",
      )
    : sseReady
  const binaryBodyReady = endpoints.some(isBinaryPayload)
    ? replaceOne(
        replaceOne(
          replaceOne(
            binaryReady,
            "readonly body?: unknown\n",
            "readonly body?: unknown\n  readonly binaryBody?: true\n",
          ),
          'if (descriptor.body !== undefined && !headers.has("content-type")) headers.set("content-type", "application/json")',
          'if (descriptor.body !== undefined && !headers.has("content-type"))\n      headers.set("content-type", descriptor.binaryBody ? "application/octet-stream" : "application/json")',
        ),
        "body: descriptor.body === undefined ? undefined : JSON.stringify(descriptor.body),",
        'body:\n          descriptor.body === undefined\n            ? undefined\n            : descriptor.binaryBody\n              ? (descriptor.body as RequestInit["body"])\n              : JSON.stringify(descriptor.body),',
      )
    : binaryReady
  return usesWildcard
    ? replaceOne(
        binaryBodyReady,
        "function appendQuery(params: URLSearchParams, key: string, value: unknown): void {",
        'function encodePath(value: string): string {\n  return value.split("/").map(encodeURIComponent).join("/")\n}\n\nfunction appendQuery(params: URLSearchParams, key: string, value: unknown): void {',
      )
    : binaryBodyReady
}

export function isBinaryPayload(endpoint: Endpoint) {
  const payload = endpoint.payloads[0]
  return payload !== undefined && resolveHttpApiEncoding(payload.ast)?._tag === "Uint8Array"
}

export function replaceOne(input: string, search: string, replacement: string) {
  if (!input.includes(search))
    throw new GenerationError({ reason: `Missing Promise client template marker: ${search}` })
  return input.replace(search, replacement)
}

export function promiseInput(endpoint: Endpoint): ReadonlyArray<PromiseInputField> {
  const wildcard = promiseWildcardInput(endpoint)
  if (wildcard === undefined) return endpoint.input
  return [...endpoint.input, wildcard]
}

export function promiseInputMode(endpoint: Endpoint): Operation["inputMode"] {
  const input = promiseInput(endpoint)
  if (input.length === 0) return "none"
  return input.every((field) => field.optional) ? "optional" : "required"
}

export function promiseWildcardInput(endpoint: Endpoint): PromiseInputField | undefined {
  if (!endpoint.endpoint.path.includes("*")) return undefined
  if (endpoint.endpoint.path.indexOf("*") !== endpoint.endpoint.path.lastIndexOf("*")) {
    throw new GenerationError({ reason: `Unsupported Promise path wildcard: ${endpoint.endpoint.path}` })
  }
  if (!endpoint.endpoint.path.endsWith("*")) {
    throw new GenerationError({ reason: `Unsupported Promise path wildcard: ${endpoint.endpoint.path}` })
  }
  const name = endpoint.input.some((field) => field.name === "path") ? "wildcard" : "path"
  return { name, source: "wildcard", optional: false }
}

export function isBinarySchema(schema: Schema.Top) {
  return (resolveHttpApiEncoding(schema.ast)?._tag ?? "Json") === "Uint8Array"
}

export function promisePath(path: string, input: ReadonlyArray<InputField>, wildcard?: PromiseInputField) {
  const fields = new Set(input.filter((field) => field.source === "params").map((field) => field.name))
  const segments = (wildcard === undefined ? path : path.slice(0, -1))
    .split(/(:[A-Za-z_][A-Za-z0-9_]*)/g)
    .filter(Boolean)
  const template = segments
    .map((segment) => {
      if (!segment.startsWith(":")) return segment.replaceAll("`", "\\`")
      const name = segment.slice(1)
      if (!fields.has(name)) throw new GenerationError({ reason: `Missing path parameter: ${name}` })
      return `\${encodeURIComponent(input.${name})}`
    })
    .join("")
  return `\`${template}${wildcard === undefined ? "" : `\${encodePath(input.${wildcard.name})}`}\``
}

export function normalizeTransport(
  schema: Schema.Top | undefined,
  source: InputField["source"] | "success" | "error",
  endpoint: HttpApiEndpoint.Top,
  operation: string,
) {
  if (schema === undefined) return undefined
  if (isStreamSchema(schema)) return { schema, effectPortable: true } as const
  if (!metadataPortable(schema.ast, new Set())) {
    throw new GenerationError({ reason: `Unportable schema: ${operation}.${source}` })
  }
  const decoded = Schema.toType(schema)
  if (!isPathInput(endpoint.path)) {
    throw new GenerationError({ reason: `Invalid endpoint path: ${operation}` })
  }
  const rebuilt =
    source === "params"
      ? HttpApiEndpoint.make(endpoint.method)(endpoint.identifier, endpoint.path, {
          params: decoded,
          success: Schema.String,
        })
      : source === "query"
        ? HttpApiEndpoint.make(endpoint.method)(endpoint.identifier, endpoint.path, {
            query: decoded,
            success: Schema.String,
          })
        : source === "headers"
          ? HttpApiEndpoint.make(endpoint.method)(endpoint.identifier, endpoint.path, {
              headers: decoded,
              success: Schema.String,
            })
          : source === "payload"
            ? HttpApiEndpoint.make(endpoint.method)(endpoint.identifier, endpoint.path, {
                payload: decoded,
                success: Schema.String,
              })
            : source === "success"
              ? HttpApiEndpoint.make(endpoint.method)(endpoint.identifier, endpoint.path, { success: decoded })
              : HttpApiEndpoint.make(endpoint.method)(endpoint.identifier, endpoint.path, {
                  success: Schema.String,
                  error: decoded,
                })
  const normalized =
    source === "params"
      ? rebuilt.params
      : source === "query"
        ? rebuilt.query
        : source === "headers"
          ? rebuilt.headers
          : source === "payload"
            ? Array.from(rebuilt.payload.values())[0]?.schemas[0]
            : source === "success"
              ? Array.from(rebuilt.success)[0]
              : Array.from(rebuilt.error)[0]
  if (normalized === undefined) throw new GenerationError({ reason: `Unportable schema: ${operation}.${source}` })
  if (!sameEncoding(schema.ast, normalized.ast)) return { schema, effectPortable: false } as const
  return { schema: decoded, effectPortable: true } as const
}

export function isPathInput(path: string): path is HttpRouter.PathInput {
  return path === "*" || path.startsWith("/")
}

export const encodings = new WeakMap<SchemaAST.AST, string>()

export function sameEncoding(left: SchemaAST.AST, right: SchemaAST.AST): boolean {
  if (!sameRuntimeEncoding(left, right)) return false
  return sameRepresentation(left, right)
}

export function sameRepresentation(left: SchemaAST.AST, right: SchemaAST.AST): boolean {
  return representationEncoding(left) === representationEncoding(right)
}

export function representationEncoding(ast: SchemaAST.AST) {
  const cached = encodings.get(ast)
  if (cached !== undefined) return cached
  const encoded = JSON.stringify(SchemaRepresentation.toJson(SchemaRepresentation.toRepresentation(ast)))
  encodings.set(ast, encoded)
  return encoded
}

export function sameRuntimeEncoding(left: SchemaAST.AST, right: SchemaAST.AST): boolean {
  if (left._tag !== right._tag || left.encoding?.length !== right.encoding?.length) return false
  if (
    left.encoding?.some((link, index) => {
      const other = right.encoding?.[index]
      return other === undefined || !sameRuntimeEncoding(link.to, other.to)
    })
  ) {
    return false
  }
  if (!sameChecks(left.checks, right.checks) || !sameContext(left.context, right.context)) return false
  if (SchemaAST.isSuspend(left) && SchemaAST.isSuspend(right)) {
    return sameRuntimeEncoding(left.thunk(), right.thunk())
  }
  if (SchemaAST.isUnion(left) && SchemaAST.isUnion(right)) {
    return (
      left.types.length === right.types.length &&
      left.types.every((ast, index) => sameRuntimeEncoding(ast, right.types[index]))
    )
  }
  if (SchemaAST.isArrays(left) && SchemaAST.isArrays(right)) {
    return (
      left.elements.length === right.elements.length &&
      left.rest.length === right.rest.length &&
      left.elements.every((ast, index) => sameRuntimeEncoding(ast, right.elements[index])) &&
      left.rest.every((ast, index) => sameRuntimeEncoding(ast, right.rest[index]))
    )
  }
  if (SchemaAST.isObjects(left) && SchemaAST.isObjects(right)) {
    return (
      left.propertySignatures.length === right.propertySignatures.length &&
      left.indexSignatures.length === right.indexSignatures.length &&
      left.propertySignatures.every((field, index) =>
        sameRuntimeEncoding(field.type, right.propertySignatures[index].type),
      ) &&
      left.indexSignatures.every(
        (field, index) =>
          sameRuntimeEncoding(field.parameter, right.indexSignatures[index].parameter) &&
          sameRuntimeEncoding(field.type, right.indexSignatures[index].type),
      )
    )
  }
  return true
}

export function sameChecks(left: SchemaAST.Checks | undefined, right: SchemaAST.Checks | undefined): boolean {
  if (left?.length !== right?.length) return false
  if (left === undefined || right === undefined) return true
  return left.every((check, index) => {
    const other = right[index]
    if (other === undefined || check._tag !== other._tag) return false
    if (check._tag === "Filter" && other._tag === "Filter") {
      return check.run === other.run && check.aborted === other.aborted
    }
    return check._tag === "FilterGroup" && other._tag === "FilterGroup" && sameChecks(check.checks, other.checks)
  })
}

export function sameContext(left: SchemaAST.Context | undefined, right: SchemaAST.Context | undefined) {
  return (
    (left?.isOptional ?? false) === (right?.isOptional ?? false) &&
    (left?.isMutable ?? false) === (right?.isMutable ?? false)
  )
}

export function isFlattenableStruct(schema: Schema.Top) {
  const ast = Schema.toType(schema).ast
  return SchemaAST.isObjects(ast) && ast.indexSignatures.length === 0
}

export function isOpaquePayload(endpoint: Endpoint) {
  const payload = endpoint.payloads[0]
  return payload !== undefined && !isFlattenableStruct(payload)
}

export function inputFields(schema: Schema.Top | undefined, source: InputField["source"], operation: string) {
  if (schema === undefined) return []
  const ast = Schema.toType(schema).ast
  if (!SchemaAST.isObjects(ast) || ast.indexSignatures.length > 0) {
    if (source === "payload") return [{ name: "payload", source, optional: false }] as const
    throw new GenerationError({ reason: `Input schema must be a struct: ${operation}.${source}` })
  }
  return ast.propertySignatures.map((field) => {
    if (typeof field.name !== "string") {
      throw new GenerationError({ reason: `Input field must have a string name: ${operation}.${source}` })
    }
    return {
      name: field.name,
      source,
      optional: SchemaAST.isOptional(field.type),
    }
  })
}

export function responseSchemas(schema: Schema.Top, path: string): Array<readonly [string, Schema.Top]> {
  if (HttpApiSchema.isNoContent(schema.ast)) return []
  if (!isStreamSchema(schema)) return [[path, schema]]
  if (schema._tag === "StreamUint8Array") return []
  const value = schema.sseMode === "data" ? streamDataSchema(schema) : Schema.make<Schema.Top>(schema.events.ast)
  return [
    [`${path}.${schema.sseMode}`, value],
    [`${path}.error`, schema.error],
  ]
}

export function assertPortable(schema: Schema.Top, path: string, portable: Map<SchemaAST.AST, boolean>) {
  const visiting = new Set<SchemaAST.AST>()
  const taggedError = taggedErrorFields(schema)
  const visit = (ast: SchemaAST.AST): boolean => {
    const cached = portable.get(ast)
    if (cached !== undefined) return cached
    if (visiting.has(ast)) return true
    visiting.add(ast)
    const result = visitCurrent(ast)
    visiting.delete(ast)
    portable.set(ast, result)
    return result
  }
  const visitCurrent = (ast: SchemaAST.AST): boolean => {
    if (!annotationsPortable(ast.annotations)) return false
    if (!checksPortable(ast.checks) || ("encodingChecks" in ast && !checksPortable(ast.encodingChecks))) return false
    if (SchemaAST.isDeclaration(ast)) {
      const representation = ast.annotations?.representation
      const supported =
        typeof ast.annotations?.toCode === "function" ||
        (typeof representation === "object" &&
          representation !== null &&
          "id" in representation &&
          typeof representation.id === "string" &&
          representation.id.startsWith("effect/schema/")) ||
        (ast.annotations?.["~constructor"] !== undefined && ast.typeParameters[0] !== undefined)
      return supported && ast.typeParameters.every(visit)
    }
    if (ast.encoding !== undefined && ast.annotations?.toCode === undefined) return false
    if (SchemaAST.isSuspend(ast)) return visit(ast.thunk())
    if (SchemaAST.isUnion(ast)) return ast.types.every(visit)
    if (SchemaAST.isArrays(ast)) {
      return ast.elements.every(visit) && ast.rest.every(visit)
    }
    if (SchemaAST.isObjects(ast)) {
      return (
        ast.propertySignatures.every((field) => visit(field.type)) &&
        ast.indexSignatures.every((index) => visit(index.parameter) && visit(index.type))
      )
    }
    if (SchemaAST.isTemplateLiteral(ast)) return ast.parts.every(visit)
    return true
  }
  if (taggedError !== undefined && SchemaAST.isDeclaration(schema.ast)) {
    if (
      schema.ast.checks !== undefined ||
      ("encodingChecks" in schema.ast && !checksPortable(schema.ast.encodingChecks)) ||
      schema.ast.typeParameters.some((ast) => ast.checks !== undefined) ||
      !schema.ast.typeParameters.every(visit)
    ) {
      throw new GenerationError({ reason: `Unportable schema: ${path}` })
    }
    return
  }
  if (!visit(schema.ast)) throw new GenerationError({ reason: `Unportable schema: ${path}` })
}

export function checksPortable(checks: SchemaAST.Checks | undefined): boolean {
  if (checks === undefined) return true
  return checks.every((check) =>
    check._tag === "Filter"
      ? !check.aborted &&
        check.annotations?.representation !== undefined &&
        serializable(check.annotations.representation) &&
        typeof check.annotations.arbitraryConstraint === "object" &&
        check.annotations.arbitraryConstraint !== null
      : checksPortable(check.checks),
  )
}

export function metadataPortable(ast: SchemaAST.AST, seen: Set<SchemaAST.AST>): boolean {
  if (seen.has(ast)) return true
  seen.add(ast)
  if (!annotationsPortable(ast.annotations) || !checksPortable(ast.checks)) return false
  if ("encodingChecks" in ast && !checksPortable(ast.encodingChecks)) return false
  if (ast.encoding?.some((link) => !metadataPortable(link.to, seen))) return false
  if (SchemaAST.isDeclaration(ast)) return ast.typeParameters.every((item) => metadataPortable(item, seen))
  if (SchemaAST.isSuspend(ast)) return metadataPortable(ast.thunk(), seen)
  if (SchemaAST.isUnion(ast)) return ast.types.every((item) => metadataPortable(item, seen))
  if (SchemaAST.isArrays(ast)) {
    return (
      ast.elements.every((item) => metadataPortable(item, seen)) &&
      ast.rest.every((item) => metadataPortable(item, seen))
    )
  }
  if (SchemaAST.isObjects(ast)) {
    return (
      ast.propertySignatures.every((field) => metadataPortable(field.type, seen)) &&
      ast.indexSignatures.every(
        (field) => metadataPortable(field.parameter, seen) && metadataPortable(field.type, seen),
      )
    )
  }
  return true
}

export function annotationsPortable(annotations: Schema.Annotations.Annotations | undefined) {
  if (annotations === undefined) return true
  return Object.entries(annotations).every(([key, value]) => {
    if (
      [
        "toCodec",
        "toCodecJson",
        "toCodecStringTree",
        "toCodecArbitrary",
        "toArbitrary",
        "toFormatter",
        "toEquivalence",
        "toCode",
        "~constructor",
      ].includes(key)
    ) {
      return true
    }
    return serializable(value)
  })
}

export function serializable(value: unknown): boolean {
  if (value === null || ["string", "number", "boolean"].includes(typeof value)) return true
  if (Array.isArray(value)) return value.every(serializable)
  if (typeof value !== "object") return false
  return Object.values(value).every(serializable)
}

export function taggedErrorFields(schema: Schema.Top) {
  const fields = declaredErrorFields(schema)
  return fields?.key === "_tag" ? fields : undefined
}

export function declaredErrorFields(schema: Schema.Top) {
  if (!SchemaAST.isDeclaration(schema.ast) || schema.ast.annotations?.["~constructor"] === undefined) {
    return undefined
  }
  const fields = schema.ast.typeParameters[0]
  if (!SchemaAST.isObjects(fields) || fields.indexSignatures.length > 0) return undefined
  const key = fields.propertySignatures.find((field) => field.name === "_tag" || field.name === "name")?.name
  if (key !== "_tag" && key !== "name") return undefined
  const tag = fields.propertySignatures.find((field) => field.name === key)?.type
  if (tag === undefined || !SchemaAST.isLiteral(tag) || typeof tag.literal !== "string") return undefined
  return {
    key,
    tag: tag.literal,
    identifier: SchemaAST.resolveIdentifier(schema.ast) ?? tag.literal,
    fields: fields.propertySignatures.flatMap((field) =>
      field.name === key || typeof field.name !== "string"
        ? []
        : [[field.name, Schema.make<Schema.Top>(field.type), SchemaAST.isOptional(field.type)] as const],
    ),
  }
}

export function isDataEnvelope(schema: Schema.Top) {
  if (isStreamSchema(schema) || HttpApiSchema.isNoContent(schema.ast)) return false
  const ast = Schema.toType(schema).ast
  return (
    SchemaAST.isObjects(ast) &&
    ast.indexSignatures.length === 0 &&
    ast.propertySignatures.length === 1 &&
    ast.propertySignatures[0]?.name === "data"
  )
}

export function isStreamSchema(
  schema: Schema.Top,
): schema is Exclude<HttpApiSchema.StreamSchema, HttpApiSchema.StreamNdjson<Schema.Top>> {
  return "_tag" in schema && (schema._tag === "StreamSse" || schema._tag === "StreamUint8Array")
}

export function streamDataSchema(schema: Extract<HttpApiSchema.StreamSchema, { readonly _tag: "StreamSse" }>) {
  return Schema.make<Schema.Top>(streamDataAst(Schema.toType(schema.events).ast))
}

export function streamEncodedDataSchema(schema: Extract<HttpApiSchema.StreamSchema, { readonly _tag: "StreamSse" }>) {
  // oxlint-disable-next-line no-restricted-globals -- Effect exposes this runtime helper without a public type.
  const replaceEncoding: unknown = Reflect.get(SchemaAST, "replaceEncoding")
  if (typeof replaceEncoding !== "function") throw new GenerationError({ reason: "Invalid SSE data schema" })
  const ast: unknown = replaceEncoding(streamDataAst(schema.events.ast), undefined)
  if (!SchemaAST.isAST(ast)) throw new GenerationError({ reason: "Invalid SSE data schema" })
  return Schema.toEncoded(Schema.make<Schema.Top>(ast))
}

export function streamDataAst(ast: SchemaAST.AST) {
  if (!SchemaAST.isObjects(ast)) throw new GenerationError({ reason: "Invalid SSE data schema" })
  const data = ast.propertySignatures.find((field) => field.name === "data")?.type
  if (data === undefined) throw new GenerationError({ reason: "Invalid SSE data schema" })
  return data
}

export function streamEffectPortable(schema: Schema.Top) {
  if (!isStreamSchema(schema) || schema._tag === "StreamUint8Array" || schema.sseMode === "events") return true
  const rebuilt = HttpApiSchema.StreamSse({
    data: streamDataSchema(schema),
    error: schema.error,
    contentType: schema.contentType,
  })
  return sameEncoding(schema.events.ast, rebuilt.events.ast)
}

export function renderEffectRequestPart(
  input: Endpoint["input"],
  mode: Operation["inputMode"],
  source: InputField["source"],
  opaquePayload: boolean,
  present = false,
) {
  const fields = input.filter((field) => field.source === source)
  if (fields.length === 0) return present ? `${source}: { }` : undefined
  const access = (name: string) => `input${mode === "optional" ? "?." : ""}[${JSON.stringify(name)}]`
  if (opaquePayload && source === "payload") return `${source}: ${access(fields[0].name)}`
  return `${source}: { ${fields.map((field) => `${JSON.stringify(field.name)}: ${access(field.name)}`).join(", ")} }`
}

export function renderSchemas(slots: ReadonlyArray<Slot>) {
  if (slots.length === 0) return ""
  const classes = new Map(
    slots.flatMap((slot, index) => {
      const tagged = taggedErrorFields(slot.schema)
      return tagged === undefined ? [] : [[index, tagged] as const]
    }),
  )
  const expanded = [
    ...slots.map((slot, index) => (classes.has(index) ? { name: slot.name, schema: Schema.Never } : slot)),
    ...Array.from(classes.values()).flatMap((tagged, classIndex) =>
      tagged.fields.map(([name, schema]) => ({ name: `Class${classIndex}${name}`, schema })),
    ),
  ]
  const document = toCodeDocument(
    SchemaRepresentation.toRepresentations(
      codegenAsts(
        expanded.map((slot) => slot.schema.annotate({ httpApiStatus: resolveHttpApiStatus(slot.schema.ast) }).ast),
      ) as [SchemaAST.AST, ...Array<SchemaAST.AST>],
    ),
  )
  const artifacts = document.artifacts.flatMap((artifact) => {
    if (artifact._tag === "Import") return [artifact.importDeclaration]
    if (artifact._tag === "Enum") return [artifact.code.runtime]
    return [`const ${artifact.identifier} = ${artifact.code.runtime}`]
  })
  const references = [
    ...document.references.nonRecursives.map(({ $ref, code }) => `const ${$ref} = ${code.runtime}`),
    ...Object.entries(document.references.recursives).map(
      ([$ref, code]) => `type ${$ref} = ${code.Type}\nconst ${$ref}: Schema.Codec<${$ref}> = ${code.runtime}`,
    ),
  ]
  let fieldIndex = slots.length
  const declarations = slots.map((slot, index) => {
    const tagged = classes.get(index)
    if (tagged === undefined) return `const ${slot.name} = ${document.codes[index].runtime}`
    const fields = tagged.fields
      .map(([name]) => `${JSON.stringify(name)}: ${document.codes[fieldIndex++].runtime}`)
      .join(", ")
    const annotations = Object.entries({
      httpApiStatus: resolveHttpApiStatus(slot.schema.ast),
      "~httpApiEncoding": resolveHttpApiEncoding(slot.schema.ast),
    }).filter((entry) => entry[1] !== undefined)
    const annotate =
      annotations.length === 0
        ? ""
        : `.annotate({ ${annotations.map(([key, value]) => `${JSON.stringify(key)}: ${JSON.stringify(value)}`).join(", ")} })`
    return `class ${slot.name}Class extends Schema.TaggedError<${slot.name}Class>(${JSON.stringify(tagged.identifier)})(${JSON.stringify(tagged.tag)}, { ${fields} }) {}\nconst ${slot.name} = ${slot.name}Class${annotate}`
  })
  return [...artifacts, ...references, ...declarations].join("\n\n")
}
