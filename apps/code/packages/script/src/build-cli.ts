#!/usr/bin/env bun

import { $ } from "bun"

// Point d'entrée partagé des paquets dont le build se limite à `tsc`.
// `bun run ../script/src/build-cli.ts` part du dossier du paquet appelant.
await $`rm -rf dist`
await $`bun tsc -p tsconfig.build.json`
