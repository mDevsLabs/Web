import { waitForAbort } from "@mdevs/mai-util/process"
import { Effect } from "effect"
import { Form } from "../form.js"
import { Location } from "../location.js"
import type { McpClient } from "./client.js"
import { toElicitationField } from "./helpers.js"
import { GLOBAL_ELICITATION_SESSION_ID, URL_ELICITATION_FIELD_KEY } from "./types.js"

export function createElicitationHandler({
  forms,
  location,
  urlElicitations,
}: {
  forms: Form.Interface
  location: Location.Interface
  urlElicitations: Map<string, Form.ID>
}): McpClient.ElicitationHandler {
  return {
    create: (input: {
      readonly server: string
      readonly params: McpClient.ElicitationParams
      readonly signal: AbortSignal
    }) =>
      Effect.gen(function* () {
        if (input.params.mode === "url") {
          const formID = Form.ID.create()
          // Legacy only: 2026-07-28 has no elicitationId and no completion notification, so the form
          // settles when the user confirms and the SDK retries the tool call itself.
          const elicitationID = input.params.elicitationId
          const key = elicitationID === undefined ? undefined : input.server + "\u0000" + elicitationID
          if (key) urlElicitations.set(key, formID)
          return yield* forms
            .ask({
              id: formID,
              sessionID: GLOBAL_ELICITATION_SESSION_ID,
              title: `${input.server} is requesting input`,
              metadata: {
                kind: "mcp-elicitation",
                server: input.server,
                ...(elicitationID === undefined ? {} : { elicitationID }),
                message: input.params.message,
              },
              fields: [{ key: URL_ELICITATION_FIELD_KEY, type: "external", url: input.params.url }],
            })
            .pipe(
              Effect.raceFirst(waitForAbort(input.signal)),
              Effect.ensuring(Effect.sync(() => key && urlElicitations.delete(key))),
              Effect.map(
                (state): McpClient.ElicitationResult => ({
                  action: state.status === "answered" ? "accept" : "cancel",
                }),
              ),
            )
        }
        const params = input.params
        const [field, ...fields] = Object.entries(params.requestedSchema.properties).map(([key, property]) =>
          toElicitationField(key, property, params.requestedSchema.required?.includes(key) === true),
        )
        if (!field) return { action: "accept" as const, content: {} }
        return yield* forms
          .ask({
            sessionID: GLOBAL_ELICITATION_SESSION_ID,
            title: `${input.server} is requesting input`,
            metadata: { kind: "mcp-elicitation", server: input.server, message: params.message },
            fields: [field, ...fields],
          })
          .pipe(
            Effect.raceFirst(waitForAbort(input.signal)),
            Effect.map((state): McpClient.ElicitationResult => {
              if (state.status !== "answered") return { action: "cancel" }
              return {
                action: "accept",
                content: Object.fromEntries(
                  Object.entries(state.answer).map(
                    ([key, value]): [string, NonNullable<McpClient.ElicitationResult["content"]>[string]] =>
                      typeof value === "object" ? [key, Array.from(value)] : [key, value],
                  ),
                ),
              }
            }),
          )
      }).pipe(
        // A shared connection runs its handlers outside this Location; forms must still belong to it.
        Effect.provideService(Location.Service, location),
      ),
    complete: (input: { readonly server: string; readonly elicitationID: string }) =>
      Effect.gen(function* () {
        const formID = urlElicitations.get(input.server + "\u0000" + input.elicitationID)
        if (!formID) return
        yield* forms.reply({ id: formID, answer: { [URL_ELICITATION_FIELD_KEY]: true } }).pipe(Effect.ignore)
      }),
  }
}
