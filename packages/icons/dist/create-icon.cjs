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
var create_icon_exports = {};
__export(create_icon_exports, {
  createIcon: () => createIcon
});
module.exports = __toCommonJS(create_icon_exports);
var import_react = require("react");
function createIcon(displayName, nodes) {
  const Icon = (0, import_react.forwardRef)(function Icon2({ size = 24, title, absoluteStrokeWidth = false, children, strokeWidth = 1.5, color, style, ...props }, ref) {
    const generated = (0, import_react.useId)();
    const titleId = `${generated}-title`;
    const cleanTitle = typeof title === "string" ? title.trim() : void 0;
    const {
      role: explicitRole,
      "aria-hidden": explicitAriaHidden,
      "aria-label": rawAriaLabel,
      "aria-labelledby": rawAriaLabelledBy,
      ...restProps
    } = props;
    const cleanAriaLabel = typeof rawAriaLabel === "string" ? rawAriaLabel.trim() || void 0 : rawAriaLabel;
    const cleanAriaLabelledBy = typeof rawAriaLabelledBy === "string" ? rawAriaLabelledBy.trim() || void 0 : rawAriaLabelledBy;
    const resolvedAriaLabelledBy = cleanAriaLabelledBy ?? (cleanTitle ? titleId : void 0);
    const labelled = Boolean(cleanTitle || cleanAriaLabel || cleanAriaLabelledBy);
    const resolvedRole = explicitRole ?? (labelled ? "img" : void 0);
    const resolvedAriaHidden = explicitAriaHidden !== void 0 ? explicitAriaHidden : labelled ? void 0 : true;
    return (0, import_react.createElement)("svg", {
      xmlns: "http://www.w3.org/2000/svg",
      width: size,
      height: size,
      viewBox: "0 0 24 24",
      fill: "none",
      color,
      style,
      stroke: "currentColor",
      strokeWidth,
      strokeLinecap: "round",
      strokeLinejoin: "round",
      focusable: "false",
      ...restProps,
      ...cleanAriaLabel ? { "aria-label": cleanAriaLabel } : {},
      ...resolvedAriaLabelledBy ? { "aria-labelledby": resolvedAriaLabelledBy } : {},
      ...resolvedRole ? { role: resolvedRole } : {},
      ...resolvedAriaHidden !== void 0 ? { "aria-hidden": resolvedAriaHidden } : {},
      ref
    }, cleanTitle ? (0, import_react.createElement)("title", { id: titleId }, cleanTitle) : null, nodes.map(([tag, attrs], index) => (0, import_react.createElement)(tag, { ...attrs, ...absoluteStrokeWidth ? { vectorEffect: "non-scaling-stroke" } : {}, key: index })), children);
  });
  Icon.displayName = displayName;
  return Icon;
}
