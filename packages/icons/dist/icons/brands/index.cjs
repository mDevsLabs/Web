"use client";
"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __reExport = (target, mod, secondTarget) => (__copyProps(target, mod, "default"), secondTarget && __copyProps(secondTarget, mod, "default"));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var brands_exports = {};
module.exports = __toCommonJS(brands_exports);
__reExport(brands_exports, require("./github.cjs"), module.exports);
__reExport(brands_exports, require("./twitter.cjs"), module.exports);
__reExport(brands_exports, require("./facebook.cjs"), module.exports);
__reExport(brands_exports, require("./instagram.cjs"), module.exports);
__reExport(brands_exports, require("./linkedin.cjs"), module.exports);
__reExport(brands_exports, require("./youtube.cjs"), module.exports);
__reExport(brands_exports, require("./chrome.cjs"), module.exports);
__reExport(brands_exports, require("./gitlab.cjs"), module.exports);
