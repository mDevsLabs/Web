"use client";
import { jsx, jsxs } from "react/jsx-runtime";
import { useEffect, useId, useRef, useState } from "react";
import { cx } from "../internal/utils.js";
function Combobox({ label, options, value, onValueChange, disabled, placeholder = "Rechercher\u2026", emptyMessage = "Aucun choix disponible.", invalid, error, clearable = false, className, ...props }) {
  const id = useId();
  const input = useRef(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [isSearching, setIsSearching] = useState(false);
  const [active, setActive] = useState(-1);
  const selected = options.find((option) => option.value === value);
  const available = isSearching && query.trim() !== "" ? options.filter((option) => option.label.toLocaleLowerCase().includes(query.toLocaleLowerCase())) : options;
  const selectable = available.map((option, index) => option.disabled ? -1 : index).filter((index) => index >= 0);
  const highlighted = active >= 0 && !available[active]?.disabled ? available[active] : void 0;
  useEffect(() => {
    if (disabled) {
      setOpen(false);
      setQuery("");
      setIsSearching(false);
      setActive(-1);
    }
  }, [disabled]);
  useEffect(() => {
    if (open && active >= 0 && typeof document !== "undefined") {
      document.getElementById(`${id}-option-${active}`)?.scrollIntoView({ block: "nearest" });
    }
  }, [open, active, id]);
  const choose = (next) => {
    if (disabled) return;
    onValueChange(next);
    setOpen(false);
    setQuery("");
    setIsSearching(false);
    setActive(-1);
    input.current?.focus();
  };
  const showError = Boolean(error || invalid);
  const errorId = error ? `${id}-error` : void 0;
  return /* @__PURE__ */ jsxs("div", { ...props, className: cx("md-field md-combobox", className), children: [
    /* @__PURE__ */ jsx("label", { htmlFor: id, children: label }),
    /* @__PURE__ */ jsxs("div", { style: { position: "relative", display: "flex", alignItems: "center" }, children: [
      /* @__PURE__ */ jsx(
        "input",
        {
          ref: input,
          id,
          className: "md-input",
          style: clearable && value && !disabled ? { paddingRight: "2.25rem" } : void 0,
          role: "combobox",
          autoComplete: "off",
          "aria-autocomplete": "list",
          "aria-expanded": open,
          "aria-controls": open ? `${id}-list` : void 0,
          "aria-activedescendant": open && highlighted ? `${id}-option-${active}` : void 0,
          "aria-invalid": showError || void 0,
          "aria-describedby": errorId,
          disabled,
          value: isSearching ? query : selected?.label ?? "",
          placeholder,
          onFocus: () => {
            setOpen(true);
            setActive(-1);
          },
          onBlur: (event) => {
            if (!event.currentTarget.closest(".md-combobox")?.contains(event.relatedTarget)) {
              setOpen(false);
              setQuery("");
              setIsSearching(false);
              setActive(-1);
            }
          },
          onChange: (event) => {
            setQuery(event.target.value);
            setIsSearching(true);
            setOpen(true);
            setActive(-1);
          },
          onKeyDown: (event) => {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              setOpen(true);
              if (selectable.length) {
                const position = selectable.indexOf(active);
                const next = event.key === "ArrowDown" ? (position + 1) % selectable.length : position < 0 ? selectable.length - 1 : (position - 1 + selectable.length) % selectable.length;
                setActive(selectable[next]);
              }
            } else if (event.key === "Enter" && open) {
              event.preventDefault();
              if (highlighted) choose(highlighted.value);
            } else if (event.key === "Escape") {
              event.preventDefault();
              setOpen(false);
              setQuery("");
              setIsSearching(false);
              setActive(-1);
            }
          }
        }
      ),
      clearable && value && !disabled && /* @__PURE__ */ jsx(
        "button",
        {
          type: "button",
          "aria-label": "Effacer la s\xE9lection",
          onMouseDown: (event) => event.preventDefault(),
          onClick: () => {
            onValueChange("");
            setQuery("");
            setIsSearching(false);
            setActive(-1);
            input.current?.focus();
          },
          style: { position: "absolute", right: "0.5rem", background: "transparent", border: 0, cursor: "pointer", color: "inherit", padding: "0.25rem" },
          children: "\xD7"
        }
      )
    ] }),
    open && /* @__PURE__ */ jsxs("div", { className: "md-combobox-popup md-glass", onMouseDown: (event) => event.preventDefault(), children: [
      /* @__PURE__ */ jsx("ul", { role: "listbox", id: `${id}-list`, "aria-label": label, children: available.map((option, index) => /* @__PURE__ */ jsx(
        "li",
        {
          id: `${id}-option-${index}`,
          role: "option",
          "aria-selected": option.value === value,
          "aria-disabled": option.disabled || void 0,
          "data-active": active === index || void 0,
          onMouseDown: (event) => event.preventDefault(),
          onClick: () => {
            if (!option.disabled) choose(option.value);
          },
          children: option.label
        },
        option.value
      )) }),
      !available.length && /* @__PURE__ */ jsx("p", { role: "status", children: emptyMessage })
    ] }),
    error && /* @__PURE__ */ jsx("p", { id: errorId, className: "md-error", role: "alert", children: error })
  ] });
}
export {
  Combobox
};
