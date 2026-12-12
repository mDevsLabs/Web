const token = "dummy-wellknown-token"
const port = Number(process.env.PORT ?? 8787)
const config = {
  $schema: "https://mai-officiel.vercel.app/schemas/mai-code.json",
  share: "manual",
  model: "example-primary/example-chat",
  providers: {
    "example-primary": {
      name: "Example Primary",
      package: "@mdevs/mai-ai/providers/openai-compatible",
      settings: {
        baseURL: "https://models.example.com/v1",
        apiKey: "{env:TOKEN}",
      },
      models: {
        "example-chat": {
          name: "Example Chat",
          capabilities: {
            tools: true,
            input: ["text", "image"],
            output: ["text"],
          },
          limit: {
            context: 128000,
            output: 16000,
          },
        },
        "example-code": {
          name: "Example Code",
          capabilities: { tools: true },
          limit: {
            context: 200000,
            output: 32000,
          },
        },
      },
    },
    "example-secondary": {
      name: "Example Secondary",
      package: "@mdevs/mai-ai/providers/openai-compatible",
      settings: {
        baseURL: "https://inference.example.org/v1",
        apiKey: "{env:TOKEN}",
      },
      models: {
        "example-fast": {
          name: "Example Fast",
          capabilities: { tools: true },
          limit: {
            context: 64000,
            output: 8000,
          },
        },
      },
    },
  },
  mcp: {
    servers: {
      "example-tools": {
        type: "remote",
        url: "https://tools.example.net/mcp",
        disabled: true,
      },
    },
  },
  permissions: [
    { action: "shell", resource: "*", effect: "ask" },
    { action: "edit", resource: "*", effect: "ask" },
    { action: "webfetch", resource: "*", effect: "ask" },
    { action: "read", resource: "*", effect: "allow" },
    { action: "read", resource: "*.env", effect: "deny" },
    { action: "read", resource: "*.env.*", effect: "deny" },
    { action: "read", resource: "*.env.example", effect: "allow" },
  ],
  policies: [
    { action: "provider.use", resource: "*", effect: "deny" },
    { action: "provider.use", resource: "example-primary", effect: "allow" },
    { action: "provider.use", resource: "example-secondary", effect: "allow" },
  ],
}

const server = Bun.serve({
  hostname: "127.0.0.1",
  port,
  async fetch(request) {
    const url = new URL(request.url)
    if (url.pathname === "/.well-known/mai") {
      return Response.json({
        auth: {
          command: ["bun", "-e", `await Bun.sleep(5000); process.stdout.write(${JSON.stringify(token)})`],
          env: "TOKEN",
        },
        remote_config: {
          url: `${url.origin}/config/mai.json`,
          headers: { authorization: "Bearer {env:TOKEN}" },
        },
      })
    }
    if (url.pathname === "/config/mai.json") {
      if (request.headers.get("authorization") !== `Bearer ${token}`) {
        return new Response("Unauthorized", { status: 401 })
      }
      return Response.json(config)
    }
    return new Response("Not found", { status: 404 })
  },
})

console.log(`Well-known fixture listening at ${server.url.origin}`)
console.log(`Test with: bun run dev auth login ${server.url.origin}`)
