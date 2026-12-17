"use client";

import { ChevronDownIcon as ChevronDown } from "@mdevs/icons";
import { useEffect, useRef, useState } from "react";
import Link from "@/components/site/router";

export function FooterLegal() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [open]);

  const links = [
    { href: "/legal/privacy", label: "Politique de confidentialité" },
    { href: "/legal/terms", label: "Conditions d'utilisation" },
  ];

  return (
    <div
      className="relative text-xs md:text-sm text-slate-500 font-medium"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          setOpen(false);
        }
      }}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      ref={ref}
    >
      <button
        aria-expanded={open}
        className="hover:text-slate-900 transition-colors flex items-center gap-1 cursor-pointer"
        onClick={() => setOpen((v) => !v)}
        type="button"
      >
        <span>Légal</span>
        <ChevronDown
          className={`w-4 h-4 transition-transform duration-200 ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {/* Liste de liens s'ouvrant vers le haut (survol desktop + tap mobile) */}
      <div
        className={`absolute bottom-full left-1/2 -translate-x-1/2 pb-2 transition-all duration-200 z-50 ${
          open
            ? "opacity-100 translate-y-0 visible pointer-events-auto"
            : "opacity-0 translate-y-2 invisible pointer-events-none"
        }`}
      >
        <div className="bg-white/95 backdrop-blur-xl border border-black/10 shadow-xl rounded-2xl p-1.5 min-w-[220px] flex flex-col gap-0.5">
          {links.map((link) => (
            <Link
              className="px-3 py-2 rounded-xl text-xs font-medium transition-colors text-slate-600 hover:bg-black/5 hover:text-slate-900 text-center"
              href={link.href}
              key={link.href}
              onClick={() => setOpen(false)}
            >
              {link.label}
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
