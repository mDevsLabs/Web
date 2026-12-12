"use client";
import { jsx, jsxs } from "react/jsx-runtime";
import { useEffect, useId, useMemo, useState } from "react";
import { Dialog as RDialog } from "radix-ui";
import { cx } from "../internal/utils.js";
import { PortalScope } from "../internal/theme.js";
function CommandPalette({ items, open, defaultOpen, onOpenChange, trigger, title = "Rechercher une action", placeholder = "Rechercher une action\u2026", emptyMessage = "Aucun r\xE9sultat.", container, className }) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const inputId = useId();
  const filtered = useMemo(
    () => items.filter((item) => `${item.label} ${item.keywords ?? ""}`.toLocaleLowerCase().includes(query.toLocaleLowerCase())),
    [items, query]
  );
  const safeActive = filtered.length ? Math.min(Math.max(active, 0), filtered.length - 1) : -1;
  useEffect(() => {
    if (safeActive >= 0 && typeof document !== "undefined") {
      document.getElementById(`${inputId}-item-${safeActive}`)?.scrollIntoView({ block: "nearest" });
    }
  }, [safeActive, inputId]);
  return /* @__PURE__ */ jsxs(
    RDialog.Root,
    {
      open,
      defaultOpen,
      onOpenChange: (value) => {
        if (!value) {
          setQuery("");
          setActive(0);
        }
        onOpenChange?.(value);
      },
      children: [
        trigger && /* @__PURE__ */ jsx(RDialog.Trigger, { asChild: true, children: trigger }),
        /* @__PURE__ */ jsx(RDialog.Portal, { container, children: /* @__PURE__ */ jsxs(PortalScope, { children: [
          /* @__PURE__ */ jsx(RDialog.Overlay, { className: "md-overlay" }),
          /* @__PURE__ */ jsxs(RDialog.Content, { className: cx("md-glass md-dialog", className), "aria-describedby": void 0, children: [
            /* @__PURE__ */ jsx(RDialog.Title, { children: title }),
            /* @__PURE__ */ jsx("label", { htmlFor: inputId, className: "md-sr-only", children: title }),
            /* @__PURE__ */ jsx(
              "input",
              {
                id: inputId,
                autoFocus: true,
                className: "md-input",
                type: "search",
                placeholder,
                "aria-activedescendant": safeActive >= 0 ? `${inputId}-item-${safeActive}` : void 0,
                value: query,
                onChange: (e) => {
                  setQuery(e.target.value);
                  setActive(0);
                },
                onKeyDown: (e) => {
                  if (!filtered.length) return;
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setActive((prev) => (prev + 1) % filtered.length);
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setActive((prev) => (prev - 1 + filtered.length) % filtered.length);
                  } else if (e.key === "Enter" && safeActive >= 0) {
                    e.preventDefault();
                    filtered[safeActive].onSelect();
                    onOpenChange?.(false);
                  }
                }
              }
            ),
            /* @__PURE__ */ jsx("ul", { className: "md-command-list", role: "listbox", "aria-label": title, children: filtered.map((item, index) => /* @__PURE__ */ jsx("li", { id: `${inputId}-item-${index}`, role: "option", "aria-selected": index === safeActive, "data-active": index === safeActive || void 0, children: /* @__PURE__ */ jsx(RDialog.Close, { asChild: true, children: /* @__PURE__ */ jsx("button", { type: "button", className: "md-list-action", "data-active": index === safeActive || void 0, onClick: item.onSelect, children: item.label }) }) }, item.id)) }),
            filtered.length === 0 && /* @__PURE__ */ jsx("p", { role: "status", children: emptyMessage }),
            /* @__PURE__ */ jsx(RDialog.Close, { type: "button", className: "md-close", "aria-label": "Fermer", children: "\xD7" })
          ] })
        ] }) })
      ]
    }
  );
}
export {
  CommandPalette
};
