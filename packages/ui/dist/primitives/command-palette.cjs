"use client";
"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var command_palette_exports = {};
__export(command_palette_exports, {
  CommandPalette: () => CommandPalette
});
module.exports = __toCommonJS(command_palette_exports);
var import_jsx_runtime = require("react/jsx-runtime");
var import_react = require("react");
var import_radix_ui = require("radix-ui");
var import_utils = require("../internal/utils.cjs");
var import_theme = require("../internal/theme.cjs");
function CommandPalette({ items, open, defaultOpen, onOpenChange, trigger, title = "Rechercher une action", placeholder = "Rechercher une action\u2026", emptyMessage = "Aucun r\xE9sultat.", container, className }) {
  const [query, setQuery] = (0, import_react.useState)("");
  const [active, setActive] = (0, import_react.useState)(0);
  const inputId = (0, import_react.useId)();
  const filtered = (0, import_react.useMemo)(
    () => items.filter((item) => `${item.label} ${item.keywords ?? ""}`.toLocaleLowerCase().includes(query.toLocaleLowerCase())),
    [items, query]
  );
  const safeActive = filtered.length ? Math.min(Math.max(active, 0), filtered.length - 1) : -1;
  (0, import_react.useEffect)(() => {
    if (safeActive >= 0 && typeof document !== "undefined") {
      document.getElementById(`${inputId}-item-${safeActive}`)?.scrollIntoView({ block: "nearest" });
    }
  }, [safeActive, inputId]);
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
    import_radix_ui.Dialog.Root,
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
        trigger && /* @__PURE__ */ (0, import_jsx_runtime.jsx)(import_radix_ui.Dialog.Trigger, { asChild: true, children: trigger }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)(import_radix_ui.Dialog.Portal, { container, children: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_theme.PortalScope, { children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)(import_radix_ui.Dialog.Overlay, { className: "md-overlay" }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_radix_ui.Dialog.Content, { className: (0, import_utils.cx)("md-glass md-dialog", className), "aria-describedby": void 0, children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)(import_radix_ui.Dialog.Title, { children: title }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("label", { htmlFor: inputId, className: "md-sr-only", children: title }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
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
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("ul", { className: "md-command-list", role: "listbox", "aria-label": title, children: filtered.map((item, index) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)("li", { id: `${inputId}-item-${index}`, role: "option", "aria-selected": index === safeActive, "data-active": index === safeActive || void 0, children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(import_radix_ui.Dialog.Close, { asChild: true, children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", className: "md-list-action", "data-active": index === safeActive || void 0, onClick: item.onSelect, children: item.label }) }) }, item.id)) }),
            filtered.length === 0 && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { role: "status", children: emptyMessage }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)(import_radix_ui.Dialog.Close, { type: "button", className: "md-close", "aria-label": "Fermer", children: "\xD7" })
          ] })
        ] }) })
      ]
    }
  );
}
