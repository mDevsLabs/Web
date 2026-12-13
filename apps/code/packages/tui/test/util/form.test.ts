import { expect, test } from "bun:test"
import type { FormField, FormValue } from "@mdevs/mai-client"
import {
  formCustom,
  formDisplayValue,
  formInitialValues,
  formLabel,
  formRows,
  formSelected,
  formSetMultiselectCustom,
  formTextual,
  formToggleMultiselect,
  formValidateValue,
  isFormAnswerField,
} from "../../src/util/form"
import type { FormAnswerField } from "../../src/util/form"

const option = {
  key: "choice",
  type: "string",
  options: [{ value: "one", label: "One" }],
  custom: true,
} satisfies FormField
const selection = {
  key: "tags",
  type: "multiselect",
  options: [
    { value: "one", label: "One" },
    { value: "two", label: "Two" },
  ],
  custom: true,
} satisfies FormAnswerField

test("initializes configured and custom defaults", () => {
  expect(
    formInitialValues([
      { key: "mode", type: "string", options: [{ value: "fast", label: "Fast" }], default: "fast" },
      { ...option, key: "note", default: "detailed" },
      { ...option, key: "configured", default: "one" },
      { key: "count", type: "number", default: 0 },
      { key: "authorize", type: "external", url: "https://example.com" },
    ]),
  ).toEqual({
    answers: { mode: "fast", note: "detailed", configured: "one", count: 0 },
    custom: { note: "detailed" },
  })
})

test("validates every supported field constraint", () => {
  const validate = (field: FormAnswerField, value: FormValue | undefined, error: string | undefined) =>
    expect(formValidateValue(field, value)).toBe(error)
  const string = (extra: Partial<Extract<FormAnswerField, { type: "string" }>> = {}) =>
    ({ key: "value", type: "string", ...extra }) satisfies FormAnswerField
  const multi = (extra: Partial<Extract<FormAnswerField, { type: "multiselect" }>> = {}) =>
    ({ key: "value", type: "multiselect", options: [], ...extra }) satisfies FormAnswerField

  validate(string({ required: true }), undefined, "Réponse requise")
  validate(multi({ required: true }), [], "Sélectionnez au moins une option")
  validate(string(), true, "Texte attendu")
  validate(string({ minLength: 3 }), "ab", "Doit contenir au moins 3 caractères")
  validate(string({ maxLength: 2 }), "abc", "Doit contenir au plus 2 caractères")
  validate(string({ pattern: "^a+$" }), "bbb", "Doit correspondre au motif : ^a+$")
  validate(string({ pattern: "[" }), "value", "Motif invalide : [")
  validate(string({ format: "email" }), "invalid", "Adresse e-mail attendue")
  validate(string({ format: "uri" }), "not a URL", "URL attendue")
  validate(string({ format: "date" }), "2025-02-29", "Date attendue (AAAA-MM-JJ)")
  validate(string({ format: "date-time" }), "not a date", "Date et heure attendues")
  validate(string({ options: [{ value: "yes", label: "Yes" }] }), "no", "Sélectionnez une option disponible")
  validate({ key: "value", type: "number" }, Number.NaN, "Nombre attendu")
  validate({ key: "value", type: "integer" }, 1.5, "Nombre entier attendu")
  validate({ key: "value", type: "number", minimum: 2 }, 1, "Doit être au moins 2")
  validate({ key: "value", type: "number", maximum: 2 }, 3, "Doit être au plus 2")
  validate({ key: "value", type: "boolean" }, "yes", "Réponse Oui ou Non attendue")
  validate(multi(), "yes", "Sélections attendues")
  validate(multi({ minItems: 2 }), ["one"], "Sélectionnez au moins 2")
  validate(multi({ maxItems: 1 }), ["one", "two"], "Sélectionnez au plus 1")
  validate(
    multi({ options: [{ value: "one", label: "One" }] }),
    ["two"],
    "Sélectionnez uniquement des options disponibles",
  )
  validate(multi({ custom: true }), ["custom"], undefined)
})

test("shares field classification, rows, selection, and display", () => {
  const text = { key: "name", type: "string", title: "Name" } satisfies FormField
  const external = { key: "authorize", type: "external", url: "https://example.com" } satisfies FormField
  expect([isFormAnswerField(text), isFormAnswerField(external)]).toEqual([true, false])
  expect([formLabel(text), formLabel(external)]).toEqual(["Name", "https://example.com"])
  expect([formTextual(text), formTextual(option), formCustom(option)]).toEqual([true, false, true])
  expect(formRows({ key: "value", type: "boolean" })).toEqual([
    { value: true, label: "Oui" },
    { value: false, label: "Non" },
  ])
  expect(formRows({ ...option, options: [{ value: "one", label: "One", description: "First" }] })).toEqual([
    { value: "one", label: "One", description: "First" },
  ])
  expect(formRows({ key: "value", type: "number" })).toEqual([])
  expect([
    formSelected(selection, "two"),
    formSelected(selection, "custom"),
    formSelected(selection, undefined),
  ]).toEqual([1, 2, 0])
  expect(formDisplayValue(selection, ["one", "custom"], "(none)")).toBe("One, custom")
  expect([formDisplayValue(selection, [], ""), formDisplayValue(selection, [], "(none)")]).toEqual(["", "(none)"])
})

test("updates multiselects without mutating their source", () => {
  const source = ["one", "custom"]
  expect(formToggleMultiselect(source, "one")).toEqual(["custom"])
  expect(formToggleMultiselect(source, "two")).toEqual(["one", "custom", "two"])
  expect(formSetMultiselectCustom(source, "custom", "replacement")).toEqual(["one", "replacement"])
  expect(source).toEqual(["one", "custom"])
})
