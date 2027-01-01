import { Menu, app, shell } from "electron";

// Construction du menu natif de l'application de bureau mAI.
export function createDesktopMenu({
  appTitle,
  appUrl,
  onOpenAbout,
  onOpenCli,
}: {
  appTitle: string;
  appUrl: string;
  onOpenAbout: () => void;
  onOpenCli: () => void;
}): void {
  const isMac = process.platform === "darwin";
  const template: Electron.MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: appTitle,
            submenu: [
              {
                label: "À propos de mAI",
                click: () => {
                  onOpenAbout();
                },
              },
              { type: "separator" as const },
              { role: "services" as const },
              { type: "separator" as const },
              { role: "hide" as const },
              { role: "hideOthers" as const },
              { role: "unhide" as const },
              { type: "separator" as const },
              { role: "quit" as const },
            ],
          },
        ]
      : []),
    {
      label: "Fichier",
      submenu: [isMac ? { role: "close" as const } : { role: "quit" as const }],
    },
    {
      label: "Édition",
      submenu: [
        { role: "undo" as const },
        { role: "redo" as const },
        { type: "separator" as const },
        { role: "cut" as const },
        { role: "copy" as const },
        { role: "paste" as const },
        { role: "selectAll" as const },
      ],
    },
    {
      label: "Affichage",
      submenu: [
        { role: "reload" as const },
        { role: "forceReload" as const },
        // SEC-23 : DevTools désactivés dans les builds packagés de production.
        ...(app.isPackaged ? [] : [{ role: "toggleDevTools" as const }]),
        { type: "separator" as const },
        { role: "resetZoom" as const },
        { role: "zoomIn" as const },
        { role: "zoomOut" as const },
        { type: "separator" as const },
        { role: "togglefullscreen" as const },
      ],
    },
    {
      label: "Applications",
      submenu: [
        {
          label: "Ouvrir mAI CLI (Terminal)",
          click: () => {
            onOpenCli();
          },
        },
      ],
    },
    {
      label: "Fenêtre",
      submenu: [
        { role: "minimize" as const },
        { role: "zoom" as const },
        ...(isMac
          ? [
              { type: "separator" as const },
              { role: "front" as const },
              { type: "separator" as const },
              { role: "window" as const },
            ]
          : [{ role: "close" as const }]),
      ],
    },
    {
      role: "help",
      submenu: [
        {
          label: `Ouvrir ${appUrl}`,
          click: async () => {
            await shell.openExternal(appUrl);
          },
        },
        {
          label: "À propos de mAI",
          click: () => {
            onOpenAbout();
          },
        },
      ],
    },
  ];

  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
}
