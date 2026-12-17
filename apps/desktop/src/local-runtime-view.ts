import { type BrowserWindow, WebContentsView } from "electron";

/**
 * Contrôleur du Runtime Local intégré dans mAI Desktop (Option 2, Q12 & Q13).
 *
 * Au lieu de lancer une fenêtre OS séparée pour mAI Code, mAI Desktop embarque
 * une `WebContentsView` chargée sur l'interface SolidJS (`apps/code/packages/app`)
 * reliée au serveur local `mai serve` (`127.0.0.1`), positionnée sous la barre
 * de navigation unifiée mAI.
 */

export type LocalSessionSummary = {
  agent: string;
  directory: string;
  id: string;
  source: "local";
  timeUpdated: number;
  title: string;
};

export type LocalRuntimeViewBounds = {
  height: number;
  width: number;
  x: number;
  y: number;
};

export class LocalRuntimeViewController {
  private view: WebContentsView | null = null;
  private serverOrigin: string | null = null;
  private authHeader: string | null = null;
  private visible = false;

  configureServer(params: { origin: string; password: string }) {
    this.serverOrigin = params.origin.replace(/\/$/, "");
    const encoded = Buffer.from(`mai:${params.password}`, "utf8").toString(
      "base64"
    );
    this.authHeader = `Basic ${encoded}`;
  }

  ensureAttached(
    parentWindow: BrowserWindow,
    options: { mode: "agent" | "plan"; sessionId?: string }
  ): boolean {
    if (!this.serverOrigin) {
      return false;
    }

    if (!this.view) {
      this.view = new WebContentsView({
        webPreferences: {
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
        },
      });
      parentWindow.contentView.addChildView(this.view);
    }

    const url = new URL(this.serverOrigin);
    url.searchParams.set("maiDesktopEmbedded", "1");
    url.searchParams.set("mode", options.mode);
    if (options.sessionId) {
      url.searchParams.set("session", options.sessionId);
    }

    const currentUrl = this.view.webContents.getURL();
    if (currentUrl !== url.toString()) {
      void this.view.webContents.loadURL(url.toString(), {
        extraHeaders: this.authHeader
          ? `Authorization: ${this.authHeader}\n`
          : undefined,
      });
    }

    this.visible = true;
    this.view.setVisible(true);
    return true;
  }

  setBounds(bounds: LocalRuntimeViewBounds) {
    if (!this.view) {
      return;
    }
    this.view.setBounds({
      height: Math.max(0, Math.round(bounds.height)),
      width: Math.max(0, Math.round(bounds.width)),
      x: Math.max(0, Math.round(bounds.x)),
      y: Math.max(0, Math.round(bounds.y)),
    });
  }

  hide() {
    this.visible = false;
    this.view?.setVisible(false);
  }

  isVisible(): boolean {
    return this.visible;
  }

  /**
   * Interroge `mai serve` sur loopback pour exposer les sessions SQLite locales
   * dans la sidebar unifiée mAI Desktop (badges `Local` vs `Cloud`, Q13).
   */
  async listLocalSessions(): Promise<LocalSessionSummary[]> {
    if (!this.serverOrigin || !this.authHeader) {
      return [];
    }
    try {
      const response = await fetch(`${this.serverOrigin}/session`, {
        headers: { Authorization: this.authHeader },
        signal: AbortSignal.timeout(3000),
      });
      if (!response.ok) {
        return [];
      }
      const raw = (await response.json()) as {
        data?: Array<{
          agent?: string;
          directory?: string;
          id?: string;
          time?: { updated?: number };
          title?: string;
        }>;
      };
      const items = Array.isArray(raw?.data) ? raw.data : [];
      return items
        .filter((item): item is Required<Pick<typeof item, "id">> & typeof item =>
          Boolean(item?.id)
        )
        .map((item) => ({
          agent: item.agent ?? "build",
          directory: item.directory ?? "",
          id: item.id,
          source: "local" as const,
          timeUpdated: item.time?.updated ?? Date.now(),
          title: item.title || "Session locale",
        }));
    } catch {
      return [];
    }
  }

  destroy(parentWindow?: BrowserWindow) {
    if (this.view && parentWindow && !parentWindow.isDestroyed()) {
      parentWindow.contentView.removeChildView(this.view);
    }
    this.view = null;
    this.visible = false;
  }
}
