"use client";

import { ExternalLinkIcon as ExternalLink, MonitorIcon as Monitor, UserIcon as User } from "@mdevs/icons";

export const ACCOUNT_SECTION_IDS = ["profil", "appareils"] as const;

export type AccountSectionId = (typeof ACCOUNT_SECTION_IDS)[number];

const ITEMS: Array<{ id: AccountSectionId; label: string; icon: React.ComponentType<any> }> = [
  { id: "profil", label: "Profil & Paramètres", icon: User },
  { id: "appareils", label: "Appareils Connectés", icon: Monitor },
];

export function AccountNavigation({
  activeSection,
  onNavigate,
}: {
  activeSection: string;
  onNavigate: (id: AccountSectionId) => void;
}) {
  return (
    <aside className="w-full md:w-64 shrink-0">
      <nav className="sticky top-24 flex md:flex-col gap-2 overflow-x-auto md:overflow-visible pb-2 md:pb-0">
        {ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              className={`flex items-center gap-3 px-4 py-3 rounded-2xl text-sm font-bold transition-all whitespace-nowrap cursor-pointer ${
                active
                  ? "bg-zinc-900 text-white shadow-md"
                  : "bg-white/60 text-slate-700 hover:bg-white border border-slate-200/70"
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              {item.label}
            </button>
          );
        })}

        <a
          href="https://mai-officiel.vercel.app/settings?tab=usage"
          target="_blank"
          rel="noreferrer"
          className="flex items-center justify-between gap-2 px-4 py-3 rounded-2xl text-xs font-bold text-slate-600 hover:text-zinc-800 bg-white/40 hover:bg-white border border-slate-200/60 transition-all whitespace-nowrap md:mt-2"
        >
          <span>Quotas dans mAI</span>
          <ExternalLink className="w-3.5 h-3.5 shrink-0" />
        </a>
      </nav>
    </aside>
  );
}
