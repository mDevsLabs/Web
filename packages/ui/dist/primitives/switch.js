"use client";
import { jsx, jsxs } from "react/jsx-runtime";
import { forwardRef, useId } from "react";
import { Switch as RSwitch } from "radix-ui";
import { cx } from "../internal/utils.js";
const Switch = forwardRef(function Switch2({ label, id, className, ...props }, ref) {
  const generated = useId();
  const inputId = id ?? generated;
  return /* @__PURE__ */ jsxs("div", { className: "md-check-row", children: [
    /* @__PURE__ */ jsx(RSwitch.Root, { ...props, ref, id: inputId, className: cx("md-switch", className), children: /* @__PURE__ */ jsx(RSwitch.Thumb, { className: "md-switch-thumb" }) }),
    /* @__PURE__ */ jsx("label", { htmlFor: inputId, children: label })
  ] });
});
export {
  Switch
};
