import { createMemo, onMount } from "solid-js"
import { useCommand, type CommandOption } from "@/shell/commands/command"
import { useLanguage } from "@/runtime/i18n/language"
import { DialogSelectModel } from "@/providers/models/select-dialog"
import { createModelPresets, toggleModelPresetMenu } from "@/providers/models/preset-menu"
import { PRESET_SLOTS, toggleSpeed } from "@/providers/models/presets"
import { useSettings } from "@/settings/model"
import { useLocal, type ModelSelection } from "@/providers/models/selection"
import { useDialog } from "@mdevs/mai-ui/context/dialog"
import { useSessionLayout } from "@/session/session-layout"
import { useWorkspaceLocation } from "@/workspaces/location"
import { useData } from "@/runtime/server/current"
import { useServerSDK } from "@/runtime/server/client"
import { formatServerError } from "@/runtime/server/errors"
import { showToast } from "@/shell/notifications/toast"
import { toaster } from "@mdevs/mai-ui/toast"
import { createConfigReloadState, transitionConfigReload, type ConfigReloadEvent } from "@/composer/reload-machine"
import { usePlatform } from "@/runtime/platform/platform"
import { checkMaiCodeReleaseUpdate } from "@/runtime/update-check"
import { APP_SLASH_ALIASES } from "./client-slash-command"
import { resolveCodeAppVersion } from "@/runtime/version"
import { isMaiAuthSignedIn, useMaiAccountApi } from "@/providers/connect/mai-auth-client"
import { composerSecrets, secretScopeKey } from "@/secrets/composer-secret-state"
import { createEnvSecretsEnabled } from "@/secrets/enabled"
import { parseSecretCommandName } from "@/secrets/name"

const withCategory = (category: string) => {
  return (option: Omit<CommandOption, "category">): CommandOption => ({
    ...option,
    category,
  })
}

