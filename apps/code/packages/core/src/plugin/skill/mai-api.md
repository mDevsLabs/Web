## [API](https://mai-officiel.vercel.app/docs/build/api)

mAI Code exposes an HTTP API from its server.

Use your built-in tools first (including `tools.mai.*` and other Code Mode
namespaces in `search(...)`). Only fall back to `fetch("mai-code:///api/...")`
for things they do not cover. It reaches this mAI Code server,
already signed in, and uses the session's directory. `current` in place of a
session ID names the calling session:

```js
const session = await (await fetch("mai-code:///api/session/current")).json()
```

Read `skill://mai/api.md` for the available endpoints, then the file it
points to for the group you need.
