import { Codegen } from "effect"
import type { SchemaRepresentation } from "effect"

// Effect 4.2 a remplacé `SchemaRepresentation.toCodeDocument` par `Codegen.Module`.
// Ce générateur consomme encore la forme « CodeDocument » (code par racine,
// références nommées, artefacts) : on la reconstruit à partir du module rendu.
export interface Code {
  readonly runtime: string
  readonly Type: string
}

export type Artifact =
  | { readonly _tag: "Symbol"; readonly identifier: string; readonly code: Code }
  | { readonly _tag: "Enum"; readonly identifier: string; readonly code: Code }
  | { readonly _tag: "Import"; readonly importDeclaration: string }

export interface CodeDocument {
  readonly codes: ReadonlyArray<Code>
  readonly references: {
    readonly nonRecursives: ReadonlyArray<{ readonly $ref: string; readonly code: Code }>
    readonly recursives: Readonly<Record<string, Code>>
  }
  readonly artifacts: ReadonlyArray<Artifact>
}

// Reproduit la normalisation des noms de références appliquée par `Codegen.Module`.
const identifier = (seed: string) => {
  const out = seed.replace(/[^A-Za-z0-9_$]/gu, "_")
  const first = out[0]
  if (first === undefined) return "_"
  if (first >= "a" && first <= "z") return `${first.toUpperCase()}${out.slice(1)}`
  if (first >= "0" && first <= "9") return `_${out}`
  return out
}

export function toCodeDocument(document: SchemaRepresentation.MultiDocument): CodeDocument {
  const module = new Codegen.Module()
  const rootNames = document.representations.map((_, index) => `__mdevs_root_${index}`)
  const schemas: Record<string, SchemaRepresentation.Representation> = {}
  rootNames.forEach((name, index) => {
    schemas[name] = document.representations[index]
  })
  const bindings = module.addSchemas(schemas, { references: document.references })
  const finalized = module.finalize([...bindings.values()])

  const declarations = new Map<string, Code>()
  for (const declaration of finalized.declarations) {
    const name = finalized.names.get(declaration.binding)
    if (name === undefined) continue
    const type = declaration.fragments.find((fragment) => fragment.startsWith("export type "))
    const runtime = declaration.fragments.find((fragment) => fragment.startsWith("export const "))
    if (type === undefined || runtime === undefined) continue
    declarations.set(name, {
      Type: type.slice(`export type ${name} = `.length),
      runtime: runtime.slice(`export const ${name} = `.length),
    })
  }

  const codeFor = (binding: Codegen.Binding): Code => {
    const name = finalized.names.get(binding)
    const code = name === undefined ? undefined : declarations.get(name)
    if (code === undefined) throw new Error(`Codegen: declaration manquante pour ${binding.preferredName}`)
    return code
  }

  const nonRecursives: Array<{ $ref: string; code: Code }> = []
  const recursives: Record<string, Code> = {}
  for (const [$ref, representation] of Object.entries(document.references)) {
    const binding = finalized.declarations.find(
      (declaration) => declaration.binding.preferredName === identifier($ref),
    )?.binding
    if (binding === undefined) continue
    const name = finalized.names.get(binding) ?? $ref
    const code = declarations.get(name)
    if (code === undefined) continue
    // Une représentation suspendue est une référence récursive : elle doit garder
    // son alias de type en plus de l'instance de schéma.
    if (JSON.stringify(representation).includes('"_tag":"Suspend"')) recursives[name] = code
    else nonRecursives.push({ $ref: name, code })
  }

  const schemaImport = 'import * as Schema from "effect/Schema"'
  const artifacts: Array<Artifact> = finalized.imports
    .filter((line) => line !== schemaImport)
    .map((importDeclaration) => ({ _tag: "Import" as const, importDeclaration }))

  return {
    codes: rootNames.map((name) => codeFor(bindings.get(name)!)),
    references: { nonRecursives, recursives },
    artifacts,
  }
}
