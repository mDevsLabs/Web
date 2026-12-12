import { usePlatform } from "@/runtime/platform/platform"
import { useSettings } from "@/settings/model"

export function useProjectNavigation() {
  const platform = usePlatform()

  if (platform.platform !== "desktop") return () => false

  const settings = useSettings()

  return () => {
    // The navigation prototype keeps Home in the sidebar.
    if (settings.appearance.tabLayout() !== "vertical" || settings.appearance.navigationPrototype()) return false

    return settings.general.sidebarOrganize() === "customize"
  }
}
