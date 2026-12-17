export * as CodeModeApi from "./api.js"

import { makeGlobalNode } from "@mdevs/mai-util/effect/app-node"
import { Context, Effect, Layer } from "effect"

export interface Interface {
  readonly fetch: (request: Request) => Effect.Effect<Response, Error>
}

/** Sends a Code Mode `mai-code://` request to this process's MaiCode API. The server provides the real one. */
export class Service extends Context.Service<Service, Interface>()("@mdevs/mai-CodeModeApi") {}

const failing = (message: string): Interface => ({ fetch: () => Effect.fail(new Error(message)) })

export const unavailable = failing("maicli:// or mai-code:// URLs are unavailable in this environment.")

export const disabled = failing(
  'maicli:// or mai-code:// URLs are off. In a local or dev build, enable them with MAI_CODE_FLAGS=mai_api or "experimental": { "mai_api": true }.',
)

export const node = makeGlobalNode({
  service: Service,
  layer: Layer.succeed(Service, unavailable),
  deps: [],
})

/**
 * The API path and query an `mai-code:///api/...` URL names, with `/api/session/current` naming the calling session.
 * Only that form is accepted: no host (which keeps `mai-code://<host>/` free for reaching another server later) and
 * nothing outside `/api/`.
 */
export function path(raw: string, sessionID: string) {
  const parsed = URL.parse(raw)
  if (
    !parsed ||
    (!raw.startsWith("maicli:///") && !raw.startsWith("mai-code:///")) ||
    !parsed.pathname.startsWith("/api/")
  )
    return Effect.fail(
      new TypeError(`Invalid mai URI "${raw}": use maicli:///api/..., for example "maicli:///api/session".`),
    )
  const pathname = parsed.pathname.replace(/^\/api\/session\/current(?=\/|$)/, `/api/session/${sessionID}`)
  return Effect.succeed(`${pathname}${parsed.search}`)
}
