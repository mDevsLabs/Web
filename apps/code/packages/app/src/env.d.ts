interface ImportMetaEnv {
  /** Vite's `base`, the path the build is served under, such as `/mai/`; `/` at the root. */
  readonly BASE_URL: string
  readonly VITE_MAI_CODE_SERVER_MODE?: "none" | "origin"
  readonly VITE_MAI_CODE_SERVER_HOST: string
  readonly VITE_MAI_CODE_SERVER_PORT: string
  readonly VITE_MAI_CODE_CHANNEL?: "local" | "dev" | "beta" | "prod"
  /** The release of the CLI whose server embeds this build. Absent in the hosted web app. */
  readonly VITE_MAI_CODE_VERSION?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}

declare module "*.png" {
  const src: string
  export default src
}

declare module "*.mp4" {
  const src: string
  export default src
}

export declare module "solid-js" {
  namespace JSX {
    interface Directives {
      sortable: true
    }

    // The Element Timing attribute, which Solid's DOM types do not list.
    interface ImgHTMLAttributes<T> {
      elementtiming?: string
    }
  }
}
