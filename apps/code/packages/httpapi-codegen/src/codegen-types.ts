import { Schema, SchemaAST } from "effect"
import { HttpApiEndpoint, HttpApiSchema } from "effect/http-api"

export type InputField = {
  readonly name: string
  readonly source: "params" | "query" | "headers" | "payload"
}

export type OperationInputField = {
  readonly name: string
  readonly source: InputField["source"] | "wildcard"
}

export type Operation = {
  readonly group: string
  readonly name: string
  readonly input: ReadonlyArray<OperationInputField>
  readonly inputMode: "none" | "optional" | "required"
  readonly success: "value" | "void" | "stream"
  readonly errors: ReadonlyArray<string>
}

export type Output = {
  readonly operations: ReadonlyArray<Operation>
  readonly files: ReadonlyArray<{
    readonly path: string
    readonly content: string
  }>
}

export type Contract = {
  readonly groups: ReadonlyArray<Group>
  readonly aliases?: ReadonlyArray<Alias>
}

/** A namespaced endpoint's pre-namespace client path and group, kept as a deprecated alias of its new location. */
export type Alias = {
  readonly from: ReadonlyArray<string>
  readonly to: ReadonlyArray<string>
  readonly fromGroup: string
  readonly group: Group
  readonly endpoint: Endpoint
}

export type EffectTypeReference = {
  readonly schema: Schema.Top
  readonly name: string
  readonly import: string
}

export type EffectOutputType = {
  readonly name: string
  readonly import: string
}

export type ResolvedEffectTypeReference = Omit<EffectTypeReference, "schema"> & {
  readonly ast: SchemaAST.AST
  readonly type: string | undefined
}

export class GenerationError extends Schema.TaggedError<GenerationError>()("GenerationError", {
  reason: Schema.String,
}) {
  override get message() {
    return this.reason
  }
}

export type Endpoint = {
  readonly group: string
  readonly groupPath: ReadonlyArray<string>
  readonly sourceGroup: string
  readonly topLevel: boolean
  readonly endpoint: HttpApiEndpoint.Top
  readonly params: Schema.Top | undefined
  readonly query: Schema.Top | undefined
  readonly headers: Schema.Top | undefined
  readonly payloads: ReadonlyArray<Schema.Top>
  readonly operation: Operation
  readonly clientPath: readonly [string, ...Array<string>]
  readonly input: ReadonlyArray<InputField & { readonly optional: boolean }>
  readonly unwrapData: boolean
  readonly errors: ReadonlyArray<{ readonly status: number; readonly schema: Schema.Top }>
  readonly successes: ReadonlyArray<Schema.Top>
  readonly effectPortable: boolean
}

export type Group = {
  readonly identifier: string
  /** Where the group's methods live on the client; empty for top-level groups outside a namespace. */
  readonly path: ReadonlyArray<string>
  readonly sourceIdentifier: string
  readonly module: string
  readonly endpoints: ReadonlyArray<Endpoint>
}

export type Slot = {
  readonly name: string
  readonly schema: Schema.Top
}

export type PromiseInputField =
  | (InputField & { readonly optional: boolean })
  | { readonly name: string; readonly source: "wildcard"; readonly optional: false }

export const resolveHttpApiStatus = (ast: SchemaAST.AST) =>
  SchemaAST.resolveAt<number>("httpApiStatus")(ast) ??
  (ast.checks === undefined ? ast.context?.annotations?.httpApiStatus : undefined)
export const resolveHttpApiEncoding = SchemaAST.resolveAt<HttpApiSchema.Encoding>("~httpApiEncoding")
export const Manifest = Schema.fromJsonString(Schema.Array(Schema.String))
export const manifestName = ".httpapi-codegen.json"
