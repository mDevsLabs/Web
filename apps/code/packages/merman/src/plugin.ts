import { Plugin } from "@mdevs/mai-plugin/tui"
import { createMermaidCodeBlockRenderer } from "./markdown.js"
import { resolveMaiCodeDiagramPalette } from "./palette.js"

export default Plugin.define({
  id: "mai.merman",
  setup(context) {
    context.markdown.registerCodeBlockRenderer(
      "mermaid",
      createMermaidCodeBlockRenderer(context.renderer, () => ({
        colors: resolveMaiCodeDiagramPalette(context.theme, context.themeMode),
      })),
    )
  },
})
