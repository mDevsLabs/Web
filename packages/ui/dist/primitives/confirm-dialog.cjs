"use strict";
"use client";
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
var confirm_dialog_exports = {};
__export(confirm_dialog_exports, {
  ConfirmDialog: () => ConfirmDialog
});
module.exports = __toCommonJS(confirm_dialog_exports);
var import_jsx_runtime = require("react/jsx-runtime");
var import_react = require("react");
var import_radix_ui = require("radix-ui");
var import_utils = require("../internal/utils.cjs");
var import_theme = require("../internal/theme.cjs");
function ConfirmDialog({ title, description, trigger, onConfirm, confirmLabel = "Confirmer", cancelLabel = "Annuler", tone = "default", loading = false, container, className, ...props }) {
  const descriptionId = (0, import_react.useId)();
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_radix_ui.Dialog.Root, { ...props, children: [
    trigger && /* @__PURE__ */ (0, import_jsx_runtime.jsx)(import_radix_ui.Dialog.Trigger, { asChild: true, children: trigger }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)(import_radix_ui.Dialog.Portal, { container, children: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_theme.PortalScope, { children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)(import_radix_ui.Dialog.Overlay, { className: "md-overlay" }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_radix_ui.Dialog.Content, { className: (0, import_utils.cx)("md-glass md-dialog", className), "aria-describedby": descriptionId, children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)(import_radix_ui.Dialog.Title, { children: title }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)(import_radix_ui.Dialog.Description, { id: descriptionId, className: "md-muted", children: description }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "md-cluster", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)(import_radix_ui.Dialog.Close, { type: "button", className: "md-button md-button-outline", disabled: loading, children: cancelLabel }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
            import_radix_ui.Dialog.Close,
            {
              type: "button",
              disabled: loading,
              "aria-busy": loading || void 0,
              className: (0, import_utils.cx)("md-button", tone === "destructive" && "md-button-danger"),
              onClick: () => {
                void onConfirm();
              },
              children: [
                loading && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "md-spinner", "aria-hidden": "true" }),
                confirmLabel
              ]
            }
          )
        ] })
      ] })
    ] }) })
  ] });
}
