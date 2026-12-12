"use client";
import { jsx } from "react/jsx-runtime";
import { forwardRef, useMemo } from "react";
import { cx } from "../internal/utils.js";
import { ThemeContext } from "../internal/theme.js";
const ThemeProvider = forwardRef(function ThemeProvider2({ theme = "system", variant = "liquid-glass", accent, radius, glass = true, className, style, ...props }, ref) {
  const variables = useMemo(
    () => Object.fromEntries(Object.entries(style ?? {}).filter(([key]) => key.startsWith("--"))),
    [style]
  );
  const value = useMemo(
    () => ({ theme, variant, accent, radius, glass, variables }),
    [theme, variant, accent, radius, glass, variables]
  );
  return /* @__PURE__ */ jsx(ThemeContext.Provider, { value, children: /* @__PURE__ */ jsx(
    "div",
    {
      ...props,
      ref,
      className: cx("md-root", className),
      "data-md-theme": theme,
      "data-md-glass": glass ? "on" : "off",
      "data-md-variant": variant,
      style: { ...style, ...accent ? { "--md-accent": accent } : {}, ...radius ? { "--md-radius": radius } : {} }
    }
  ) });
});
export {
  ThemeProvider
};
