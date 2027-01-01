# agent

## GET /api/agent

Retrieve currently registered agents.

Renvoie : `{ location: Location.PublicRef; data: Agent.Info[] }`

## GET /api/agent/{agentID}

Retrieve a single currently registered agent.

Renvoie : `{ location: Location.PublicRef; data: Agent.Info }`

## Types

- `Agent.Info`: `{ id, name, model, request, system, instructions, description, mode, hidden, color, steps, permissions }`
- `Location.PublicRef`: `{ directory: string }`
