// Registre léger de démontage synchrone pour le téléphone et les overlays BlackWorld.
// Évite tout import statique de React ou des chunks paresseux dans `interface` (`src/ui.ts`).

type Disposer = () => void;

let activePhoneDisposer: Disposer | null = null;
let activeOverlayDisposer: Disposer | null = null;

export function registerPhoneDisposer(disposer: Disposer | null): void {
  activePhoneDisposer = disposer;
}

export function disposeActivePhone(): void {
  const fn = activePhoneDisposer;
  activePhoneDisposer = null;
  if (!fn) return;
  try {
    fn();
  } catch {
    // Le démontage ne doit pas être interrompu par une erreur d'UI.
  }
}

export function registerOverlayDisposer(disposer: Disposer | null): void {
  activeOverlayDisposer = disposer;
}

export function disposeActiveOverlay(): void {
  const fn = activeOverlayDisposer;
  activeOverlayDisposer = null;
  if (!fn) return;
  try {
    fn();
  } catch {
    // Le démontage ne doit pas être interrompu par une erreur d'overlay.
  }
}
