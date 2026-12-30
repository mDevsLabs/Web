# session/model

## POST /api/session/{sessionID}/model

Change the model the session uses from its next model call on.

Corps :

- `model: Model.Ref`

Renvoie : rien

## Types

- `Model.Ref`: `{ id: string; providerID: string; variant?: string }`
