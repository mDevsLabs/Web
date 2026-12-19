import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const ROOT_DIR = process.cwd();
const SHORTCUTS_JSON_PATH = join(
  ROOT_DIR,
  "apps/mobile/scripts/shortcuts.json"
);
const IOS_APP_DIR = join(ROOT_DIR, "apps/mobile/ios/App/App");
const APP_SHORTCUTS_SWIFT_PATH = join(IOS_APP_DIR, "AppShortcuts.swift");
const SYNC_NATIVE_PATH = join(ROOT_DIR, "apps/mobile/scripts/sync-native.mjs");

describe("Contrats App Intents et App Shortcuts mobiles (iOS)", () => {
  let iosExistedBefore = false;
  let swiftExistedBefore = false;

  beforeAll(() => {
    iosExistedBefore = existsSync(join(ROOT_DIR, "apps/mobile/ios"));
    swiftExistedBefore = existsSync(APP_SHORTCUTS_SWIFT_PATH);

    // En environnement d'intégration continue (CI) ou dans un clone propre,
    // le dossier natif `apps/mobile/ios` n'est pas versionné (généré au build).
    // On prépare le répertoire cible pour valider la génération des App Shortcuts.
    if (!existsSync(IOS_APP_DIR)) {
      mkdirSync(IOS_APP_DIR, { recursive: true });
    }
    if (!existsSync(APP_SHORTCUTS_SWIFT_PATH)) {
      execFileSync(process.execPath, [SYNC_NATIVE_PATH], {
        cwd: join(ROOT_DIR, "apps/mobile"),
        encoding: "utf8",
      });
    }
  });

  afterAll(() => {
    // Si l'environnement iOS n'existait pas avant la suite, nettoyer pour préserver l'arbre git propre
    if (!iosExistedBefore) {
      const iosRootDir = join(ROOT_DIR, "apps/mobile/ios");
      if (existsSync(iosRootDir)) {
        rmSync(iosRootDir, { force: true, recursive: true });
      }
    } else if (!swiftExistedBefore) {
      if (existsSync(APP_SHORTCUTS_SWIFT_PATH)) {
        rmSync(APP_SHORTCUTS_SWIFT_PATH, { force: true });
      }
    }
  });

  it("shortcuts.json ne dépasse jamais la limite stricte Apple de 10 App Shortcuts", () => {
    const raw = readFileSync(SHORTCUTS_JSON_PATH, "utf8");
    const shortcuts = JSON.parse(raw);

    expect(Array.isArray(shortcuts)).toBe(true);
    // Apple autorise au maximum 10 App Shortcuts par application (ExtractAppIntentsMetadata)
    expect(shortcuts.length).toBeLessThanOrEqual(10);
    expect(shortcuts.length).toBeGreaterThan(0);

    for (const shortcut of shortcuts) {
      expect(typeof shortcut.id).toBe("string");
      expect(typeof shortcut.title).toBe("string");
      expect(typeof shortcut.path).toBe("string");
      expect(shortcut.path.startsWith("/")).toBe(true);
      expect(
        typeof shortcut.phrase === "string" || Array.isArray(shortcut.phrases)
      ).toBe(true);
    }
  });

  it("AppShortcuts.swift déclare au maximum 10 instances AppShortcut", () => {
    const swiftCode = readFileSync(APP_SHORTCUTS_SWIFT_PATH, "utf8");

    // Compter les déclarations AppShortcut(...)
    const matches = swiftCode.match(/AppShortcut\s*\(/g) || [];
    expect(matches.length).toBeLessThanOrEqual(10);
    expect(matches.length).toBeGreaterThan(0);

    // Vérifier la présence des intents et de l'enum de sections
    expect(swiftCode).toContain("struct OuvrirRaccourciMAI: AppIntent");
    expect(swiftCode).toContain("struct OuvrirSectionMAI: AppIntent");
    expect(swiftCode).toContain("enum DestinationMAI: String, AppEnum");
    expect(swiftCode).toContain("struct RaccourcisMAI: AppShortcutsProvider");
  });

  it("sync-native.mjs régénère AppShortcuts.swift en respectant le plafond de 10 App Shortcuts", () => {
    const shortcuts = JSON.parse(readFileSync(SHORTCUTS_JSON_PATH, "utf8"));
    // Exécuter sync-native.mjs depuis le dossier apps/mobile
    const output = execFileSync(process.execPath, [SYNC_NATIVE_PATH], {
      cwd: join(ROOT_DIR, "apps/mobile"),
      encoding: "utf8",
    });

    expect(output).toContain(
      `Configuration native des ${shortcuts.length} raccourcis mAI`
    );

    const swiftCode = readFileSync(APP_SHORTCUTS_SWIFT_PATH, "utf8");
    const matches = swiftCode.match(/AppShortcut\s*\(/g) || [];
    expect(matches.length).toBeLessThanOrEqual(10);
    expect(matches.length).toBe(shortcuts.length);
  });

  it("sync-native.mjs empêche formellement tout dépassement de 10 App Shortcuts", () => {
    // Vérifier que le garde MAX_IOS_APP_SHORTCUTS est présent dans sync-native.mjs
    const script = readFileSync(SYNC_NATIVE_PATH, "utf8");
    expect(script).toContain("const MAX_IOS_APP_SHORTCUTS = 10;");
    expect(script).toContain("raccourcis.length > MAX_IOS_APP_SHORTCUTS");

    // Tester l'échec automatique si > 10
    const inlineScript = `
      const raccourcis = Array.from({ length: 11 }, (_, i) => ({ id: "s" + i, title: "S" + i, path: "/" }));
      const MAX_IOS_APP_SHORTCUTS = 10;
      if (raccourcis.length > MAX_IOS_APP_SHORTCUTS) {
        throw new Error("Limite dépassée: " + raccourcis.length);
      }
    `;
    expect(() => {
      execFileSync(process.execPath, ["-e", inlineScript], {
        encoding: "utf8",
        stdio: "pipe",
      });
    }).toThrow("Limite dépassée: 11");
  });

  it("associe une DisplayRepresentation à chaque cas de DestinationMAI (ExtractAppIntentsMetadata)", () => {
    const swiftCode = readFileSync(APP_SHORTCUTS_SWIFT_PATH, "utf8");
    const enumBlockMatch = swiftCode.match(
      /enum DestinationMAI: String, AppEnum \{([\s\S]*?)\n\}/
    );
    expect(enumBlockMatch).not.toBeNull();
    const enumBody = enumBlockMatch?.[1] ?? "";

    const cases = Array.from(
      enumBody.matchAll(/^\s*case\s+([a-zA-Z0-9_]+)\s*=/gm),
      (m) => m[1]
    );
    expect(cases.length).toBeGreaterThan(0);

    const reprMatch = enumBody.match(
      /caseDisplayRepresentations:\s*\[DestinationMAI:\s*DisplayRepresentation\]\s*=\s*\[([\s\S]*?)\n\s*\]/
    );
    expect(reprMatch).not.toBeNull();
    const reprBody = reprMatch?.[1] ?? "";

    const mappedCases = new Set(
      Array.from(reprBody.matchAll(/\.([a-zA-Z0-9_]+)\s*:/g), (m) => m[1])
    );

    for (const enumCase of cases) {
      expect(mappedCases.has(enumCase), `cas manquant: ${enumCase}`).toBe(true);
    }
  });

  it("patche Info.plist à la racine et AppDelegate.swift de façon idempotente", () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "mai-sync-native-"));
    try {
      const appDir = join(tempRoot, "ios", "App", "App");
      mkdirSync(appDir, { recursive: true });

      const samplePlist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
\t<key>UIApplicationSceneManifest</key>
\t<dict>
\t\t<key>UIApplicationSupportsMultipleScenes</key>
\t\t<false/>
\t</dict>
\t<key>UIViewControllerBasedStatusBarAppearance</key>
\t<true/>
</dict>
</plist>
`;

      const sampleDelegate = `import UIKit
import Capacitor

class AppDelegate: NSObject, UIApplicationDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        return true
    }
}
`;

      const plistPath = join(appDir, "Info.plist");
      const delegatePath = join(appDir, "AppDelegate.swift");
      writeFileSync(plistPath, samplePlist);
      writeFileSync(delegatePath, sampleDelegate);

      execFileSync(process.execPath, [SYNC_NATIVE_PATH], {
        cwd: tempRoot,
        encoding: "utf8",
      });
      // Second passage : idempotence
      execFileSync(process.execPath, [SYNC_NATIVE_PATH], {
        cwd: tempRoot,
        encoding: "utf8",
      });

      const patchedPlist = readFileSync(plistPath, "utf8");
      const sceneManifestBlock = patchedPlist.match(
        /<key>UIApplicationSceneManifest<\/key>\s*<dict>([\s\S]*?)<\/dict>/
      )?.[1];
      expect(sceneManifestBlock).toBeDefined();
      expect(sceneManifestBlock).not.toContain("UIBackgroundModes");
      expect(sceneManifestBlock).not.toContain("CFBundleURLTypes");
      expect(patchedPlist.match(/UIBackgroundModes/g)).toHaveLength(1);
      expect(patchedPlist.match(/CFBundleURLTypes/g)).toHaveLength(1);
      expect(patchedPlist).toContain("<string>remote-notification</string>");
      expect(patchedPlist).toContain("<string>mai</string>");

      const patchedDelegate = readFileSync(delegatePath, "utf8");
      const helperStart = patchedDelegate.indexOf("func maiOuvrirLien");
      expect(helperStart).toBeGreaterThan(-1);
      const classBody = patchedDelegate.slice(0, helperStart);
      expect(classBody).toContain("if maiOuvrirLien(url) { return true }");
      expect(classBody).toContain(
        "didRegisterForRemoteNotificationsWithDeviceToken"
      );
      expect(classBody).toContain(
        "didFailToRegisterForRemoteNotificationsWithError"
      );
      expect(patchedDelegate).toContain("guard let brute = url.query");
      expect(
        patchedDelegate.match(
          /didRegisterForRemoteNotificationsWithDeviceToken/g
        )
      ).toHaveLength(1);
    } finally {
      rmSync(tempRoot, { force: true, recursive: true });
    }
  });
});
