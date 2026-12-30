# generate/text

## POST /api/experimental/generate/text (expérimental)

Run one stateless model generation using the server's base configuration and return the assistant text. Uses the base configuration's default model when none is specified.

Corps :

- `prompt: string`
- `model?: Model.Ref`

Renvoie : `GenerateTextResponse`

## Types

- `GenerateTextResponse`: `{ data: { text } }`
- `Model.Ref`: `{ id: string; providerID: string; variant?: string }`
