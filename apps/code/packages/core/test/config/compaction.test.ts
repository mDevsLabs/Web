import { TestAI } from "../../../ai/test/lib/testing"
import { describe, expect } from "bun:test"
import { StreamEvent } from "@mdevs/mai-ai/effect"
import { ChatCompletions } from "@mdevs/mai-ai/apis"
import { Bus } from "@mdevs/mai-core/bus"
import { Config } from "@mdevs/mai-core/config"
import { ConfigIntegration } from "@mdevs/mai-core/config/integration"
import { AppNodeBuilder } from "@mdevs/mai-core/effect/app-node-builder"
import { aiClient } from "@mdevs/mai-core/effect/app-node-platform"
import { Flag } from "@mdevs/mai-core/flag"
import { SessionCompaction } from "@mdevs/mai-core/session/compaction"
import { SessionEvent } from "@mdevs/mai-core/session/event"
import { SessionMessage } from "@mdevs/mai-core/session/message"
import { SessionModelRequest } from "@mdevs/mai-core/session/model-request"
import { SessionRunnerModel } from "@mdevs/mai-core/session/runner/model"
import { Session } from "@mdevs/mai-core/session"
import { Agent } from "@mdevs/mai-core/agent"
import { Location } from "@mdevs/mai-core/location"
import { Project } from "@mdevs/mai-core/project"
import { AbsolutePath } from "@mdevs/mai-core/schema"
import { ConfigObservers } from "@mdevs/mai-core/config/plugin/observers"
import { ConfigCompaction } from "@mdevs/mai-schema/config/compaction"
import { Document, Event, Info } from "@mdevs/mai-schema/config"
import { Integration } from "@mdevs/mai-schema/integration"
import { Money } from "@mdevs/mai-schema/money"
import { LayerNode } from "@mdevs/mai-util/effect/layer-node"
import { DateTime, Effect, Fiber, Layer, Option, Schema, Stream } from "effect"
import { testEffect } from "../lib/effect"
import { host } from "../plugin/host"
import { languageModel } from "../../../ai/test/lib/model"

