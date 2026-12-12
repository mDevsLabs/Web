"use client";
import { jsx, jsxs } from "react/jsx-runtime";
import { createContext, useContext } from "react";
import { Tooltip as RTooltip } from "radix-ui";
import { PortalScope } from "../internal/theme.js";
const TooltipGroupContext = createContext(false);
function TooltipProvider({ children, delayDuration = 350, skipDelayDuration = 250 }) {
  return /* @__PURE__ */ jsx(TooltipGroupContext.Provider, { value: true, children: /* @__PURE__ */ jsx(RTooltip.Provider, { delayDuration, skipDelayDuration, children }) });
}
function Tooltip({ content, children, delayDuration = 350, side = "top", container }) {
  const inGroup = useContext(TooltipGroupContext);
  const root = /* @__PURE__ */ jsxs(RTooltip.Root, { delayDuration, children: [
    /* @__PURE__ */ jsx(RTooltip.Trigger, { asChild: true, children }),
    /* @__PURE__ */ jsx(RTooltip.Portal, { container, children: /* @__PURE__ */ jsx(PortalScope, { children: /* @__PURE__ */ jsxs(RTooltip.Content, { className: "md-tooltip", side, sideOffset: 8, children: [
      content,
      /* @__PURE__ */ jsx(RTooltip.Arrow, { className: "md-tooltip-arrow" })
    ] }) }) })
  ] });
  return inGroup ? root : /* @__PURE__ */ jsx(RTooltip.Provider, { delayDuration, children: root });
}
export {
  Tooltip,
  TooltipProvider
};
