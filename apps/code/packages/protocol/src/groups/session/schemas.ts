import { InstructionEntry } from "@mdevs/mai-schema/instruction-entry"
import { Location } from "@mdevs/mai-schema/location"
import { Session } from "@mdevs/mai-schema/session"
import { SessionInbox } from "@mdevs/mai-schema/session-inbox"
import { SessionLegacy } from "@mdevs/mai-schema/session-legacy"
import { SessionMessage } from "@mdevs/mai-schema/session-message"
import { Form } from "@mdevs/mai-schema/form"
import { PositiveInt } from "@mdevs/mai-schema/schema"
import { Schema, SchemaGetter, Struct } from "effect"
import { PublicSessionMessage } from "../message.js"

export const SessionActive = Schema.Struct({
  type: Schema.Literal("running"),
}).annotate({ identifier: "SessionActive" })

export const PublicSessionInfo = Schema.Struct({
  ...Struct.omit(Session.Info.fields, ["location"]),
  location: Location.PublicRef,
}).annotate({ identifier: "Session.Info" })

export const PublicSessionTransfer = Schema.Struct({
  info: PublicSessionInfo,
  messages: Schema.Array(PublicSessionMessage),
}).annotate({ identifier: "SessionTransfer.Data" })

const PublicMovePayload = Schema.Struct({
  ...Struct.omit(SessionInbox.MovePayload.fields, ["location"]),
  location: Location.PublicRef,
}).annotate({ identifier: "Session.Inbox.MovePayload" })

const PublicMove = Schema.Struct({
  ...Struct.omit(SessionInbox.Move.fields, ["payload"]),
  payload: PublicMovePayload,
}).annotate({ identifier: "Session.Inbox.Move" })

export const PublicInboxInfo = Schema.Union([
  SessionInbox.User,
  SessionInbox.Synthetic,
  SessionInbox.Compaction,
  PublicMove,
]).annotate({ identifier: "Session.Inbox.Info" })

/** Experimental: the `session.inbox.list` response for clients that opt into `experimental-media-uri`. */
export const SessionMediaInboxResponse = Schema.Struct({
  data: Schema.Array(
    Schema.Union([SessionInbox.MediaUser, SessionInbox.Synthetic, SessionInbox.Compaction, PublicMove]).annotate({
      identifier: "Session.Inbox.MediaInfo",
    }),
  ),
})

// Transcripts exported before v2.1 carry older names for native data. The wire stays plain JSON so any export file
// is accepted; decoding upgrades those names and then validates the current message shape.
export const ImportedMessages = Schema.Array(Schema.Json).pipe(
  Schema.decodeTo(Schema.Array(Schema.Unknown), {
    decode: SchemaGetter.transform(SessionLegacy.messages),
    encode: SchemaGetter.passthrough({ strict: false }),
  }),
  Schema.decodeTo(Schema.Array(PublicSessionMessage), {
    decode: SchemaGetter.passthrough({ strict: false }),
    encode: SchemaGetter.passthrough({ strict: false }),
  }),
)

export const FormCreatePayload = Schema.Struct({
  id: Form.ID.pipe(Schema.optional),
  title: Form.Info.fields.title,
  metadata: Form.Info.fields.metadata,
  fields: Form.Info.fields.fields,
}).annotate({ identifier: "Form.CreatePayload" })

export const BooleanFromString = Schema.Literals(["true", "false"]).pipe(
  Schema.decodeTo(Schema.Boolean, {
    decode: SchemaGetter.transform((value) => value === "true"),
    encode: SchemaGetter.transform((value): "true" | "false" => (value ? "true" : "false")),
  }),
)

// Kept so existing imports of SessionsCursor from Protocol keep working.
export const SessionsCursor = Session.ListCursor
export type SessionsCursor = Session.ListCursor

export const SessionsQuery = Schema.Struct({
  limit: Schema.NumberFromString.pipe(Schema.decodeTo(PositiveInt), Schema.optional).annotate({
    description: "Maximum number of sessions to return. Defaults to the newest 50 sessions.",
  }),
  ...Session.ListFilter.fields,
  search: Session.ListFilter.fields.search.annotateKey({
    description: "Only sessions whose title contains this text, ignoring case. % and _ act as wildcards.",
  }),
  archived: Session.ListFilter.fields.archived.annotateKey({
    description:
      "Filter by archive state. Use true to return only archived sessions or false to exclude them. Omit to include both.",
  }),
  directory: Session.ListFilter.fields.directory.annotateKey({
    description: "Only sessions whose directory is exactly this absolute path.",
  }),
  subpath: Session.ListFilter.fields.subpath.annotateKey({
    description: "With project, only sessions at this path relative to the project directory.",
  }),
  cursor: Session.ListCursor.pipe(Schema.optional).annotateKey({
    description:
      "Opaque cursor from a previous page's cursor.next or cursor.previous. It carries that page's filters and order, so other filters are ignored.",
  }),
}).annotate({ identifier: "SessionsQuery" })

export type { InstructionEntry, SessionMessage }
