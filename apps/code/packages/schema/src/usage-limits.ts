export * as UsageLimits from "./usage-limits.js"

import { Schema } from "effect"
import { Model } from "./model.js"
import { Money } from "./money.js"
import { Provider } from "./provider.js"
import { optional } from "./schema.js"

const Percent = Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 100 }))
const Instant = Schema.Finite.annotate({ description: "Milliseconds since the Unix epoch" })

/** One window of the MaiCode Go allowance. */
export interface Meter extends Schema.Schema.Type<typeof Meter> {}
export const Meter = Schema.Struct({
  /** How much of the window's allowance is used. */
  percent: Percent,
  /** Go refuses requests until the window resets. */
  limited: Schema.Boolean,
  resetsAt: Instant,
}).annotate({ identifier: "UsageLimits.Meter" })

/** The MaiCode Go allowance of a workspace the member subscribes to Go in. */
export interface Go extends Schema.Schema.Type<typeof Go> {}
export const Go = Schema.Struct({
  rolling: Meter,
  weekly: Meter,
  monthly: Meter,
}).annotate({ identifier: "UsageLimits.Go" })

/** A model a budget covers, by the IDs MaiCode knows it by. */
export interface BudgetModel extends Schema.Schema.Type<typeof BudgetModel> {}
export const BudgetModel = Schema.Struct({
  providerID: Provider.ID,
  modelID: Model.ID,
  name: Schema.String,
  /** What a per-model budget's member has spent on this model this month. */
  spent: Money.USD.pipe(optional),
}).annotate({ identifier: "UsageLimits.BudgetModel" })

/** A monthly spend limit the MaiCode Console workspace sets on the member. */
export interface Budget extends Schema.Schema.Type<typeof Budget> {}
export const Budget = Schema.Struct({
  id: Schema.String,
  limit: Money.USD,
  /** The member's spend this month, or the pooled spend of a combined budget; per model, the most on one model. */
  spent: Money.USD,
  /** `each` limits every member separately; `combined` pools everyone's spend against one limit. */
  scope: Schema.Literals(["each", "combined"]),
  /** `set` counts spend across the budget's models; `model` limits each model separately. */
  per: Schema.Literals(["set", "model"]),
  /** `all` covers every model and billable service; `models` covers only `models`. */
  coverage: Schema.Literals(["all", "models"]),
  models: Schema.Array(BudgetModel),
  /** The vendors whose models the budget counts, by name; empty when it doesn't count by vendor. */
  vendors: Schema.Array(Schema.String),
  /** The input price per 1M tokens from which the budget counts a model, when it sets one. */
  inputPriceAtLeast: Money.USDPerMillionTokens.pipe(optional),
  /** The budget counts models picked one by one, rather than by vendor or price. */
  picked: Schema.Boolean,
  /** Everyone in the workspace pools spend against it, so reaching it pauses model use for all of them. */
  shared: Schema.Boolean,
  resetsAt: Instant,
}).annotate({ identifier: "UsageLimits.Budget" })

/** Utilisation réelle de l'IA et des quotas associés au compte mAI connecté. */
export interface AccountUsage extends Schema.Schema.Type<typeof AccountUsage> {}
export const AccountUsage = Schema.Struct({
  tier: Schema.String,
  ai: Schema.Struct({
    tokensUsed: Schema.Finite,
    limit: Schema.Finite,
    percent: Percent,
    resetsAt: Instant,
    weekStart: Instant.pipe(optional),
  }),
  images: Schema.Struct({
    usedToday: Schema.Finite,
    dailyLimit: Schema.Finite,
    percent: Percent,
    resetsAt: Instant.pipe(optional),
  }).pipe(optional),
  speech: Schema.Struct({
    tokensUsed: Schema.Finite,
    limit: Schema.Finite,
    requestsCount: Schema.Finite.pipe(optional),
    transcriptionDailyMinutesLimit: Schema.Finite.pipe(optional),
    percent: Percent,
    resetsAt: Instant.pipe(optional),
  }).pipe(optional),
  storage: Schema.Struct({
    bytesUsed: Schema.Finite,
    bytesLimit: Schema.Finite,
    percent: Percent,
    filesCount: Schema.Finite,
    overLimit: Schema.Boolean,
  }).pipe(optional),
}).annotate({ identifier: "UsageLimits.AccountUsage" })

/** The usage limits of the MaiCode Console workspace a location is signed in to. */
export interface Info extends Schema.Schema.Type<typeof Info> {}
export const Info = Schema.Struct({
  workspace: Schema.Struct({
    id: Schema.String,
    name: Schema.String.pipe(optional),
    /** The member's usage page in MaiCode Console. */
    usageURL: Schema.String,
  }),
  mai: AccountUsage.pipe(optional),
  go: Go.pipe(optional),
  budgets: Schema.Array(Budget),
}).annotate({ identifier: "UsageLimits.Info" })
