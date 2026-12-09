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
var tabs_exports = {};
__export(tabs_exports, {
  Tabs: () => Tabs
});
module.exports = __toCommonJS(tabs_exports);
var import_jsx_runtime = require("react/jsx-runtime");
var import_radix_ui = require("radix-ui");
var import_utils = require("../internal/utils.cjs");
function Tabs({ items, label, defaultValue, className, ...props }) {
  const resolvedDefault = props.value === void 0 ? defaultValue ?? items[0]?.id : void 0;
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_radix_ui.Tabs.Root, { defaultValue: resolvedDefault, ...props, className: (0, import_utils.cx)("md-tabs", className), children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)(import_radix_ui.Tabs.List, { "aria-label": label, className: "md-tab-list", children: items.map((item) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)(import_radix_ui.Tabs.Trigger, { value: item.id, disabled: item.disabled, className: "md-tab", children: item.label }, item.id)) }),
    items.map((item) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)(import_radix_ui.Tabs.Content, { value: item.id, className: "md-tab-panel", children: item.content }, item.id))
  ] });
}
