"use client";
import { jsx, jsxs } from "react/jsx-runtime";
import { cloneElement, isValidElement } from "react";
import { cx } from "../internal/utils.js";
function Field({ label, htmlFor, hint, error, className, children, ...props }) {
  const childProps = isValidElement(children) ? children.props : void 0;
  const resolvedId = typeof childProps?.id === "string" && childProps.id ? childProps.id : htmlFor;
  const ownDescribedBy = [
    hint ? `${resolvedId}-hint` : null,
    error ? `${resolvedId}-error` : null
  ].filter(Boolean);
  const existingDescribedBy = typeof childProps?.["aria-describedby"] === "string" ? childProps["aria-describedby"] : void 0;
  const mergedDescribedBy = [existingDescribedBy, ...ownDescribedBy].filter(Boolean).join(" ") || void 0;
  const content = isValidElement(children) ? cloneElement(children, {
    id: resolvedId,
    "aria-describedby": mergedDescribedBy,
    "aria-invalid": childProps?.["aria-invalid"] ?? (error ? true : void 0)
  }) : children;
  return /* @__PURE__ */ jsxs("div", { ...props, className: cx("md-field", className), children: [
    /* @__PURE__ */ jsx("label", { htmlFor: resolvedId, children: label }),
    content,
    hint && /* @__PURE__ */ jsx("p", { id: `${resolvedId}-hint`, className: "md-muted", children: hint }),
    error && /* @__PURE__ */ jsx("p", { id: `${resolvedId}-error`, className: "md-error", role: "alert", children: error })
  ] });
}
export {
  Field
};
