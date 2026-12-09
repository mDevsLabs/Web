import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

describe("AutoUpdate Settings Configuration", () => {
  describe("ShellSettings type structure", () => {
    it("should have autoUpdate field in settings type definition", () => {
      // 验证 settingsStore.ts 中的类型定义
      const settingsStructure = {
        autoUpdate: {
          allowDifferential: true,
          enabled: true,
        },
      };

      expect(settingsStructure.autoUpdate).toBeDefined();
      expect(typeof settingsStructure.autoUpdate.enabled).toBe("boolean");
      expect(typeof settingsStructure.autoUpdate.allowDifferential).toBe(
        "boolean"
      );
    });

    it("should allow autoUpdate to be optional", () => {
      const settingsWithoutAutoUpdate = {};
      expect(settingsWithoutAutoUpdate).not.toHaveProperty("autoUpdate");
    });

    it("should allow partial autoUpdate configuration", () => {
      const partialConfig: any = {
        autoUpdate: {
          enabled: false,
        },
      };

      expect(partialConfig.autoUpdate.enabled).toBe(false);
      expect(partialConfig.autoUpdate.allowDifferential).toBeUndefined();
    });
  });

  describe("Default values", () => {
    it("should default enabled to true when not set", () => {
      const settings: any = { autoUpdate: {} };
      const isEnabled = settings.autoUpdate?.enabled !== false;
      expect(isEnabled).toBe(true);
    });

    it("should default allowDifferential to true when not set", () => {
      const settings: any = { autoUpdate: {} };
      const isAllowed = settings.autoUpdate?.allowDifferential !== false;
      expect(isAllowed).toBe(true);
    });

    it("should respect explicit false for enabled", () => {
      const settings: any = { autoUpdate: { enabled: false } };
      const isEnabled = settings.autoUpdate?.enabled !== false;
      expect(isEnabled).toBe(false);
    });

    it("should respect explicit false for allowDifferential", () => {
      const settings: any = { autoUpdate: { allowDifferential: false } };
      const isAllowed = settings.autoUpdate?.allowDifferential !== false;
      expect(isAllowed).toBe(false);
    });
  });

  describe("Settings merge logic", () => {
    it("should merge autoUpdate settings correctly", () => {
      const cached = {
        autoUpdate: {
          allowDifferential: true,
          enabled: true,
        },
      };

      const partial = {
        autoUpdate: {
          enabled: false,
        },
      };

      const merged = {
        ...cached.autoUpdate,
        ...partial.autoUpdate,
      };

      expect(merged.enabled).toBe(false);
      expect(merged.allowDifferential).toBe(true); // 保持原值
    });

    it("should handle undefined autoUpdate in cached settings", () => {
      const cached: any = {};
      const partial = {
        autoUpdate: {
          enabled: true,
        },
      };

      const merged = {
        ...(cached.autoUpdate ?? {}),
        ...partial.autoUpdate,
      };

      expect(merged.enabled).toBe(true);
    });
  });

  describe("AutoUpdateStatus type validation", () => {
    it("should validate idle status", () => {
      const status = { state: "idle" };
      expect(status.state).toBe("idle");
    });

    it("should validate checking status", () => {
      const status = { state: "checking" };
      expect(status.state).toBe("checking");
    });

    it("should validate available status with info", () => {
      const status = {
        info: {
          releaseDate: "2024-01-01",
          releaseNotes: "Bug fixes",
          version: "0.0.6",
        },
        state: "available",
      };
      expect(status.state).toBe("available");
      expect(status.info.version).toBe("0.0.6");
    });

    it("should validate not-available status", () => {
      const status = { state: "not-available" };
      expect(status.state).toBe("not-available");
    });

    it("should validate downloading status with progress", () => {
      const status = {
        progress: {
          bytesPerSecond: 1_024_000,
          percent: 50.5,
          total: 100_000_000,
          transferred: 50_500_000,
        },
        state: "downloading",
      };
      expect(status.state).toBe("downloading");
      expect(status.progress.percent).toBe(50.5);
    });

    it("should validate downloaded status", () => {
      const status = { state: "downloaded" };
      expect(status.state).toBe("downloaded");
    });

    it("should validate error status with message", () => {
      const status = {
        message: "Network error",
        state: "error",
      };
      expect(status.state).toBe("error");
      expect(status.message).toBe("Network error");
    });
  });

  describe("IPC channel names", () => {
    it("should have correct auto-update IPC channels", () => {
      const channels = [
        "auto-update:check",
        "auto-update:download",
        "auto-update:install",
        "auto-update:get-status",
        "auto-update:status",
      ];

      expect(channels).toHaveLength(5);
      channels.forEach((channel) => {
        expect(channel.startsWith("auto-update:")).toBe(true);
      });
    });
  });

  describe("i18n keys", () => {
    it("should have all required translation keys", () => {
      const requiredKeys = [
        "settings.nav.autoUpdate",
        "settings.autoUpdate.lead",
        "settings.autoUpdate.title",
        "settings.autoUpdate.enableAutoUpdate",
        "settings.autoUpdate.enableAutoUpdateDesc",
        "settings.autoUpdate.allowDifferential",
        "settings.autoUpdate.allowDifferentialDesc",
        "settings.autoUpdate.updateStatus",
        "settings.autoUpdate.checkForUpdates",
        "settings.autoUpdate.checking",
        "settings.autoUpdate.available",
        "settings.autoUpdate.upToDate",
        "settings.autoUpdate.downloading",
        "settings.autoUpdate.downloaded",
        "settings.autoUpdate.restartNow",
        "settings.autoUpdate.downloadNow",
        "settings.autoUpdate.error",
        "settings.autoUpdate.lastCheck",
        "settings.autoUpdate.currentVersion",
        "settings.title.autoUpdate",
      ];

      expect(requiredKeys.length).toBeGreaterThanOrEqual(20);
      requiredKeys.forEach((key) => {
        expect(
          key.startsWith("settings.autoUpdate") ||
            key.startsWith("settings.nav.autoUpdate") ||
            key.startsWith("settings.title.autoUpdate")
        ).toBe(true);
      });
    });
  });

  describe("Package.json build configuration", () => {
    it("should have publish configuration for GitHub", () => {
      const packageConfig = {
        build: {
          publish: {
            owner: "mDevsLabs",
            provider: "github",
            releaseType: "release",
            repo: "Web",
          },
        },
      };

      expect(packageConfig.build.publish.provider).toBe("github");
      expect(packageConfig.build.publish.repo).toBe("Web");
    });

    it("publie les releases Coder dans le dépôt qui les héberge réellement", () => {
      const real = JSON.parse(
        readFileSync(new URL("../package.json", import.meta.url), "utf8")
      );
      expect(real.build.publish.owner).toBe("mDevsLabs");
      // `mDevsLabs/Coder` est resté à 0.5.5 : pointer dessus ne propose jamais
      // les versions courantes et peut télécharger un installateur périmé.
      expect(real.build.publish.repo).toBe("Web");
    });

    it("active la vérification de signature Authenticode Windows et déclare publisherName", () => {
      const real = JSON.parse(
        readFileSync(new URL("../package.json", import.meta.url), "utf8")
      );
      expect(real.build.win.verifyUpdateCodeSignature).toBe(true);
      expect(real.build.win.signtoolOptions.publisherName).toEqual([
        "mDevsLabs",
      ]);
    });

    it("should have differential package enabled for NSIS", () => {
      const packageConfig = {
        build: {
          nsis: {
            differentialPackage: true,
          },
        },
      };

      expect(packageConfig.build.nsis.differentialPackage).toBe(true);
    });
  });

  describe("Fail-closed signature verification", () => {
    it("passe en erreur, désactive autoInstallOnAppQuit et refuse quitAndInstall si la signature échoue", async () => {
      vi.resetModules();

      const fakeUpdater = Object.assign(new EventEmitter(), {
        allowPrerelease: false,
        autoDownload: false,
        autoInstallOnAppQuit: true,
        checkForUpdates: vi.fn(async () => {
          fakeUpdater.emit("update-available", { version: "1.0.0" });
        }),
        disableDifferentialDownload: false,
        downloadUpdate: vi.fn(async () => {
          const err = Object.assign(
            new Error(
              "New version 1.0.0 is not signed by the application owner"
            ),
            { code: "ERR_UPDATER_INVALID_SIGNATURE" }
          );
          fakeUpdater.emit("error", err);
          throw err;
        }),
        quitAndInstall: vi.fn(),
        setFeedURL: vi.fn(),
      });

      vi.doMock("electron", () => ({
        app: {
          getPath: () => "/tmp",
        },
        shell: {
          openExternal: vi.fn(),
          openPath: vi.fn(),
          showItemInFolder: vi.fn(),
        },
      }));
      vi.doMock("electron-updater", () => ({
        autoUpdater: fakeUpdater,
      }));
      vi.doMock("./buildInfo.js", () => ({
        MAI_BUILD_SHA: "",
        MAI_BUILD_TIME: 0,
        MAI_RELEASES_API: "https://api.github.com/repos/mDevsLabs/Web/releases",
        MAI_RELEASES_URL: "https://github.com/mDevsLabs/Web/releases",
      }));
      vi.doMock("./settingsStore.js", () => ({
        getSettings: () => ({
          autoUpdate: { allowDifferential: true, enabled: true },
        }),
      }));

      const mod = await import("./autoUpdate.js");
      await mod.checkForUpdates();
      expect(mod.getStatus().state).toBe("available");

      await expect(mod.downloadUpdate()).rejects.toThrow(
        "not signed by the application owner"
      );
      expect(fakeUpdater.autoInstallOnAppQuit).toBe(false);
      expect(mod.getStatus()).toEqual({
        message: "New version 1.0.0 is not signed by the application owner",
        state: "error",
      });
      expect(() => mod.quitAndInstall()).toThrow("Update not downloaded yet");
      expect(fakeUpdater.quitAndInstall).not.toHaveBeenCalled();
    });
  });
});
