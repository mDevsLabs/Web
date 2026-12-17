export const MAI_CODE_RELEASES_API_URL = "https://api.github.com/repos/mDevsLabs/Web/releases/latest"
export const MAI_CODE_RELEASES_PAGE_URL = "https://github.com/mDevsLabs/Web/releases/latest"

export type MaiReleaseCheckResult =
  | { readonly status: "up_to_date"; readonly currentVersion: string; readonly latestVersion: string }
  | {
      readonly status: "available"
      readonly currentVersion: string
      readonly latestVersion: string
      readonly url: string
      readonly notes?: string
    }
  | { readonly status: "unavailable"; readonly currentVersion: string; readonly message: string }

function parseSemverTuple(raw: string): [number, number, number] | undefined {
  const match = raw.trim().match(/([0-9]+)\.([0-9]+)\.([0-9]+)/)
  if (!match) return undefined
  return [Number(match[1]), Number(match[2]), Number(match[3])]
}

function isNewerSemver(latest: string, current: string): boolean {
  const a = parseSemverTuple(latest)
  const b = parseSemverTuple(current)
  if (!a || !b) return false
  for (let i = 0; i < 3; i += 1) {
    if (a[i] !== b[i]) return a[i] > b[i]
  }
  return false
}

export async function checkMaiCodeReleaseUpdate(
  currentVersion: string,
  options?: {
    readonly releasesUrl?: string
    readonly fetcher?: typeof fetch
  },
): Promise<MaiReleaseCheckResult> {
  const releasesUrl = options?.releasesUrl || MAI_CODE_RELEASES_API_URL
  const fetcher = options?.fetcher ?? fetch
  try {
    const response = await fetcher(releasesUrl, {
      headers: {
        Accept: "application/vnd.github+json",
      },
      signal: AbortSignal.timeout(6000),
    })
    if (!response.ok) {
      return {
        status: "unavailable",
        currentVersion,
        message: `Current version ${currentVersion}. Unable to reach mDevsLabs/Web releases (HTTP ${response.status}).`,
      }
    }
    const payload = (await response.json()) as {
      tag_name?: unknown
      name?: unknown
      html_url?: unknown
      body?: unknown
    }
    const tagRaw =
      typeof payload.tag_name === "string" ? payload.tag_name : typeof payload.name === "string" ? payload.name : ""
    const parsed = parseSemverTuple(tagRaw)
    if (!parsed) {
      return {
        status: "unavailable",
        currentVersion,
        message: `Current version ${currentVersion}. Could not parse latest release version.`,
      }
    }
    const latestVersion = `${parsed[0]}.${parsed[1]}.${parsed[2]}`
    const url = typeof payload.html_url === "string" ? payload.html_url : MAI_CODE_RELEASES_PAGE_URL
    const notes = typeof payload.body === "string" && payload.body.trim() ? payload.body.trim() : undefined
    if (isNewerSemver(latestVersion, currentVersion)) {
      return {
        status: "available",
        currentVersion,
        latestVersion,
        url,
        ...(notes ? { notes } : {}),
      }
    }
    return { status: "up_to_date", currentVersion, latestVersion }
  } catch {
    return {
      status: "unavailable",
      currentVersion,
      message: `Current version ${currentVersion}. Check releases manually at ${MAI_CODE_RELEASES_PAGE_URL}.`,
    }
  }
}
