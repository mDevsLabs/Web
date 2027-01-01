"use client";

import type { CSSProperties, ReactNode } from "react";

type AnsiState = {
  bold: boolean;
  color?: string;
  dim: boolean;
  italic: boolean;
  underline: boolean;
};

const ANSI_STANDARD_COLORS: Record<number, string> = {
  30: "#71717a",
  31: "var(--destructive)",
  32: "var(--success)",
  33: "var(--warning)",
  34: "var(--info)",
  35: "#c084fc",
  36: "#22d3ee",
  37: "#e4e4e7",
  90: "#a1a1aa",
  91: "var(--destructive)",
  92: "var(--success)",
  93: "var(--warning)",
  94: "var(--info)",
  95: "#d8b4fe",
  96: "#67e8f9",
  97: "#fafafa",
};

const ANSI_SGR_RE = /\x1b\[([0-9;]*)m/g;

function applySgrCodes(state: AnsiState, rawCodes: string): AnsiState {
  const codes = rawCodes
    ? rawCodes.split(";").map((c) => Number.parseInt(c || "0", 10))
    : [0];
  const next: AnsiState = { ...state };
  for (const code of codes) {
    if (Number.isNaN(code) || code === 0) {
      next.bold = false;
      next.color = undefined;
      next.dim = false;
      next.italic = false;
      next.underline = false;
    } else if (code === 1) {
      next.bold = true;
    } else if (code === 2) {
      next.dim = true;
    } else if (code === 3) {
      next.italic = true;
    } else if (code === 4) {
      next.underline = true;
    } else if (code === 22) {
      next.bold = false;
      next.dim = false;
    } else if (code === 23) {
      next.italic = false;
    } else if (code === 24) {
      next.underline = false;
    } else if (code === 39) {
      next.color = undefined;
    } else if (code in ANSI_STANDARD_COLORS) {
      next.color = ANSI_STANDARD_COLORS[code];
    }
  }
  return next;
}

/**
 * Supprime les séquences d'échappement ANSI pour la copie texte brut.
 */
export function stripAnsi(text: string): string {
  return text.replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, "");
}

/**
 * Rendu sûr (JSX pur, sans HTML brut) d'une sortie terminal contenant des
 * séquences ANSI SGR (gras, dim, italique, souligné, couleurs 8/16 bits).
 */
export function renderAnsiText(text: string): ReactNode {
  if (!text.includes("\x1b[")) {
    return text;
  }

  const nodes: ReactNode[] = [];
  let state: AnsiState = {
    bold: false,
    dim: false,
    italic: false,
    underline: false,
  };
  let lastIndex = 0;
  let keyIndex = 0;

  for (const match of text.matchAll(ANSI_SGR_RE)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      const chunk = text.slice(lastIndex, idx);
      const style: CSSProperties = {};
      if (state.color) style.color = state.color;
      if (state.bold) style.fontWeight = 600;
      if (state.dim) style.opacity = 0.65;
      if (state.italic) style.fontStyle = "italic";
      if (state.underline) style.textDecoration = "underline";
      nodes.push(
        Object.keys(style).length > 0 ? (
          <span key={keyIndex++} style={style}>
            {chunk}
          </span>
        ) : (
          <span key={keyIndex++}>{chunk}</span>
        )
      );
    }
    state = applySgrCodes(state, match[1] ?? "");
    lastIndex = idx + match[0].length;
  }

  if (lastIndex < text.length) {
    const tail = text.slice(lastIndex);
    const style: CSSProperties = {};
    if (state.color) style.color = state.color;
    if (state.bold) style.fontWeight = 600;
    if (state.dim) style.opacity = 0.65;
    if (state.italic) style.fontStyle = "italic";
    if (state.underline) style.textDecoration = "underline";
    nodes.push(
      Object.keys(style).length > 0 ? (
        <span key={keyIndex++} style={style}>
          {tail}
        </span>
      ) : (
        <span key={keyIndex++}>{tail}</span>
      )
    );
  }

  return nodes;
}
