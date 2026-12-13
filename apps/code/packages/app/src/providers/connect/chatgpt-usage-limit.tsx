import { Button } from "@mdevs/mai-ui/button"
import { useDialog } from "@mdevs/mai-ui/context/dialog"
import { Dialog, DialogTitle } from "@mdevs/mai-ui/dialog"
import { usePlatform } from "@/runtime/platform/platform"

export function DialogChatGPTUsageLimit(_props: { workspace?: boolean }) {
  const dialog = useDialog()
  const platform = usePlatform()

  return (
    <Dialog fit containerClass="!rounded-xl">
      <div class="flex w-full flex-col items-center px-8 pb-8 pt-9 text-center [font-family:var(--v2-font-family-sans)]">
        <div class="mt-2 max-w-[290px] text-[20px] font-[530] leading-7 tracking-[-0.3px] text-v2-text-text-base">
          <DialogTitle>Quota hebdomadaire mAI atteint</DialogTitle>
        </div>
        <p class="mt-3 text-[13px] leading-5 text-v2-text-text-muted">
          Votre quota de jetons mAI est épuisé pour la période en cours. Attendez sa réinitialisation ou consultez votre
          forfait sur mAI.
        </p>
        <Button
          variant="contrast"
          size="large"
          class="mt-6 w-full"
          autofocus
          onClick={() => {
            platform.openExternal("https://mai-officiel.vercel.app/pricing")
            dialog.close()
          }}
        >
          Gérer mon forfait mAI
        </Button>
        <Button variant="ghost" size="large" class="mt-2 w-full" onClick={() => dialog.close()}>
          Fermer
        </Button>
      </div>
    </Dialog>
  )
}
