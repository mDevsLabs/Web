import { expect, test } from "bun:test"
import { permissionPresentation } from "../../src/util/permission"

test("preserves permission roots and self-contained metadata", () => {
  expect(permissionPresentation({ action: "external_directory", resources: ["/*"] }).title).toBe(
    "Accéder au répertoire externe /",
  )
  expect(permissionPresentation({ action: "external_directory", resources: ["C:/*"] }).title).toBe(
    "Accéder au répertoire externe C:/",
  )
  expect(
    permissionPresentation({ action: "webfetch", resources: [], metadata: { url: "https://example.com" } }),
  ).toMatchObject({
    title: "WebFetch https://example.com",
    lines: ["URL : https://example.com"],
  })
  expect(permissionPresentation({ action: "websearch", resources: [], metadata: { query: "releases" } })).toMatchObject(
    {
      title: 'Recherche Web "releases"',
      lines: ["Requête : releases"],
    },
  )
  expect(
    permissionPresentation({
      action: "artifact_publish",
      resources: ["console:mai-officiel.vercel.app:org_1:private"],
      metadata: {
        title: "Report",
        provider: "console",
        destination: "console:mai-officiel.vercel.app:org_1",
        visibility: "private",
      },
    }),
  ).toMatchObject({ title: 'Publier "Report" vers console:mai-officiel.vercel.app:org_1 (private)', lines: [] })
  expect(
    permissionPresentation({
      action: "handoff",
      resources: ["*"],
      metadata: { message: "Ajouter un TTL de 5 minutes.\nConserver la limite LRU." },
    }),
  ).toMatchObject({
    icon: "→",
    title: "Envoyer à l’agent principal",
    lines: ["Ajouter un TTL de 5 minutes.", "Conserver la limite LRU."],
  })
  expect(
    permissionPresentation({
      action: "handoff",
      resources: ["*"],
      input: { message: "Repli depuis l’entrée de l’outil" },
    }),
  ).toMatchObject({
    title: "Envoyer à l’agent principal",
    lines: ["Repli depuis l’entrée de l’outil"],
  })
})
