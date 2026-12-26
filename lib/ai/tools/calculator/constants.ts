export const SUPPORTED_FUNCTIONS = [
  "abs",
  "ceil",
  "cos",
  "cosh",
  "exp",
  "floor",
  "ln",
  "log10",
  "log2",
  "max",
  "min",
  "pow",
  "round",
  "sin",
  "sinh",
  "sqrt",
  "tan",
  "tanh",
  "trunc",
] as const;

export const CONSTANTS: Record<string, number> = {
  e: Math.E,
  phi: (1 + Math.sqrt(5)) / 2,
  pi: Math.PI,
  tau: 2 * Math.PI,
};

export type ConvertUnit = {
  aliases?: string[];
  factor?: number;
  toBase: (value: number) => number;
  fromBase: (value: number) => number;
};

export type ConvertCategory = {
  base: string;
  units: Record<string, ConvertUnit>;
};
