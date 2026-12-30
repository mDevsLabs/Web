import { expect } from "bun:test"
import fs from "node:fs/promises"
import path from "node:path"
import { CodeModeApi } from "@mdevs/mai-core/codemode/api"
import { CodeModeTool } from "@mdevs/mai-core/codemode/tool"
import { Location } from "@mdevs/mai-core/location"
import { LocationServiceMap } from "@mdevs/mai-core/location-service-map"
import { Permission } from "@mdevs/mai-core/permission"
import { AbsolutePath } from "@mdevs/mai-core/schema"
import { Tool } from "@mdevs/mai-core/tool"
import { Agent } from "@mdevs/mai-schema/agent"
import { Session } from "@mdevs/mai-schema/session"
import { SessionMessage } from "@mdevs/mai-schema/session-message"
import { Context, Effect, Layer, Schema } from "effect"
import { HttpEffect, HttpRouter, HttpServer } from "effect/http"
import { tmpdir } from "../../core/test/fixture/tmpdir"
import { it } from "../../core/test/lib/effect"
import { noToolCalls } from "../../core/test/lib/tool"
import { Option } from "effect"
import type { HttpServerRequest } from "effect/http"
import { authorizedRequest } from "../src/middleware/authorization"
import { createRoutes } from "../src/routes"

it.live("sends Code Mode mai-code:// requests to the server's own router with the server's credential", () =>
  Effect.gen(function* () {
    const root = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("mai-codemode-api-")))
    const directory = path.join(root.path, "project")
    yield* Effect.promise(() => fs.mkdir(directory))
    const app = yield* Layer.build(
      createRoutes({
        app: { version: "test-version" },
        database: { path: ":memory:" },
        config: { project: false, directory: root.path },
        models: { fetch: false },
        fs: { filewatcher: false },
        password: "secret",
      }).pipe(Layer.provide(HttpServer.layerServices)),
    )
    const handler = Context.get(app, HttpRouter.HttpRouter).asHttpEffect().pipe(HttpEffect.toWebHandlerWith(app))
    expect((yield* Effect.promise(() => handler(new Request("http://mai.local/api/info")))).status).toBe(401)

    const created = yield* Effect.promise(() =>
      handler(
        new Request("http://mai.local/api/session", {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Basic ${btoa("mai:secret")}` },
          // mai-code:// asks under mai_api, so the session allows it without a prompt.
          body: JSON.stringify({
            location: { directory },
            permissions: [{ action: "*", resource: "*", effect: "allow" }],
          }),
        }),
      ).then((response) => response.json()),
    )
    const parent = Schema.decodeUnknownSync(Schema.Struct({ data: Session.Info }))(created).data
    const locations = Context.get(app, LocationServiceMap.Service)
    const result = yield* Effect.gen(function* () {
      const permission = yield* Permission.Service
      const api = Context.make(CodeModeApi.Service, Context.get(app, CodeModeApi.Service)).pipe(
        Context.add(Location.Service, yield* Location.Service),
      )
      return yield* CodeModeTool.create({
        inventory: { tools: new Map() },
        mode: CodeModeTool.plain,
        executeTool: () => Effect.die("The program calls no tools."),
        permission,
        api,
      }).execute(
        {
          code: `const info = await (await fetch("mai-code:///api/info")).json()
            const location = await (await fetch("mai-code:///api/location")).json()
            const child = await (await fetch("mai-code:///api/session", {
              method: "POST",
              body: JSON.stringify({ title: "child", parentID: sessionID }),
            })).json()
            return [info.version, location.directory, child.data.title, child.data.parentID]`,
        },
        {
          sessionID: parent.id,
          agent: Agent.ID.make("build"),
          messageID: SessionMessage.ID.create(),
          id: Tool.CallID.make("call_mai_api"),
          progress: () => Effect.void,
          tool: noToolCalls,
        },
      )
    }).pipe(Effect.provide(locations.get(Location.Ref.make({ directory: AbsolutePath.make(directory) }))))

    expect(result.output.error, result.output.output).toBeUndefined()
    expect(JSON.parse(result.output.output)).toEqual(["test-version", directory, "child", parent.id])

    // The router-level gate blocks disallowed routes and normalization bypasses for internal callers only.
    const internal = Context.get(app, CodeModeApi.Service)
    const blocked = [
      ["GET", "/api/credential"],
      ["POST", "/api/pair"],
      ["POST", "/api/experimental/generate"],
      ["GET", "/openapi.json"],
      ["GET", "/api/credential;foo"],
      ["GET", "/api//credential"],
      ["GET", "/api/credential/"],
      ["GET", "/api/CREDENTIAL"],
      ["GET", "/api/%63redential"],
      ["HEAD", "/api/credential"],
      ["HEAD", "/api/info"],
      ["GET", "/api/SESSION"],
      ["GET", "/api/session/ACTIVE"],
      ["GET", "/api/vcs/STATUS"],
    ] as const
    for (const [method, target] of blocked) {
      const response = yield* internal.fetch(new Request(`http://mai.local${target}`, { method }))
      expect(response.status, `${method} ${target}`).toBe(403)
    }
    expect((yield* internal.fetch(new Request("http://mai.local/api/info", { method: "OPTIONS" }))).status).toBe(404)
    expect((yield* internal.fetch(new Request(`http://mai.local/api/session/${parent.id}`))).status).toBe(200)
    // `??auth_token=` is key `?auth_token` (matching URL.searchParams), so it must not override the injected credential.
    expect((yield* internal.fetch(new Request("http://mai.local/api/info??auth_token=bad"))).status).toBe(200)
    expect(
      (yield* Effect.promise(() => handler(new Request(`http://mai.local/api/info??auth_token=${btoa("mai:secret")}`))))
        .status,
    ).toBe(401)
    // A `?auth_token=` inside a `#` fragment must not be parsed as a query parameter by direct callers.
    expect(
      yield* authorizedRequest(
        { url: `/api/info#?auth_token=${btoa("mai:secret")}`, headers: {} } as HttpServerRequest.HttpServerRequest,
        { username: "mai", password: Option.some("secret") },
      ),
    ).toBe(false)
    // A pre-aborted signal passed directly to CodeModeApi.Service.fetch rejects with AbortError instead of dispatching.
    const aborted = yield* internal
      .fetch(new Request("http://mai.local/api/info", { signal: AbortSignal.abort() }))
      .pipe(Effect.exit)
    expect(aborted._tag).toBe("Failure")

    // External HTTP callers remain unrestricted.
    const authHeader = { authorization: `Basic ${btoa("mai:secret")}` }
    expect(
      (yield* Effect.promise(() => handler(new Request("http://mai.local/api/credential", { headers: authHeader }))))
        .status,
    ).toBe(200)
    expect(
      (yield* Effect.promise(() => handler(new Request("http://mai.local/api/INFO", { headers: authHeader })))).status,
    ).toBe(200)
  }),
)
