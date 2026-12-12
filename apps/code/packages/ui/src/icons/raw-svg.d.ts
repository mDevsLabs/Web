/// <reference types="vite/client" />

declare module "@mdevs/icons/svg/*.svg?raw" {
  const svgContent: string
  export default svgContent
}

declare module "@mdevs/icons/svg/*?raw" {
  const svgContent: string
  export default svgContent
}
