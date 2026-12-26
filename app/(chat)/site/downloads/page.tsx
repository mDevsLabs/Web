import { getAppVersion } from "@/lib/site/app-version";
import { DESKTOP_APP, getDesktopPlatforms } from "@/lib/site/downloads-data";
import { DownloadsClient } from "./DownloadsClient";

export const metadata = {
  description:
    "Téléchargez mAI Desktop pour Windows, macOS, Linux, iOS et Android, et installez mAI CLI via cURL ou npm.",
  title: "Téléchargements",
};

export default function DownloadPage() {
  const version = getAppVersion();

  return (
    <DownloadsClient
      app={DESKTOP_APP}
      platforms={getDesktopPlatforms(version)}
      version={version}
    />
  );
}
