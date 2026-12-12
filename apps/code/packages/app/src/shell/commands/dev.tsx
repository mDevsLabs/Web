import { useNavigate } from "@solidjs/router"
import { useLanguage } from "@/runtime/i18n/language"
import { useCommand } from "./command"

/** Enregistre le raccourci palette permettant d’ouvrir le Mode Dev mAI Code (`/dev`). */
export function DevCommands() {
  const command = useCommand()
  const language = useLanguage()
  const navigate = useNavigate()

  command.register("dev", () => [
    {
      id: "dev.open",
      title: language.t("command.dev.open"),
      description: language.t("command.dev.open.description"),
      category: language.t("command.category.dev"),
      keybind: "mod+shift+d",
      onSelect: () => navigate("/dev"),
    },
  ])

  return null
}
