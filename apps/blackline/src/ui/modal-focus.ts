// BL-86 : helper modal léger partagé (piège Tab/Shift+Tab, focus initial et restauration).

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export interface ModalFocusHandle {
  dispose: () => void;
}

export function installModalFocusTrap(modal: HTMLElement): ModalFocusHandle {
  const prevFocused =
    typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;

  const getFocusable = (): HTMLElement[] =>
    Array.from(modal.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
      (el) => el.offsetParent !== null || el === document.activeElement
    );

  const focusInitial = () => {
    const first = getFocusable()[0] ?? modal;
    if (typeof first.focus === 'function') first.focus({ preventScroll: true });
  };
  focusInitial();

  const onKeyDown = (ev: KeyboardEvent) => {
    if (ev.key !== 'Tab' || !modal.isConnected) return;
    const items = getFocusable();
    if (items.length === 0) {
      ev.preventDefault();
      modal.focus({ preventScroll: true });
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement as HTMLElement | null;
    if (ev.shiftKey) {
      if (active === first || !modal.contains(active)) {
        ev.preventDefault();
        last.focus({ preventScroll: true });
      }
    } else if (active === last || !modal.contains(active)) {
      ev.preventDefault();
      first.focus({ preventScroll: true });
    }
  };

  modal.addEventListener('keydown', onKeyDown);

  return {
    dispose: () => {
      modal.removeEventListener('keydown', onKeyDown);
      if (prevFocused && prevFocused.isConnected && typeof prevFocused.focus === 'function') {
        try {
          prevFocused.focus({ preventScroll: true });
        } catch {
          // Restaure le focus en best-effort.
        }
      }
    },
  };
}
