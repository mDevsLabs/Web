"use client";

import {
  ChevronDownIcon as ChevronDown,
  DownloadIcon as Download,
  ExternalLinkIcon as ExternalLink,
  LaptopIcon as Laptop,
  MonitorIcon as Monitor,
  SmartphoneIcon as Smartphone,
} from "@mdevs/icons";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import {
  buildReleaseAssetUrl,
  type DesktopApp,
  type DesktopPlatform,
} from "@/lib/site/downloads-data";

const PLATFORM_ICONS: Record<DesktopPlatform["id"], typeof Monitor> = {
  android: Smartphone,
  ios: Smartphone,
  linux: Monitor,
  macos: Laptop,
  windows: Monitor,
};

export function DownloadsClient({
  app,
  platforms,
  version,
}: {
  app: DesktopApp;
  platforms: DesktopPlatform[];
  version: string;
}) {
  const [openId, setOpenId] = useState<DesktopPlatform["id"] | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!openId) return;

    const onPointerDown = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpenId(null);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpenId(null);
    };

    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [openId]);

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-10">
      <div className="space-y-4 text-center">
        <div className="relative mx-auto w-full max-w-3xl overflow-hidden rounded-3xl border border-white/60 bg-white/40 shadow-[0_8px_32px_0_rgba(31,38,135,0.07)] backdrop-blur-md">
          <Image
            alt={app.name}
            className="h-auto w-full object-cover"
            height={720}
            priority
            src={app.image}
            width={1280}
          />
        </div>

        <h1 className="text-4xl font-black uppercase italic leading-[0.9] tracking-tighter text-slate-900 sm:text-5xl md:text-7xl md:leading-[0.85]">
          Télécharger {app.name}
        </h1>

        <p className="mx-auto max-w-2xl text-base font-light text-slate-500 md:text-lg">
          {app.description}
        </p>

        <span className="inline-flex items-center gap-2 rounded-full border border-white/60 bg-white/40 px-4 py-1.5 text-xs font-bold uppercase tracking-wider text-slate-700 shadow-sm backdrop-blur-md">
          Version {version}
        </span>
      </div>

      <div
        className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5"
        ref={containerRef}
      >
        {platforms.map((platform) => {
          const Icon = PLATFORM_ICONS[platform.id];
          const open = openId === platform.id;
          const alignRight = platform.id === "ios" || platform.id === "android";

          return (
            <div className="relative" key={platform.id}>
              <button
                aria-controls={`download-menu-${platform.id}`}
                aria-expanded={open}
                className="flex w-full items-center justify-center gap-2 rounded-2xl border border-white/60 bg-white/60 px-4 py-3 text-sm font-bold text-slate-900 shadow-sm backdrop-blur-md transition-all hover:border-zinc-300 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-700"
                onClick={() => setOpenId(open ? null : platform.id)}
                type="button"
              >
                <Icon className="h-5 w-5 text-zinc-900" />
                <span>{platform.label}</span>
                <ChevronDown
                  className={`h-4 w-4 text-slate-400 transition-transform ${
                    open ? "rotate-180" : ""
                  }`}
                />
              </button>

              {open && (
                <div
                  className={`absolute left-0 right-0 z-30 mt-2 max-h-[70vh] overflow-y-auto rounded-2xl border border-white/70 bg-white/95 p-2 shadow-xl backdrop-blur-xl sm:w-72 ${
                    alignRight ? "sm:left-auto sm:right-0" : ""
                  }`}
                  id={`download-menu-${platform.id}`}
                  role="menu"
                >
                  {platform.assets.map((asset) => (
                    <a
                      className="flex items-start gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-slate-100"
                      href={buildReleaseAssetUrl(version, asset.fileName)}
                      key={asset.fileName}
                      rel="noreferrer"
                      role="menuitem"
                      target="_blank"
                    >
                      <Download className="mt-0.5 h-4 w-4 shrink-0 text-zinc-900" />
                      <span className="flex min-w-0 flex-col">
                        <span className="text-sm font-semibold text-slate-900">
                          {asset.label}
                        </span>
                        <span className="text-xs text-slate-500">
                          {asset.note}
                        </span>
                      </span>
                      <ExternalLink className="ml-auto mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                    </a>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <p className="text-center text-sm text-slate-500">
        Les fichiers sont publiés sur{" "}
        <a
          className="font-medium text-zinc-900 underline decoration-zinc-300 underline-offset-2 hover:text-zinc-900"
          href="https://github.com/mDevsLabs/Web/releases"
          rel="noreferrer"
          target="_blank"
        >
          GitHub Releases
        </a>
        .
      </p>
    </div>
  );
}
