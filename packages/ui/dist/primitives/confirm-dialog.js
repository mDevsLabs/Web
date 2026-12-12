"use client";
import { jsx, jsxs } from "react/jsx-runtime";
import { useId } from "react";
import { Dialog as RDialog } from "radix-ui";
import { cx } from "../internal/utils.js";
import { PortalScope } from "../internal/theme.js";
function ConfirmDialog({ title, description, trigger, onConfirm, confirmLabel = "Confirmer", cancelLabel = "Annuler", tone = "default", loading = false, container, className, ...props }) {
  const descriptionId = useId();
  return /* @__PURE__ */ jsxs(RDialog.Root, { ...props, children: [
    trigger && /* @__PURE__ */ jsx(RDialog.Trigger, { asChild: true, children: trigger }),
    /* @__PURE__ */ jsx(RDialog.Portal, { container, children: /* @__PURE__ */ jsxs(PortalScope, { children: [
      /* @__PURE__ */ jsx(RDialog.Overlay, { className: "md-overlay" }),
      /* @__PURE__ */ jsxs(RDialog.Content, { className: cx("md-glass md-dialog", className), "aria-describedby": descriptionId, children: [
        /* @__PURE__ */ jsx(RDialog.Title, { children: title }),
        /* @__PURE__ */ jsx(RDialog.Description, { id: descriptionId, className: "md-muted", children: description }),
        /* @__PURE__ */ jsxs("div", { className: "md-cluster", children: [
          /* @__PURE__ */ jsx(RDialog.Close, { type: "button", className: "md-button md-button-outline", disabled: loading, children: cancelLabel }),
          /* @__PURE__ */ jsxs(
            RDialog.Close,
            {
              type: "button",
              disabled: loading,
              "aria-busy": loading || void 0,
              className: cx("md-button", tone === "destructive" && "md-button-danger"),
              onClick: () => {
                void onConfirm();
              },
              children: [
                loading && /* @__PURE__ */ jsx("span", { className: "md-spinner", "aria-hidden": "true" }),
                confirmLabel
              ]
            }
          )
        ] })
      ] })
    ] }) })
  ] });
}
export {
  ConfirmDialog
};
