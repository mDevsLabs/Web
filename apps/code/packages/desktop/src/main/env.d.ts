interface ImportMetaEnv {
  readonly MAI_CODE_CHANNEL: string
  readonly MAI_CODE_VERSION?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
