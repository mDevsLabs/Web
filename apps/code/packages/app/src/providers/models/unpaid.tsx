import { Button } from "@mdevs/mai-ui/button"
import { Dialog, DialogBody, DialogHeader, DialogTitle } from "@mdevs/mai-ui/dialog"
import { Icon } from "@mdevs/mai-ui/icon"
import { MenuScroll } from "@mdevs/mai-ui/menu-scroll"
import { Tooltip } from "@mdevs/mai-ui/tooltip"
import { useDialog } from "@mdevs/mai-ui/context/dialog"
import { createMemo, onCleanup, onMount, type Component, For, Show } from "solid-js"
import { useLocal, type ModelSelection } from "@/providers/models/selection"
import { decode64 } from "@/runtime/persistence/base64"
import { useLanguage } from "@/runtime/i18n/language"
import { ModelTooltip } from "./tooltip"

type ModelState = ModelSelection

export const DialogSelectModelUnpaid: Component<{ model?: ModelState }> = (props) => {
  const local = useLocal()
  const model = props.model ?? local.model
  const dialog = useDialog()
  const directory = () => decode64(local.slug())
  const language = useLanguage()
  const modelKey = (item: ReturnType<ModelState["list"]>[number]) => `${item.provider.id}:${item.id}`

  const currentKey = createMemo(() => {
    const c = model.current()
    return c ? `${c.provider.id}:${c.id}` : undefined
  })

  const maiModels = createMemo(() => model.list().filter((item) => item.provider.id === "mai"))

  const openMaiAccount = () => {
    void import("@/providers/connect/dialog").then((x) => {
      void dialog.show(() => <x.DialogConnectProvider directory={directory()} selection={model} />)
    })
  }

  const selectModel = (item: ReturnType<ModelState["list"]>[number]) => {
    model.set({ modelID: item.id, providerID: item.provider.id }, { recent: true })
    dialog.close()
  }

  let listEl: HTMLDivElement | undefined
  onMount(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return
      if (!listEl) return
      const buttons = Array.from(listEl.querySelectorAll<HTMLButtonElement>("button"))
      if (buttons.length === 0) return
      const active = document.activeElement
      const index = active instanceof HTMLButtonElement ? buttons.indexOf(active) : -1
      const next =
        index < 0 ? (e.key === "ArrowDown" ? 0 : buttons.length - 1) : index + (e.key === "ArrowDown" ? 1 : -1)
      buttons[(next + buttons.length) % buttons.length]?.focus()
      e.preventDefault()
    }
    document.addEventListener("keydown", handleKeyDown)
    onCleanup(() => document.removeEventListener("keydown", handleKeyDown))
  })

  return (
    <Dialog
      size="large"
      fit
      class="[font-family:var(--v2-font-family-sans)] [&_[data-slot=dialog-header]]:!px-5 [&_[data-slot=dialog-header]]:!pb-1 [&_[data-slot=dialog-header-title]]:!text-[15px] [&_[data-slot=dialog-header-title]]:!tracking-[-0.13px]"
    >
      <DialogHeader closeLabel={language.t("common.close")}>
        <DialogTitle>Modèles mAI</DialogTitle>
      </DialogHeader>
      <DialogBody class="min-h-0 gap-0">
        <MenuScroll viewportClass="px-2 pb-2">
          <div ref={listEl} class="flex min-h-0 flex-col gap-3">
            <Show
              when={maiModels().length > 0}
              fallback={
                <div class="px-2 py-2 text-xs text-v2-text-text-muted">
                  Aucun modèle disponible hors connexion. Connectez votre compte mAI pour accéder aux modèles et envoyer
                  des messages.
                </div>
              }
            >
              <div data-section="mai-models" class="flex w-full flex-col items-start">
                <For each={maiModels()}>
                  {(item) => (
                    <Tooltip
                      class="w-full"
                      placement="right-start"
                      gutter={6}
                      openDelay={0}
                      contentStyle={{ "font-family": "var(--v2-font-family-sans)" }}
                      value={<ModelTooltip model={item} latest={item.latest} free={false} v2 />}
                    >
                      <button
                        type="button"
                        class="flex w-full scroll-my-3.5 flex-row items-center gap-1.5 rounded-md px-3 py-2 text-left text-[13px] font-[530] leading-5 tracking-[-0.04px] text-v2-text-text-base hover:bg-v2-overlay-simple-overlay-hover focus-visible:-outline-offset-2"
                        onClick={() => selectModel(item)}
                      >
                        <span class="min-w-0 truncate">{item.name}</span>
                        <Show when={currentKey() === modelKey(item)}>
                          <Icon name="check" class="ml-auto size-4 shrink-0 text-v2-icon-icon-base" />
                        </Show>
                      </button>
                    </Tooltip>
                  )}
                </For>
              </div>
            </Show>

            <div class="flex items-center justify-between gap-2 border-t border-v2-border-border-muted px-2 pt-3">
              <span class="text-xs text-v2-text-text-muted">
                Connectez votre compte mAI pour synchroniser vos modèles et consulter votre quota.
              </span>
              <Button type="button" variant="submit" size="small" onClick={openMaiAccount}>
                Compte mAI
              </Button>
            </div>
          </div>
        </MenuScroll>
      </DialogBody>
    </Dialog>
  )
}
