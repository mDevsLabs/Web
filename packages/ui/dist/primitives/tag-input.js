"use client";
import { jsx, jsxs } from "react/jsx-runtime";
import { useId, useState } from "react";
import { cx } from "../internal/utils.js";
function TagInput({ value, onValueChange, label, placeholder = "Ajouter une \xE9tiquette", disabled, maxTags, className }) {
  const [input, setInput] = useState("");
  const id = useId();
  const atLimit = maxTags !== void 0 && value.length >= maxTags;
  return /* @__PURE__ */ jsxs("div", { className: cx("md-field", className), children: [
    /* @__PURE__ */ jsx("label", { htmlFor: id, children: label }),
    /* @__PURE__ */ jsxs("div", { className: "md-tags", children: [
      value.map((tag) => /* @__PURE__ */ jsxs("span", { className: "md-badge", children: [
        tag,
        /* @__PURE__ */ jsx(
          "button",
          {
            type: "button",
            disabled,
            "aria-label": `Supprimer ${tag}`,
            onClick: () => onValueChange(value.filter((t) => t !== tag)),
            children: "\xD7"
          }
        )
      ] }, tag)),
      /* @__PURE__ */ jsx(
        "input",
        {
          id,
          className: "md-input",
          disabled: disabled || atLimit,
          value: input,
          placeholder,
          onChange: (e) => setInput(e.target.value),
          onKeyDown: (e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              if (disabled || atLimit) return;
              const tag = input.trim();
              if (tag && !value.includes(tag)) {
                onValueChange([...value, tag]);
              }
              setInput("");
            } else if (e.key === "Backspace" && input === "" && value.length > 0 && !disabled) {
              e.preventDefault();
              onValueChange(value.slice(0, -1));
            }
          }
        }
      )
    ] }),
    /* @__PURE__ */ jsx("p", { className: "md-muted", children: "Appuyez sur Entr\xE9e pour ajouter." })
  ] });
}
export {
  TagInput
};
