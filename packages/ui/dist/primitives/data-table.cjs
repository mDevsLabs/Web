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
var data_table_exports = {};
__export(data_table_exports, {
  DataTable: () => DataTable
});
module.exports = __toCommonJS(data_table_exports);
var import_jsx_runtime = require("react/jsx-runtime");
var import_react = require("react");
var import_utils = require("../internal/utils.cjs");
function DataTable({ columns, rows, getRowKey, caption, emptyMessage = "Aucun r\xE9sultat.", className }) {
  const [sort, setSort] = (0, import_react.useState)(null);
  const ordered = (0, import_react.useMemo)(() => {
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
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: (0, import_utils.cx)("md-table-scroll", className), role: "region", "aria-label": caption, tabIndex: 0, children: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("table", { className: "md-table", children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("caption", { children: caption }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("thead", { children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("tr", { children: columns.map((c) => {
      const isSorted = sort?.key === c.key;
      const indicator = isSorted ? sort.asc ? " \u2191" : " \u2193" : " \u2195";
      return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("th", { scope: "col", "aria-sort": isSorted ? sort.asc ? "ascending" : "descending" : c.sortable ? "none" : void 0, children: c.sortable ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", { type: "button", className: "md-sort", onClick: () => setSort({ key: c.key, asc: isSorted ? !sort.asc : true }), children: [
        c.label,
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { "aria-hidden": "true", children: indicator })
      ] }) : c.label }, c.key);
    }) }) }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("tbody", { children: ordered.length ? ordered.map((row) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)("tr", { children: columns.map((c) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)("td", { children: c.render ? c.render(row[c.key], row) : String(row[c.key] ?? "\u2014") }, c.key)) }, getRowKey(row))) : /* @__PURE__ */ (0, import_jsx_runtime.jsx)("tr", { children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("td", { colSpan: columns.length, children: emptyMessage }) }) })
  ] }) });
}
