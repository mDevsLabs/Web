"use client";
import { jsx, jsxs } from "react/jsx-runtime";
import { useMemo, useState } from "react";
import { cx } from "../internal/utils.js";
function DataTable({ columns, rows, getRowKey, caption, emptyMessage = "Aucun r\xE9sultat.", className }) {
  const [sort, setSort] = useState(null);
  const ordered = useMemo(() => {
    if (!sort) return rows;
    return [...rows].sort((a, b) => {
      const x = a[sort.key];
      const y = b[sort.key];
      if (x == null && y == null) return 0;
      if (x == null) return 1;
      if (y == null) return -1;
      let cmp;
      if (typeof x === "number" && typeof y === "number" && Number.isFinite(x) && Number.isFinite(y)) {
        cmp = x - y;
      } else if (x instanceof Date && y instanceof Date) {
        cmp = x.getTime() - y.getTime();
      } else {
        cmp = String(x).localeCompare(String(y), void 0, { numeric: true });
      }
      return sort.asc ? cmp : -cmp;
    });
  }, [rows, sort]);
  return /* @__PURE__ */ jsx("div", { className: cx("md-table-scroll", className), role: "region", "aria-label": caption, tabIndex: 0, children: /* @__PURE__ */ jsxs("table", { className: "md-table", children: [
    /* @__PURE__ */ jsx("caption", { children: caption }),
    /* @__PURE__ */ jsx("thead", { children: /* @__PURE__ */ jsx("tr", { children: columns.map((c) => {
      const isSorted = sort?.key === c.key;
      const indicator = isSorted ? sort.asc ? " \u2191" : " \u2193" : " \u2195";
      return /* @__PURE__ */ jsx("th", { scope: "col", "aria-sort": isSorted ? sort.asc ? "ascending" : "descending" : c.sortable ? "none" : void 0, children: c.sortable ? /* @__PURE__ */ jsxs("button", { type: "button", className: "md-sort", onClick: () => setSort({ key: c.key, asc: isSorted ? !sort.asc : true }), children: [
        c.label,
        /* @__PURE__ */ jsx("span", { "aria-hidden": "true", children: indicator })
      ] }) : c.label }, c.key);
    }) }) }),
    /* @__PURE__ */ jsx("tbody", { children: ordered.length ? ordered.map((row) => /* @__PURE__ */ jsx("tr", { children: columns.map((c) => /* @__PURE__ */ jsx("td", { children: c.render ? c.render(row[c.key], row) : String(row[c.key] ?? "\u2014") }, c.key)) }, getRowKey(row))) : /* @__PURE__ */ jsx("tr", { children: /* @__PURE__ */ jsx("td", { colSpan: columns.length, children: emptyMessage }) }) })
  ] }) });
}
export {
  DataTable
};