export const useComposerCommands = (input: { model?: ModelSelection } = {}) => {
  const command = useCommand()
  const dialog = useDialog()
  const language = useLanguage()
  const local = useLocal()
  const workspace = useWorkspaceLocation()
  const { params } = useSessionLayout()
  const data = useData()
  const sdk = useServerSDK()
  const platform = usePlatform()
  const account = useMaiAccountApi()

  onMount(() => {
    void account.status().catch(() => undefined)
  })

  const envSecrets = createEnvSecretsEnabled(
    () => data,
    () => workspace().directory,
  )

  const model = input.model ?? local.model
  const modelCommand = withCategory(language.t("command.category.model"))
  const agentCommand = withCategory(language.t("command.category.agent"))
  const providerCommand = withCategory("Compte mAI")
  const viewCommand = withCategory(language.t("command.category.view"))
  const serverCommand = withCategory(language.t("command.category.server"))

  // Reflète la commande `/login` de la TUI pour la connexion au compte mAI.
  const connectProvider = async () => {
    const { DialogConnectProvider } = await import("@/providers/connect/dialog")
    // Like the TUI, the model chosen after connecting applies to this composer.
    void dialog.show(() => <DialogConnectProvider directory={workspace().directory} selection={model} />)
  }

  const openSecretBar = (_source?: string, rawInput?: string) => {
    const initialName = rawInput ? parseSecretCommandName(rawInput) : ""
    composerSecrets.open(secretScopeKey(params.id, workspace().directory), { mode: "add", name: initialName })
  }

  // Mirrors the TUI's `/reload`. The server rebuilds every loaded location and announces the changed agents,
  // commands, models and skills, so the data layer refreshes them without restarting the app.
  // The result still reports after this composer unmounts: toasts are app-wide.
  let reloadState = createConfigReloadState()
  let reloadToast: number | undefined

  const reloadConfig = (event: ConfigReloadEvent) => {
    const next = transitionConfigReload(reloadState, event)
    reloadState = next.state
    next.effects.forEach((effect) => {
      if (effect.type === "reload.run")
        return void sdk.api.location.reload().then(
          () => reloadConfig({ type: "reload.succeeded", attempt: effect.attempt }),
          (cause: unknown) => reloadConfig({ type: "reload.failed", attempt: effect.attempt, cause }),
        )

      if (effect.type === "toast.pending.show")
        return void (reloadToast = showToast({
          variant: "loading",
          title: language.t("command.config.reload.pending"),
          persistent: true,
        }))

      if (effect.type === "toast.pending.dismiss") {
        if (reloadToast !== undefined) toaster.dismiss(reloadToast)
        reloadToast = undefined

        return
      }

      if (effect.type === "toast.succeeded")
        return void showToast({ variant: "success", title: language.t("command.config.reload.done") })

      showToast({
        variant: "error",
        title: language.t("command.config.reload.failed"),
        description: formatServerError(effect.cause, language.t),
      })
    })
  }

  const settings = useSettings()
  // The preset menu (Settings › Experimental) stands in for the model dialog.
  const presetMenu = () => settings.general.modelPresets() !== "off"

  // Read only while the menu is on, so the experiment costs nothing when it is off.
  const presets = createMemo(() => (presetMenu() ? createModelPresets({ model }) : undefined))

  const chooseModel = () => {
    if (presetMenu()) return toggleModelPresetMenu()
    void dialog.show(() => <DialogSelectModel model={model} />)
  }

  const viewUsage = async () => {
    const { DialogUsage } = await import("@/usage/dialog")
    const current = model.current()

    // Console refuses with 402 only when the workspace can't pay, which the dialog explains.
    const last = params.id
      ? data.session.message.list(params.id)?.findLast((message) => message.type === "assistant")
      : undefined

    void dialog.show(() => (
      <DialogUsage
        location={workspace().ref}
        model={current && { providerID: current.provider.id, modelID: current.id, name: current.name }}
        credits={last?.type === "assistant" && last.error?.status === 402}
        onSwitchModel={chooseModel}
      />
    ))
  }

  command.register("composer", () => [
    modelCommand({
      id: "model.choose",
      title: language.t("command.model.choose"),
      description: language.t("command.model.choose.description"),
      keybind: "mod+'",
      slash: "model",
      slashAliases: APP_SLASH_ALIASES.model,
      onSelect: chooseModel,
    }),
    modelCommand({
      id: "model.variant.cycle",
      title: language.t("command.model.variant.cycle"),
      description: language.t("command.model.variant.cycle.description"),
      keybind: "shift+mod+d",
      onSelect: () => model.variant.cycle(),
    }),
    // Each saved preset switches from the keyboard without opening the menu.
    ...(presets()
      ?.valid()
      .slice(0, PRESET_SLOTS)
      .map((_, index) =>
        modelCommand({
          id: `model.preset.${index + 1}`,
          title: language.t("model.presets.switch", { number: index + 1 }),
          description: language.t("model.presets.switch.description", { number: index + 1 }),
          keybind: `alt+${index + 1}`,
          onSelect: () => presets()?.switchTo(index + 1),
        }),
      ) ?? []),
    // With the preset menu on, /fast turns the fast speed on or off, as ⌥F does in the menu: from any other speed it
    // goes back to standard.
    ...(presetMenu() && model.speed?.list().some((speed) => speed.faster)
      ? [
          modelCommand({
            id: "model.speed.fast",
            title: language.t("command.model.speed.fast"),
            description: language.t("command.model.speed.fast.description"),
            slash: "fast",
            onSelect: () => {
              const speed = model.speed

              if (speed) speed.set(speed.current() ? undefined : toggleSpeed(speed.list()))
            },
          }),
        ]
      : []),
    // Only for a model that has other speeds, so nothing about speeds shows for the rest.
    ...(model.speed?.list().length
      ? [
          modelCommand({
            id: "model.speed.cycle",
            title: language.t("command.model.speed.cycle"),
            description: language.t("command.model.speed.cycle.description"),
            slash: "speed",
            onSelect: () => model.speed?.cycle(),
          }),
        ]
      : []),
    viewCommand({
      id: "usage.view",
      title: language.t("command.usage.view"),
      description: language.t("command.usage.view.description"),
      slash: "usage",
      slashAliases: APP_SLASH_ALIASES.usage,
      onSelect: () => void viewUsage(),
    }),
    providerCommand({
      id: "provider.connect",
      title: "Compte mAI",
      description: "Se connecter à votre compte mAI ou consulter votre quota hebdomadaire",
      slash: "login",
      slashAliases: APP_SLASH_ALIASES.login,
      disabled: isMaiAuthSignedIn(),
      onSelect: connectProvider,
    }),
    providerCommand({
      id: "provider.logout",
      title: "Se déconnecter de mAI",
      description: "Fermer votre session mAI active",
      slash: "logout",
      slashAliases: APP_SLASH_ALIASES.logout,
      disabled: !isMaiAuthSignedIn(),
      onSelect: () => {
        void account.logout().then((res) => {
          if (res && res.ok === false) {
            showToast({
              variant: "error",
              title: res.message ?? "Impossible de terminer la déconnexion sur le serveur mAI.",
            })
            return
          }
          showToast({ variant: "default", title: "Déconnecté de mAI" })
        })
      },
    }),
    serverCommand({
      id: "app.update",
      title: "Vérifier les mises à jour",
      description: "Rechercher les nouvelles versions de mAICLI sur mDevsLabs/Web",
      slash: "update",
      slashAliases: APP_SLASH_ALIASES.update,
      onSelect: () => {
        const currentVersion = platform.version ?? resolveCodeAppVersion()
        void Promise.all([
          checkMaiCodeReleaseUpdate(currentVersion, { fetcher: platform.fetch }),
          account.updateCli({ action: "check" }).catch(() => undefined),
        ]).then(([result, cliInfo]) => {
          const installCmd = cliInfo?.command ?? "curl -fsSL https://mai-officiel.vercel.app/install.sh | bash"
          if (result.status === "available") {
            const notesLine = result.notes
              ?.split(/\r?\n/)
              .map((line) => line.trim())
              .find(Boolean)
            const descriptionParts = [
              `Version installée : ${result.currentVersion}.`,
              notesLine ? `Nouveauté : ${notesLine}` : undefined,
              cliInfo?.canAutoUpdate
                ? "Cliquez sur « Mettre à jour » pour lancer la mise à jour locale."
                : "Copiez la commande ou ouvrez GitHub Releases.",
            ].filter(Boolean)
            showToast({
              variant: "success",
              title: `mAICLI ${result.latestVersion} est disponible`,
              description: descriptionParts.join(" "),
              actions: [
                ...(cliInfo?.canAutoUpdate
                  ? [
                      {
                        label: "Mettre à jour",
                        onClick: () => {
                          const pendingId = showToast({
                            variant: "loading" as const,
                            title: `Mise à jour vers mAICLI ${result.latestVersion}…`,
                            description: "Téléchargement et vérification SHA-256 en cours.",
                            persistent: true,
                          })
                          void account.updateCli({ action: "apply", target: result.latestVersion }).then((applied) => {
                            toaster.dismiss(pendingId)
                            if (applied.ok) {
                              showToast({
                                variant: "success",
                                title: `mAICLI ${result.latestVersion} installé`,
                                description: applied.message ?? "Redémarrez la CLI pour utiliser la nouvelle version.",
                              })
                              return
                            }
                            showToast({
                              variant: "error",
                              title: "Échec de mise à jour automatique",
                              description: applied.message ?? installCmd,
                            })
                          })
                        },
                      },
                    ]
                  : []),
                ...(typeof navigator !== "undefined" && navigator.clipboard?.writeText
                  ? [
                      {
                        label: "Copier la commande",
                        onClick: () => {
                          void navigator.clipboard.writeText(installCmd).then(() =>
                            showToast({
                              variant: "success",
                              title: "Commande copiée",
                              description: installCmd,
                            }),
                          )
                        },
                      },
                    ]
                  : []),
                {
                  label: "Ouvrir la version",
                  onClick: () => platform.openExternal(result.url),
                },
              ],
            })
            return
          }
          if (result.status === "up_to_date") {
            showToast({
              variant: "default",
              title: language.t("app.update.upToDate", { version: result.currentVersion }),
            })
            return
          }
          showToast({
            variant: "default",
            title: language.t("app.update.unavailable"),
            description: result.message,
          })
        })
      },
    }),
    providerCommand({
      id: "secret.set",
      title: language.t("command.secret.set"),
      description: language.t("command.secret.set.description"),
      slash: "secret",
      slashAliases: APP_SLASH_ALIASES.secret,
      slashArguments: true,
      disabled: !envSecrets(),
      hidden: !envSecrets(),
      onSelect: (source, input) => openSecretBar(source, input),
    }),
    serverCommand({
      id: "config.reload",
      title: language.t("command.config.reload"),
      description: language.t("command.config.reload.description"),
      slash: "reload",
      slashAliases: APP_SLASH_ALIASES.reload,
      onSelect: () => reloadConfig({ type: "reload.requested" }),
    }),
    agentCommand({
      id: "agent.chat",
      title: language.t("command.agent.chat"),
      description: language.t("command.agent.chat.description"),
      slash: "chat",
      slashAliases: APP_SLASH_ALIASES.chat,
      disabled: !local.agent.visible(),
      onSelect: () => local.agent.set("chat"),
    }),
    agentCommand({
      id: "agent.cycle",
      title: language.t("command.agent.cycle"),
      description: language.t("command.agent.cycle.description"),
      keybind: "mod+.",
      slash: "agent",
      slashAliases: APP_SLASH_ALIASES.agent,
      disabled: !local.agent.visible(),
      onSelect: () => local.agent.move(1),
    }),
    agentCommand({
      id: "agent.cycle.reverse",
      title: language.t("command.agent.cycle.reverse"),
      description: language.t("command.agent.cycle.reverse.description"),
      keybind: "shift+mod+.",
      disabled: !local.agent.visible(),
      onSelect: () => local.agent.move(-1),
    }),
    serverCommand({
      id: "app.exit",
      title: "Quitter mAICLI",
      description: "Fermer la fenêtre mAICLI",
      slash: "exit",
      slashAliases: APP_SLASH_ALIASES.exit,
      onSelect: () => {
        if (typeof window !== "undefined") window.close()
        showToast({
          variant: "default",
          title: "mAICLI",
          description: "Session terminée. Vous pouvez fermer cet onglet si le navigateur l’a laissé ouvert.",
        })
      },
    }),
  ])
}
