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
var number_input_exports = {};
__export(number_input_exports, {
  NumberInput: () => NumberInput
});
module.exports = __toCommonJS(number_input_exports);
var import_jsx_runtime = require("react/jsx-runtime");
var import_react = require("react");
var import_utils = require("../internal/utils.cjs");
const NumberInput = (0, import_react.forwardRef)(function NumberInput2({ onValueChange, onBlur, min, max, className, ...props }, ref) {
  const toNumericBound = (v) => {
    if (v === void 0 || v === "") return void 0;
    const n = Number(v);
    return Number.isFinite(n) ? n : void 0;
  };
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
    "input",
    {
      ...props,
      ref,
      type: "number",
      min,
      max,
      className: (0, import_utils.cx)("md-input", className),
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
