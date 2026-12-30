"use client";

import type { ComponentProps } from "react";
import { cjk } from "@streamdown/cjk";
import { code } from "@streamdown/code";
import { math } from "@streamdown/math";
import { mermaid } from "@streamdown/mermaid";
import { Streamdown } from "streamdown";

const streamdownPlugins = { cjk, code, math, mermaid };

export type StreamdownClientProps = ComponentProps<typeof Streamdown>;

/**
 * Rendu Streamdown avec plugins lourds (Shiki + Mermaid) chargé uniquement côté
 * navigateur (`next/dynamic` avec `ssr: false`) afin d'éviter d'embarquer des
 * dizaines de Mo de grammaires et de moteurs de diagrammes dans le bundle
 * serveur (Vercel Fluid Compute et Cloudflare Workers).
 */
export default function StreamdownClient(props: StreamdownClientProps) {
  return <Streamdown plugins={streamdownPlugins} {...props} />;
}
