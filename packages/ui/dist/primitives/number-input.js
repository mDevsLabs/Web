"use client";
import { jsx } from "react/jsx-runtime";
import { forwardRef } from "react";
import { cx } from "../internal/utils.js";
const NumberInput = forwardRef(function NumberInput2({ onValueChange, onBlur, min, max, className, ...props }, ref) {
  const toNumericBound = (v) => {
    if (v === void 0 || v === "") return void 0;
    const n = Number(v);
    return Number.isFinite(n) ? n : void 0;
  };
  return /* @__PURE__ */ jsx(
    "input",
    {
      ...props,
      ref,
      type: "number",
      min,
      max,
      className: cx("md-input", className),
      onChange: (e) => {
        if (e.target.value === "") {
          onValueChange?.(void 0);
          return;
        }
        const parsed = e.target.valueAsNumber;
        if (Number.isFinite(parsed)) {
          onValueChange?.(parsed);
        }
      },
      onBlur: (e) => {
        onBlur?.(e);
        if (e.target.value === "") return;
        const parsed = e.target.valueAsNumber;
        if (!Number.isFinite(parsed)) return;
        const minNum = toNumericBound(min);
        const maxNum = toNumericBound(max);
        let clamped = parsed;
        if (minNum !== void 0 && clamped < minNum) clamped = minNum;
        if (maxNum !== void 0 && clamped > maxNum) clamped = maxNum;
        if (clamped !== parsed) {
          onValueChange?.(clamped);
        }
      }
    }
  );
});
export {
  NumberInput
};
