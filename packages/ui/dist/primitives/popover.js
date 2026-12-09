"use client";
import { jsx, jsxs } from "react/jsx-runtime";
import { Popover as RPopover } from "radix-ui";
import { cx } from "../internal/utils.js";
import { PortalScope } from "../internal/theme.js";
function Popover({ trigger, children, label, side = "bottom", container, className, ...props }) {
  return /* @__PURE__ */ jsxs(RPopover.Root, { ...props, children: [
    /* @__PURE__ */ jsx(RPopover.Trigger, { asChild: true, children: trigger }),
    /* @__PURE__ */ jsx(RPopover.Portal, { container, children: /* @__PURE__ */ jsx(PortalScope, { children: /* @__PURE__ */ jsxs(RPopover.Content, { side, sideOffset: 8, className: cx("md-glass md-popover", className), "aria-label": label, children: [
      children,
      /* @__PURE__ */ jsx(RPopover.Arrow, { className: "md-popover-arrow" })
    ] }) }) })
  ] });
}
export {
  Popover
};
