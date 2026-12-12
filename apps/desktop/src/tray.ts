import { Menu, nativeImage, Tray } from "electron";

// Le tray garde l'application joignable quand la fenêtre est fermée ou
// masquée. Il ne crée aucun état métier : les actions sont fournies par le
// Main, qui reste seul propriétaire de la fenêtre et des mises à jour.
let tray: Tray | null = null;

export function createTray(options: {
  iconPath?: string;
  onCheckUpdates: () => void;
  onLaunchMaiCode?: () => void;
  onOpenCli?: () => void;
  onQuit: () => void;
  onShow: () => void;
}): Tray | null {
  if (tray) {
    return tray;
  }
  try {
    const image = options.iconPath
      ? nativeImage.createFromPath(options.iconPath)
      : nativeImage.createEmpty();
    tray = new Tray(
      image.isEmpty() ? image : image.resize({ height: 18, width: 18 })
    );
    tray.setToolTip("mAI");
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { click: options.onShow, label: "Ouvrir mAI" },
        ...(options.onLaunchMaiCode
          ? [{ click: options.onLaunchMaiCode, label: "Ouvrir mAI Code" }]
          : []),
        ...(options.onOpenCli
          ? [{ click: options.onOpenCli, label: "Ouvrir mAI CLI" }]
          : []),
        { type: "separator" },
        { click: options.onCheckUpdates, label: "Vérifier les mises à jour" },
        { type: "separator" },
        { click: options.onQuit, label: "Quitter mAI" },
      ])
    );
    tray.on("click", options.onShow);
    return tray;
  } catch (error) {
    console.error("[mAI] tray indisponible :", error);
    tray = null;
    return null;
  }
}

export function destroyTray(): void {
  tray?.destroy();
  tray = null;
}
