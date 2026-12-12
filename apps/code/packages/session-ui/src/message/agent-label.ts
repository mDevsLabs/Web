export function agentLabel(agent: string | undefined, visible: boolean) {
  if (!visible || !agent) return ""
  if (agent === "build") return "Agent"
  return agent[0]?.toUpperCase() + agent.slice(1)
}
