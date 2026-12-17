"use client";

import { HelpCircleIcon as HelpCircle } from "@mdevs/icons";
import { Alert } from "@mdevs/ui/primitives/alert";
import { Select } from "@mdevs/ui/primitives/select";
import {
  CATEGORY_OPTIONS,
  PROJECT_OPTIONS,
} from "@/components/site/support/ticket-form/ticket-form-types";

export function TicketCategoryStep({
  project,
  category,
  onProjectChange,
  onCategoryChange,
}: {
  project: string;
  category: string;
  onProjectChange: (value: string) => void;
  onCategoryChange: (value: string) => void;
}) {
  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <label
            className="block text-xs font-bold uppercase tracking-wider text-slate-700"
            htmlFor="ticket-project"
          >
            Projet <span className="text-red-500">*</span>
          </label>
          <Select
            className="w-full cursor-pointer rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-900 outline-none focus:border-zinc-700 focus:bg-white focus:ring-4 focus:ring-zinc-700/10"
            id="ticket-project"
            name="project"
            onChange={(event) => onProjectChange(event.target.value)}
            options={PROJECT_OPTIONS.map((option) => ({
              label: option,
              value: option,
            }))}
            required
            value={project}
          />
          <p className="text-[11px] text-slate-400">
            Sélectionnez le produit concerné par la demande.
          </p>
        </div>
        <div className="space-y-2">
          <label
            className="block text-xs font-bold uppercase tracking-wider text-slate-700"
            htmlFor="ticket-category"
          >
            Section <span className="text-red-500">*</span>
          </label>
          <Select
            className="w-full cursor-pointer rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-900 outline-none focus:border-zinc-700 focus:bg-white focus:ring-4 focus:ring-zinc-700/10"
            id="ticket-category"
            name="category"
            onChange={(event) => onCategoryChange(event.target.value)}
            options={CATEGORY_OPTIONS.map((option) => ({
              label: option,
              value: option,
            }))}
            required
            value={category}
          />
          <p className="text-[11px] text-slate-400">
            La catégorie aide à orienter votre demande.
          </p>
        </div>
      </div>
      <Alert
        className="rounded-2xl border border-zinc-100 bg-zinc-50 p-4 text-xs leading-relaxed text-zinc-900"
        tone="info"
      >
        <div className="flex gap-3">
          <HelpCircle
            aria-hidden="true"
            className="mt-0.5 h-4 w-4 shrink-0 text-zinc-900"
          />
          <p>
            Une demande de bug commence par le contexte et le projet. Les étapes
            suivantes permettent de décrire la reproduction et son impact.
          </p>
        </div>
      </Alert>
    </div>
  );
}
