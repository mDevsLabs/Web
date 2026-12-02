import {
  KeyboardIcon,
  MonitorIcon,
  MoreVerticalIcon,
  PlayIcon,
  SearchIcon,
  SquareTerminalIcon,
  SunIcon,
  TerminalIcon,
} from "@mdevs/icons";

export function IconAppearanceNav() {
  return <SunIcon aria-hidden size={16} />;
}

export function IconTerminalNav() {
  return <TerminalIcon aria-hidden size={16} />;
}

export function IconHotkeysNav() {
  return <KeyboardIcon aria-hidden size={16} />;
}

export function IconSearchSmall() {
  return <SearchIcon aria-hidden size={14} />;
}

export function IconProfileTerminal() {
  return <SquareTerminalIcon aria-hidden size={18} />;
}

export function IconProfileMonitor() {
  return <MonitorIcon aria-hidden size={18} />;
}

export function IconProfileWindows() {
  return (
    <svg
      aria-hidden
      fill="currentColor"
      height="18"
      viewBox="0 0 24 24"
      width="18"
    >
      <path d="M4 5.3l7.4-1v7H4zm8.6-1.15L20 3v8.3h-7.4zM4 13h7.4v6.9L4 18.9zm8.6 0H20V21l-7.4-1.05z" />
    </svg>
  );
}

export function IconProfilePowerShell() {
  return (
    <svg
      aria-hidden
      fill="none"
      height="18"
      stroke="currentColor"
      strokeWidth="1.8"
      viewBox="0 0 24 24"
      width="18"
    >
      <path d="M5 18l5.5-12h8.5L13.5 18H5z" strokeLinejoin="round" />
      <path d="M8 11.2l3.3 1.5M9.2 15.1h5.2" strokeLinecap="round" />
    </svg>
  );
}

export function IconProfileBash() {
  return (
    <svg
      aria-hidden
      fill="none"
      height="18"
      stroke="currentColor"
      strokeWidth="1.8"
      viewBox="0 0 24 24"
      width="18"
    >
      <path d="M12 3l3.2 3.2L12 9.4 8.8 6.2zM6.2 8.8L9.4 12l-3.2 3.2L3 12zm11.6 0L21 12l-3.2 3.2-3.2-3.2zm-5.8 5.8l3.2 3.2-3.2 3.2-3.2-3.2z" />
    </svg>
  );
}

export function IconPlaySmall() {
  return <PlayIcon aria-hidden size={16} />;
}

export function IconMoreVerticalSmall() {
  return <MoreVerticalIcon aria-hidden size={16} />;
}
