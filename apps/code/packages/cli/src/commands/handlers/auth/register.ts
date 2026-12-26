import { intro, log, outro, password, spinner, text } from "@clack/prompts"
import { registerLocalDeviceWithServer } from "@mdevs/mai-auth"
import { Effect, Option } from "effect"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { handlePromptErrors, prompt, requireInteractive } from "../../../ui/prompt"
import { MAI_CODE_VERSION } from "../../../version"
import {
  completeOtpAndTotp,
  createCliAuthClient,
  formatUsageReport,
  promptHiddenPassword,
  validateUsernameInput,
} from "./mai-cli-client"

export default Runtime.handler(
  Commands.commands.auth.commands.register,
  Effect.fn("cli.auth.register")((input) =>
    runRegister({
      email: Option.getOrUndefined(input.email),
      username: Option.getOrUndefined(input.username),
      code: Option.getOrUndefined(input.code),
    }).pipe(handlePromptErrors),
  ),
)

const runRegister = Effect.fn("cli.auth.register.run")(function* (input: {
  readonly email?: string
  readonly username?: string
  readonly code?: string
}) {
  yield* requireInteractive("L’inscription mAI requiert un terminal interactif pour le mot de passe et le code OTP.")

  intro("Créer un compte mAI")
  const client = createCliAuthClient()

  const email = input.email?.trim()
    ? input.email.trim()
    : yield* prompt(() =>
        text({
          message: "Adresse e-mail",
          placeholder: "vous@exemple.com",
          validate: (value) => {
            const v = (value ?? "").trim()
            return v.includes("@") && v.includes(".") ? undefined : "Veuillez saisir une adresse e-mail valide."
          },
        }),
      ).pipe(Effect.map((v) => v.trim()))

  const usernameInput = input.username?.trim()
    ? input.username.trim().toLowerCase()
    : yield* prompt(() =>
        text({
          message: "Nom d’utilisateur mAI",
          placeholder: "votre_pseudo",
          validate: validateUsernameInput,
        }),
      ).pipe(Effect.map((v) => v.trim().toLowerCase()))

  const usernameError = validateUsernameInput(usernameInput)
  if (usernameError) {
    return yield* Effect.fail(new Error(usernameError))
  }

  const secret = yield* promptHiddenPassword("Choisissez un mot de passe")
  const confirmation = yield* prompt(() =>
    password({
      message: "Confirmer le mot de passe",
      mask: "•",
      validate: (value) => (value === secret ? undefined : "Les mots de passe ne correspondent pas."),
    }),
  )
  if (confirmation !== secret) {
    return yield* Effect.fail(new Error("Les mots de passe ne correspondent pas."))
  }

  const progress = spinner()
  progress.start("Création du compte et envoi du code OTP…")
  const initialStep = yield* Effect.tryPromise(() => client.register(email, usernameInput, secret))
  if (!initialStep.ok) {
    progress.stop(initialStep.message)
    return yield* Effect.fail(new Error(initialStep.message))
  }
  progress.stop(`Code de vérification envoyé à ${email}.`)

  const completed = yield* completeOtpAndTotp({
    client,
    initialStep,
    action: "register",
    initialCode: input.code,
    verifyCode: (targetEmail, code) => client.verifyRegister(targetEmail, usernameInput, secret, code),
  })

  const deviceReg = yield* Effect.promise(() =>
    registerLocalDeviceWithServer({
      apiBase: client.baseUrl,
      cliVersion: MAI_CODE_VERSION,
      fetchImpl: client.fetcher,
      token: completed.step.token,
    }),
  )
  if (deviceReg.ok) {
    log.info(`Appareil enregistré : ${deviceReg.device.name} (${deviceReg.device.id}).`)
  }

  if (completed.usage) {
    log.success(formatUsageReport(completed.usage))
  } else {
    log.success(`Compte mAI créé et connecté (@${usernameInput}).`)
  }
  outro("Bienvenue sur mAICLI.")
})
