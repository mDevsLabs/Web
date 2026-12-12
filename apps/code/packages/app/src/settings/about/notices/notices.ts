import upstreamLicense from "../../../../../../LICENSE?raw"
import apache from "./apache-2.0.txt?raw"
import betterOfficeNotice from "./betteroffice-notice.txt?raw"
import { crates, crateTexts } from "./crates"

/**
 * Notices logicielles tiers livrées avec mAI Code conformément aux exigences
 * d'attribution des licences open source (MIT, ISC, Apache 2.0).
 */
export const notices = [
  {
    name: "mAI Code (cœur applicatif)",
    detail: "Socle applicatif CLI / Desktop / Core sous licence MIT",
    detailKey: undefined,
    url: "https://github.com/mDevsLabs/Web",
    license: "Licence MIT",
    notice: "© 2026 mDevsLabs (inclut composants initiaux sous licence MIT)",
    text: upstreamLicense,
  },
  {
    name: "@mdevs/icons (Lucide & Tabler Icons)",
    detail: "Icônes SVG de l'interface mAI Code (Lucide sous licence ISC, Tabler sous licence MIT)",
    detailKey: undefined,
    url: undefined,
    license: "Licence ISC / Licence MIT",
    notice: "Copyright (c) Lucide Contributors (ISC) — Copyright (c) Paweł Kuna / Tabler Icons (MIT)",
    text: upstreamLicense,
  },
  {
    name: "BetterOffice",
    detail: "@betteroffice/docx, @betteroffice/xlsx, @betteroffice/pptx, @betteroffice/fonts",
    detailKey: undefined,
    url: "https://github.com/openooxml/betteroffice",
    license: "Apache License 2.0",
    notice: `${betterOfficeNotice.trim()}\nCopyright 2026 The OpenOOXML contributors`,
    text: apache,
  },
  {
    name: "eigenpal docx editor",
    detail: undefined,
    detailKey: "settings.about.notices.eigenpal" as const,
    url: "https://github.com/eigenpal/docx-editor",
    license: "Apache License 2.0",
    notice: "Copyright 2026 EigenPal Inc.",
    text: apache,
  },
]

/**
 * Bibliothèques Rust compilées dans les moteurs WebAssembly de prévisualisation Office.
 */
export const crateNotices = {
  crates,
  texts: [...crateTexts, { id: "apache-2.0", license: "Apache-2.0", title: "Apache License 2.0", text: apache }],
}
