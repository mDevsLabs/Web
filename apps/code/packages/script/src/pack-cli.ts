#!/usr/bin/env bun
import path from "node:path"
import { pack } from "./pack"

// Point d'entrée partagé des paquets sans comportement de pack spécifique.
// `bun run ../script/src/pack-cli.ts` part du dossier du paquet appelant.
await pack(path.resolve(process.cwd()))