const model = languageModel({
  id: "test-model",
  provider: "test-provider",
  api: ChatCompletions.with({ baseURL: "https://api.openai.com/v1", metadataKey: "openai" }),
})
const limit = { context: 100_000, output: 1_000 }
const resolved = SessionRunnerModel.resolved(model, {
  capabilities: { tools: true, input: ["text"], output: ["text"] },
  cost: [],
  limit,
})
const config = Config.testLayer()
const it = testEffect(
  Layer.merge(
    config,
    AppNodeBuilder.build(
      LayerNode.group([SessionCompaction.node, SessionModelRequest.node, Config.node, Flag.node, Bus.node]),
      [
        aiClient.replace(
          TestAI.layer({
            stream: () => Stream.make(StreamEvent.textDelta({ id: "summary", text: "## Objective\n- summary" })),
          }),
        ),
        Config.node.replace(config),
        Location.node.replace(Location.boundNode({ directory: AbsolutePath.make("/tmp") })),
      ],
    ),
  ),
)
describe("ConfigObservers.compaction", () => {
  it.effect("a local buffer replaces Console's compaction settings", () =>
    Effect.gen(function* () {
      const config = yield* Config.Test
      const compaction = yield* SessionCompaction.Service
      yield* config.setEntries([
        ConfigIntegration.make({
          integrationID: Integration.ID.make("mai"),
          connection: { type: "env", name: "TEST_KEY" },
          info: Schema.decodeUnknownSync(ConfigIntegration.Remote)({ compaction: { auto: false } }),
        }),
        new Document({ type: "document", info: Schema.decodeUnknownSync(Info)({ compaction: { buffer: 10_000 } }) }),
      ])
      yield* ConfigObservers.compaction.effect(host())

      const outcome = yield* compaction.compact({ reason: "auto", context: nearInput.context })
      expect(outcome.status).toBe("completed")
    }),
  )

  it.live("merges settings and reloads changed config", () =>
    Effect.gen(function* () {
      const compaction = yield* SessionCompaction.Service
      // An automatic compaction that is not due is skipped.
      const due = (input: typeof nearInput) =>
        compaction
          .compact({ reason: "auto", context: input.context })
          .pipe(Effect.map((outcome) => outcome.status !== "skipped"))
      const config = yield* Config.Test
      const bus = yield* Bus.Service
      yield* config.setEntries([
        new Document({
          type: "document",
          info: new Info({ compaction: new ConfigCompaction.Info({ auto: false, buffer: 20_000 }) }),
        }),
        new Document({
          type: "document",
          info: new Info({
            compaction: new ConfigCompaction.Info({
              buffer: 10_000,
              keep: new ConfigCompaction.Keep({ tokens: 0 }),
            }),
          }),
        }),
      ])
      yield* ConfigObservers.compaction.effect(host({ event: { subscribe: () => bus.subscribe(Event.Updated) } }))

      expect(yield* due(nearInput)).toBe(false)
      const ended = yield* bus
        .subscribe(SessionEvent.Compaction.Ended)
        .pipe(Stream.runHead, Effect.forkScoped({ startImmediately: true }))
      const messages = [
        SessionMessage.User.make({
          id: SessionMessage.ID.create(),
          type: "user",
          text: "Older context",
          time: { created: DateTime.makeUnsafe(0) },
        }),
        SessionMessage.User.make({
          id: SessionMessage.ID.create(),
          type: "user",
          text: "Recent context",
          time: { created: DateTime.makeUnsafe(1) },
        }),
      ]
      expect(
        yield* compaction.compact({
          reason: "manual",
          context: { ...nearInput.context, messages },
          inputID: SessionMessage.ID.make("msg_compaction_manual"),
        }),
      ).toEqual({ status: "completed" })
      // `keep: 0` retains nothing; the default would keep the latest exchange.
      expect(Option.getOrThrow(yield* Fiber.join(ended)).metadata?.keepID).toBeUndefined()

      yield* config.setEntries([
        new Document({
          type: "document",
          info: new Info({ compaction: new ConfigCompaction.Info({ auto: true, buffer: 20_000 }) }),
        }),
        new Document({
          type: "document",
          info: new Info({ compaction: new ConfigCompaction.Info({ buffer: 10_000 }) }),
        }),
      ])
      yield* bus.publish(Event.Updated, {})
      yield* Effect.gen(function* () {
        for (let attempt = 0; attempt < 200; attempt++) {
          if (yield* due(nearInput)) return
          yield* Effect.sleep("10 millis")
        }
        yield* Effect.die(new Error("Timed out waiting for compaction config reload"))
      })
      expect(yield* due(bufferedInput)).toBe(false)

      yield* config.setEntries([
        new Document({
          type: "document",
          info: new Info({ compaction: new ConfigCompaction.Info({ auto: true, buffer: 20_000 }) }),
        }),
      ])
      yield* bus.publish(Event.Updated, {})
      for (let attempt = 0; attempt < 200; attempt++) {
        if (yield* due(bufferedInput)) return
        yield* Effect.sleep("10 millis")
      }
      yield* Effect.die(new Error("Timed out waiting for compaction config reload"))
    }),
  )
})

const session = Session.Info.make({
  id: Session.ID.make("ses_compaction_config"),
  projectID: Project.ID.global,
  cost: Money.USD.zero,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: DateTime.makeUnsafe(0), updated: DateTime.makeUnsafe(0) },
  location: Location.Ref.make({ directory: AbsolutePath.make("/tmp") }),
})
const input = (tokens: number) => {
  const messages = [
    Schema.decodeUnknownSync(SessionMessage.Assistant)({
      id: SessionMessage.ID.make("msg_compaction_config"),
      type: "assistant",
      agent: Agent.defaultID,
      model: { id: "test-model", providerID: "test-provider" },
      content: [{ type: "text", text: "Done" }],
      tokens: { input: tokens, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
      time: { created: 0, completed: 0 },
    }),
  ]
  return {
    session,
    resolved,
    messages,
    context: {
      session,
      model: resolved,
      messages,
      agent: { id: Agent.defaultID, info: Agent.Info.default(Agent.defaultID) },
      initial: [],
      tools: { definitions: [], execute: () => Effect.die("unused") },
    },
  }
}
const bufferedInput = input(85_000)
const nearInput = input(95_000)
