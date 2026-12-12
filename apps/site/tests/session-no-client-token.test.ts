import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// BUG-M08 : le JWT ne doit plus être écrit dans localStorage ni dans un
// cookie JavaScript. Ce test scanne les fichiers clients qui manipulaient
// autrefois la session ; toute réintroduction échoue ici.

const CLIENT_FILES = [
  "lib/auth-storage.ts",
  "lib/mai-api.ts",
  "components/auth-provider.tsx",
  "components/account/devices-list.tsx",
  "app/account/keys/KeysClient.tsx",
  "app/account/requests/RequestsClient.tsx",
  "app/account/config/ConfigClient.tsx",
  "app/account/config/useConfigCatalog.ts",
  "app/account/models/shared/useModelCatalog.ts",
];

function read(relativePath: string): string {
  return readFileSync(
    fileURLToPath(new URL(`../${relativePath}`, import.meta.url)),
    "utf8"
  );
}

describe("session côté client", () => {
  it.each(CLIENT_FILES)("%s n'écrit aucun jeton persistant", (file) => {
    const source = read(file);
    expect(source).not.toMatch(/localStorage\s*\.\s*setItem/);
    expect(source).not.toMatch(/sessionStorage\s*\.\s*setItem/);
    // Aucun cookie porteur d'une valeur de jeton.
    expect(source).not.toMatch(
      /document\.cookie\s*=\s*[^\n]*(?:\$\{[^}]*token|token=|mai_token)/i
    );
    // Aucun Bearer recopié depuis un état client.
    expect(source).not.toMatch(/Bearer\s*\$\{\s*token/i);
  });
});
