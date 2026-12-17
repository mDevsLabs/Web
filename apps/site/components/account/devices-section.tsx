"use client";

import { MonitorIcon as Monitor, ShieldCheckIcon as ShieldCheck } from "@mdevs/icons";

import { DevicesList } from "./devices-list";

export function DevicesSection() {
  return (
    <section
      id="appareils"
      className="scroll-mt-28 bg-white/60 backdrop-blur-md border border-slate-200/80 rounded-3xl p-6 md:p-8 shadow-[0_8px_32px_0_rgba(31,38,135,0.06)] space-y-5"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200/70 pb-4">
        <div className="space-y-1">
          <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
            <Monitor className="w-5 h-5 text-zinc-900" />
            Appareils Connectés
          </h2>
          <p className="text-sm text-slate-600">
            Consultez vos sessions actives, renommez vos terminaux ou révoquez un accès à distance.
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-zinc-50 text-zinc-800 border border-zinc-200/80 text-xs font-bold w-fit shrink-0">
          <ShieldCheck className="w-3.5 h-3.5" />
          Sécurité du compte
        </span>
      </div>
      <DevicesList />
    </section>
  );
}
