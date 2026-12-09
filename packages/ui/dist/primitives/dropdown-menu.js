"use client";
import { jsx, jsxs } from "react/jsx-runtime";
import { Fragment as ReactFragment } from "react";
import { DropdownMenu as RDropdown } from "radix-ui";
import { PortalScope } from "../internal/theme.js";
function DropdownMenu({ trigger, items, label, open, defaultOpen, onOpenChange, side = "bottom", align = "center", sideOffset = 8, container }) {
  const rootProps = { open, defaultOpen, onOpenChange };
  return /* @__PURE__ */ jsxs(RDropdown.Root, { ...rootProps, children: [
    /* @__PURE__ */ jsx(RDropdown.Trigger, { asChild: true, children: trigger }),
    /* @__PURE__ */ jsx(RDropdown.Portal, { container, children: /* @__PURE__ */ jsx(PortalScope, { children: /* @__PURE__ */ jsx(RDropdown.Content, { className: "md-glass md-menu", side, align, sideOffset, "aria-label": label, children: items.map((item) => /* @__PURE__ */ jsxs(ReactFragment, { children: [
      item.separatorBefore && /* @__PURE__ */ jsx(RDropdown.Separator, { className: "md-separator" }),
      /* @__PURE__ */ jsx(
        RDropdown.Item,
        {
          className: "md-menu-item",
          disabled: item.disabled,
          "data-danger": item.danger || void 0,
          onSelect: (event) => {
            if (item.closeOnSelect === false) {
              event.preventDefault();
            }
            item.onSelect?.();
          },
          children: item.label
        }
      )
    ] }, item.id)) }) }) })
  ] });
}
export {
  DropdownMenu
};
