import pkg from "../../../package.json"

export function desktopVersion() {
  return import.meta.env.MAI_CODE_VERSION ?? pkg.version
}
