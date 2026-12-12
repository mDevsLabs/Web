"use client";
import { createElement, forwardRef, useId } from "react";
function createIcon(displayName, nodes) {
  const Icon = forwardRef(function Icon2({ size = 24, title, absoluteStrokeWidth = false, children, strokeWidth = 1.5, color, style, ...props }, ref) {
    const generated = useId();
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
    return createElement("svg", {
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
    }, cleanTitle ? createElement("title", { id: titleId }, cleanTitle) : null, nodes.map(([tag, attrs], index) => createElement(tag, { ...attrs, ...absoluteStrokeWidth ? { vectorEffect: "non-scaling-stroke" } : {}, key: index })), children);
  });
  Icon.displayName = displayName;
  return Icon;
}
export {
  createIcon
};
