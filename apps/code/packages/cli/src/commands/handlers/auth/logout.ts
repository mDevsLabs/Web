import { intro, outro, spinner } from "@clack/prompts"
import { Effect } from "effect"
import { clearStoredMaiSession } from "@mdevs/mai-auth"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { handlePromptErrors } from "../../../ui/prompt"
import { createCliAuthClient, resolveActiveCliSession } from "./mai-cli-client"

export default Runtime.handler(
  Commands.commands.auth.commands.logout,
  Effect.fn("cli.auth.logout")(() => logout().pipe(handlePromptErrors)),
)

const logout = Effect.fn("cli.auth.logout.run")(function* () {
  const client = createCliAuthClient()
  const active = resolveActiveCliSession()

  if (process.stdin.isTTY && process.stdout.isTTY) {
    intro("Déconnexion du compte mAI")
    const progress = spinner()
    progress.start("Suppression de la session locale et révocation du jeton…")
    yield* Effect.tryPromise(() => client.logout(active?.token))
    clearStoredMaiSession()
    delete process.env.MAI_SESSION_TOKEN
    progress.stop("Session mAI effacée.")
    outro("Déconnecté de mAI.")
    return
  }

  yield* Effect.tryPromise(() => client.logout(active?.token))
  clearStoredMaiSession()
  delete process.env.MAI_SESSION_TOKEN
  process.stdout.write("Déconnecté de mAI.\n")
})
