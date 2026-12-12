import { nativeImage, Notification } from "electron";

/**
 * Notification native, affichée seulement si le système la supporte.
 *
 * Le clic est un simple rappel vers une fenêtre existante : aucun secret ni
 * contenu de page ne transite par la notification.
 */
export function notifierBureau(params: {
  body: string;
  iconPath?: string;
  onClick?: () => void;
  title: string;
}): void {
  if (!Notification.isSupported()) {
    return;
  }
  try {
    const icon =
      params.iconPath && nativeImage.createFromPath(params.iconPath);
    const notification = new Notification({
      body: params.body,
      icon: icon && !icon.isEmpty() ? icon : undefined,
      title: params.title,
    });
    if (params.onClick) {
      notification.on("click", params.onClick);
    }
    notification.show();
  } catch (error) {
    console.error("[mAI] notification impossible :", error);
  }
}
