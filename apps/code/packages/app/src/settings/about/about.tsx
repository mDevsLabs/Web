import { createMemo, createSignal, onCleanup, untrack } from "solid-js"
import { writeClipboard } from "@mdevs/mai-session-ui/copy"
import { useDialog } from "@mdevs/mai-ui/context/dialog"
import { Tooltip } from "@mdevs/mai-ui/tooltip"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { ExternalLink } from "@/runtime/platform/external-link"
import { showToast } from "@/shell/notifications/toast"
import { AnimatedWordmark } from "./animated-wordmark"
import {
  INITIAL_ABOUT_COPY_STATE,
  selectAboutCopyView,
  transitionAboutCopy,
  type AboutCopyEffect,
  type AboutCopyEvent,
} from "./machine"

export function SettingsAbout(props: { active: boolean }) {
  const language = useLanguage()
  const platform = usePlatform()
  const dialog = useDialog()
  const [copyState, setCopyState] = createSignal(INITIAL_ABOUT_COPY_STATE)
  const copy = createMemo(() => selectAboutCopyView(copyState()))
  const version = () => platform.version ?? language.t("settings.about.devVersion")
  const versionLabel = () => language.t("settings.about.version", { version: version() })
  let copyTimer: ReturnType<typeof setTimeout> | undefined

  const dispatchCopy = (event: AboutCopyEvent) =>
    untrack(() => {
      const previous = copyState()
      const next = transitionAboutCopy(previous, event)

      if (next.state !== previous) setCopyState(next.state)
      next.effects.forEach(runCopyEffect)
    })

  function runCopyEffect(effect: AboutCopyEffect) {
    if (effect.type === "timer.clear") return clearTimeout(copyTimer)

    if (effect.type === "timer.schedule") {
      clearTimeout(copyTimer)
      copyTimer = setTimeout(() => dispatchCopy({ type: effect.event, attempt: effect.attempt }), effect.delayMs)

      return
    }

    if (effect.type === "toast.failed")
      return showToast({ variant: "error", title: language.t("settings.about.copyVersionFailed") })

    const attempt = effect.attempt
    void Promise.try(() =>
      platform.writeClipboardText
        ? platform.writeClipboardText(effect.text).then(() => true)
        : writeClipboard(effect.text),
    ).then(
      (written) => dispatchCopy({ type: written ? "copy.succeeded" : "copy.failed", attempt }),
      () => dispatchCopy({ type: "copy.failed", attempt }),
    )
  }

  onCleanup(() => {
    clearTimeout(copyTimer)
    dispatchCopy({ type: "disposed" })
  })

  const showNotices = async () => {
    const loaded = await import("./notices/dialog").catch(() => undefined)

    if (!loaded) {
      showToast({ variant: "error", title: language.t("settings.about.notices.loadFailed") })

      return
    }

    void dialog.show(() => <loaded.default />)
  }

  return (
    <div class="settings-about-content">
      <div class="settings-about-intro">
        <div class="settings-about-version-line">
          <Tooltip
            value={language.t(copy().copied ? "common.copied" : "ui.message.copy")}
            placement="top"
            forceOpen={copy().forceOpen}
          >
            <button
              type="button"
              class="settings-about-version"
              disabled={copy().disabled}
              aria-label={language.t(copy().copied ? "common.copied" : "ui.message.copy")}
              onClick={() => dispatchCopy({ type: "copy.requested", text: versionLabel() })}
            >
              <span>
                {language.rich("settings.about.version", {
                  version: <bdi dir="ltr">{version()}</bdi>,
                })}
              </span>
            </button>
          </Tooltip>
        </div>
        <p>Licence MIT — Plateforme mAI (mDevsLabs)</p>
      </div>

      <AnimatedWordmark active={props.active} />

      <div class="settings-about-credits">
        <p>
          Développé et maintenu par <strong>mDevsLabs</strong> pour la plateforme souveraine mAI.
        </p>
        <p>Interface propulsée par @mdevs/mai-ui, @mdevs/ui et @mdevs/icons (Lucide ISC &amp; Tabler MIT).</p>
      </div>

      <p class="settings-about-faint">
        <ExternalLink href="https://mai-officiel.vercel.app">
          <bdi dir="ltr">mai-officiel.vercel.app</bdi>
        </ExternalLink>
      </p>

      <div class="settings-about-details">
        <p>Authentification unique mAI (OTP / 2FA) et compte souverain mAI avec quota hebdomadaire de jetons.</p>
        <p>
          <button type="button" class="settings-about-link" onClick={() => void showNotices()}>
            {language.t("settings.about.notices.title")}
          </button>
        </p>
      </div>

      <div class="settings-about-copyright">
        <p>© 2026 mDevsLabs — mAI Code (Licence MIT).</p>
      </div>
    </div>
  )
}
