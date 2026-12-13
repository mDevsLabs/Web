import { BrandBadge } from "@mdevs/mai-ui/brand-badge"
import { ConflictDiffCard } from "@mdevs/mai-ui/conflict-diff-card"
import { ProgressBar } from "@mdevs/mai-ui/progress-bar"
import { SavedCommandBar } from "@mdevs/mai-ui/saved-command-bar"
import { ShimmerSurface } from "@mdevs/mai-ui/shimmer-surface"
import { Button } from "@mdevs/mai-ui/button"
import { useFileComponent } from "@mdevs/mai-ui/context/file"
import { Loader } from "@mdevs/mai-ui/loader"
import { TextInput } from "@mdevs/mai-ui/text-input"
import { For, Match, Show, Switch } from "solid-js"
import { Dynamic } from "solid-js/web"
import { resolveCodeAppVersion } from "@/runtime/version"
import { CollapsedSidebarToggleSpace } from "@/shell/sidebar-toggle"
import { createDevWorkspaceController } from "./model"

export function DevWorkspaceScreen() {
  const dev = createDevWorkspaceController()
  const FileDiffViewer = useFileComponent()
  const version = resolveCodeAppVersion()

  return (
    <div
      data-component="dev-workspace"
      class="mx-[var(--shell-inline-inset,8px)] mb-[var(--shell-bottom-inset,8px)] mt-[var(--shell-top-inset,8px)] flex min-h-0 flex-1 flex-col overflow-hidden rounded-[10px] bg-v2-background-bg-base shadow-[var(--v2-elevation-raised)]"
    >
      {/* En-tête du Mode Dev & Pull Upstream */}
      <header class="flex flex-wrap items-center justify-between gap-3 border-b border-v2-border-border-base px-4 py-3">
        <div class="flex min-w-0 items-center gap-3">
          <CollapsedSidebarToggleSpace />
          <BrandBadge label="mAI Code Dev" version={version} channel="dev" pulse={dev.state.pulling} />
          <Show when={dev.state.status}>
            {(status) => (
              <div class="flex flex-wrap items-center gap-2 text-[12px] text-v2-text-text-muted">
                <span class="rounded border border-v2-border-border-base bg-v2-background-bg-deep px-2 py-0.5 font-mono text-v2-text-text-base">
                  {status().branch}
                </span>
                <span>
                  amont :{" "}
                  <code class="font-mono">
                    {status().upstreamRemote}/{status().upstreamBranch}
                  </code>
                  {status().upstreamTag ? ` (${status().upstreamTag})` : ""}
                </span>
                <Show when={status().behind > 0}>
                  <span class="rounded-full bg-amber-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-amber-500">
                    -{status().behind} commit{status().behind > 1 ? "s" : ""}
                  </span>
                </Show>
                <Show when={status().conflicts.length > 0}>
                  <span class="rounded-full bg-red-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-red-500">
                    {status().conflicts.length} conflit{status().conflicts.length > 1 ? "s" : ""}
                  </span>
                </Show>
              </div>
            )}
          </Show>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <Button variant="ghost" disabled={dev.state.loading || dev.state.pulling} onClick={() => void dev.refresh()}>
            Actualiser
          </Button>
          <Button
            variant="outline"
            disabled={dev.state.pulling || !dev.activeDirectory()}
            onClick={() => void dev.syncUpstream(true)}
          >
            Prévisualiser upstream
          </Button>
          <Button
            variant="contrast"
            disabled={dev.state.pulling || !dev.activeDirectory()}
            onClick={() => void dev.syncUpstream(false)}
          >
            {dev.state.pulling ? "Synchronisation…" : "Pull upstream"}
          </Button>
          <Show when={dev.state.status?.mergeInProgress}>
            <Button variant="danger" disabled={dev.state.resolving} onClick={() => void dev.abortMerge()}>
              Annuler la fusion
            </Button>
          </Show>
        </div>
      </header>

      {/* Barre de configuration rapide du dépôt et de la branche upstream */}
      <div class="flex flex-wrap items-center gap-2 border-b border-v2-border-border-base bg-v2-background-bg-deep/60 px-4 py-2 text-[12px]">
        <Show when={(dev.targetContext()?.directories.length ?? 0) > 1}>
          <select
            aria-label="Projet cible"
            class="h-7 rounded border border-v2-border-border-base bg-v2-background-bg-base px-2 text-v2-text-text-base"
            value={dev.activeDirectory()}
            onChange={(event) => dev.set("directory", event.currentTarget.value)}
          >
            <For each={dev.targetContext()?.directories ?? []}>{(dir) => <option value={dir}>{dir}</option>}</For>
          </select>
        </Show>
        <div class="flex items-center gap-1.5">
          <span class="text-v2-text-text-muted">Remote :</span>
          <TextInput
            value={dev.state.remoteName}
            onInput={(event) => dev.set("remoteName", event.currentTarget.value)}
            class="h-7 w-24 font-mono text-[12px]"
          />
        </div>
        <div class="flex items-center gap-1.5">
          <span class="text-v2-text-text-muted">URL upstream :</span>
          <TextInput
            value={dev.state.remoteUrl}
            onInput={(event) => dev.set("remoteUrl", event.currentTarget.value)}
            class="h-7 w-72 font-mono text-[12px]"
          />
        </div>
        <div class="flex items-center gap-1.5">
          <span class="text-v2-text-text-muted">Branche :</span>
          <TextInput
            value={dev.state.branch}
            onInput={(event) => dev.set("branch", event.currentTarget.value)}
            class="h-7 w-24 font-mono text-[12px]"
          />
        </div>
        <Show when={dev.state.syncSummary}>
          <span class="ms-auto truncate text-v2-text-text-muted">{dev.state.syncSummary}</span>
        </Show>
      </div>

      <Show when={dev.state.pulling || dev.state.runningCommand}>
        <div class="border-b border-v2-border-border-base px-4 py-2">
          <ProgressBar
            indeterminate
            tone={dev.state.pulling ? "brand" : "success"}
            label={
              dev.state.pulling ? "Fetch et fusion depuis le dépôt upstream…" : "Exécution de la commande développeur…"
            }
          />
        </div>
      </Show>

      {/* Commandes sauvegardées */}
      <section class="flex flex-col gap-2 border-b border-v2-border-border-base px-4 py-2.5">
        <SavedCommandBar
          items={dev.commandItems()}
          onRun={(item) => void dev.runSavedCommand(item)}
          onPinToggle={(item) => void dev.togglePinCommand(item)}
          onRemove={(item) => void dev.removeSavedCommand(item)}
          onAdd={() => dev.set("addOpen", (open) => !open)}
        />
        <Show when={dev.state.addOpen}>
          <div class="flex flex-wrap items-center gap-2 pt-1">
            <TextInput
              placeholder="Libellé (ex. Vérifier tests CLI)"
              value={dev.state.newLabel}
              onInput={(event) => dev.set("newLabel", event.currentTarget.value)}
              class="h-8 w-56 text-[12px]"
            />
            <TextInput
              placeholder="Commande shell (ex. bun test src)"
              value={dev.state.newCommand}
              onInput={(event) => dev.set("newCommand", event.currentTarget.value)}
              class="h-8 min-w-[260px] flex-1 font-mono text-[12px]"
            />
            <Button variant="contrast" onClick={() => void dev.addSavedCommand()}>
              Enregistrer
            </Button>
          </div>
        </Show>
        <Show when={dev.state.lastRun}>
          {(run) => (
            <div class="rounded-lg border border-v2-border-border-base bg-v2-background-bg-deep p-2.5 font-mono text-[11px]">
              <div class="mb-1 flex items-center justify-between text-v2-text-text-muted">
                <span>$ {run().command}</span>
                <span>
                  code {run().exitCode} · {run().durationMs} ms{run().timedOut ? " · timeout" : ""}
                </span>
              </div>
              <Show when={run().stdout || run().stderr}>
                <pre class="max-h-32 overflow-y-auto whitespace-pre-wrap text-v2-text-text-base">
                  {[run().stdout, run().stderr].filter(Boolean).join("\n")}
                </pre>
              </Show>
            </div>
          )}
        </Show>
      </section>

      <Show when={dev.state.error}>
        {(error) => (
          <div class="mx-4 mt-3 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-[12px] text-red-400">
            {error()}
          </div>
        )}
      </Show>

      {/* Corps principal : Liste des conflits + Inspecteur Diff Pierre + Prompt IA */}
      <div class="flex min-h-0 flex-1 overflow-hidden">
        <Show
          when={!dev.state.loading || dev.state.status}
          fallback={
            <div class="flex flex-1 items-center justify-center gap-2 text-v2-text-text-muted">
              <Loader />
              <span>Analyse du dépôt Git…</span>
            </div>
          }
        >
          <Show
            when={(dev.state.status?.conflicts.length ?? 0) > 0}
            fallback={
              <div class="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
                <BrandBadge label="Aucun conflit actif" version={dev.state.status?.branch} />
                <p class="max-w-lg text-[13px] text-v2-text-text-muted">
                  La copie de travail ne contient aucun conflit Git non résolu. Lancez « Pull upstream » pour vérifier
                  ou fusionner les derniers changements du dépôt amont.
                </p>
                <Show when={dev.state.prompt}>
                  <div class="flex gap-2 pt-2">
                    <Button variant="outline" onClick={() => void dev.copyPrompt()}>
                      Copier le prompt d’état
                    </Button>
                  </div>
                </Show>
              </div>
            }
          >
            {/* Colonne gauche : fichiers en conflit + Prompt global */}
            <aside class="flex w-80 shrink-0 flex-col border-e border-v2-border-border-base bg-v2-background-bg-deep/40">
              <div class="border-b border-v2-border-border-base px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-v2-text-text-muted">
                Fichiers en conflit ({dev.state.status?.conflicts.length ?? 0})
              </div>
              <div class="min-h-0 flex-1 overflow-y-auto p-2" data-scrollable>
                <div class="flex flex-col gap-1">
                  <For each={dev.state.status?.conflicts ?? []}>
                    {(file) => (
                      <button
                        type="button"
                        onClick={() => dev.set("selectedFile", file.path)}
                        classList={{
                          "flex flex-col items-start gap-0.5 rounded-lg px-2.5 py-2 text-start transition-colors": true,
                          "bg-v2-background-bg-base shadow-sm ring-1 ring-v2-border-border-focus":
                            dev.selectedConflict()?.path === file.path,
                          "hover:bg-v2-overlay-simple-overlay-hover": dev.selectedConflict()?.path !== file.path,
                        }}
                      >
                        <span class="w-full truncate font-mono text-[12px] text-v2-text-text-base">{file.path}</span>
                        <span class="text-[11px] text-v2-text-text-muted">
                          {file.binary ? "Binaire" : `${file.hunks.length} bloc${file.hunks.length > 1 ? "s" : ""}`}
                        </span>
                      </button>
                    )}
                  </For>
                </div>
              </div>
              <div class="flex flex-col gap-2 border-t border-v2-border-border-base p-3">
                <div class="text-[11px] font-semibold text-v2-text-text-base">Résolution assistée par mAI Code</div>
                <div class="flex flex-col gap-1.5">
                  <Button variant="contrast" onClick={() => dev.launchAgentWithPrompt()}>
                    Résoudre tous les conflits avec mAI Code
                  </Button>
                  <Button variant="outline" onClick={() => void dev.copyPrompt()}>
                    Copier le prompt complet
                  </Button>
                </div>
              </div>
            </aside>

            {/* Zone principale : Diff 3-voies Pierre + éditeur + prompt */}
            <main class="flex min-w-0 flex-1 flex-col overflow-y-auto p-4" data-scrollable>
              <Show when={dev.selectedConflict()}>
                {(file) => (
                  <ShimmerSurface active={dev.state.resolving} tone="prism" class="flex flex-1 flex-col">
                    <ConflictDiffCard
                      filePath={file().path}
                      status={file().status}
                      hunkCount={file().hunks.length}
                      mode={dev.state.viewMode}
                      busy={dev.state.resolving}
                      onModeChange={(mode) => dev.set("viewMode", mode)}
                      onKeepOurs={() => void dev.resolveFile(file().path, "ours")}
                      onTakeTheirs={() => void dev.resolveFile(file().path, "theirs")}
                      onMarkResolved={() => void dev.resolveFile(file().path, "custom", dev.editedContent())}
                      onLaunchAgent={() => dev.launchAgentWithPrompt(dev.buildFilePrompt(file()))}
                    >
                      <Switch>
                        <Match when={dev.state.viewMode === "merged"}>
                          <div class="flex flex-col gap-2 p-3">
                            <p class="text-[12px] text-v2-text-text-muted">
                              Modifiez le contenu fusionné ci-dessous jusqu’à supprimer tous les marqueurs Git puis
                              cliquez sur « Marquer résolu ».
                            </p>
                            <textarea
                              aria-label="Contenu fusionné du fichier"
                              value={dev.editedContent()}
                              onInput={(event) => dev.setEditedContent(event.currentTarget.value)}
                              class="min-h-[420px] w-full rounded-lg border border-v2-border-border-base bg-v2-background-bg-deep p-3 font-mono text-[12px] leading-5 text-v2-text-text-base focus:outline-none focus:ring-2 focus:ring-v2-border-border-focus"
                            />
                          </div>
                        </Match>
                        <Match when={dev.state.viewMode !== "merged"}>
                          <Show
                            when={!file().binary}
                            fallback={
                              <div class="p-4 text-[12px] text-v2-text-text-muted">
                                Fichier binaire en conflit : choisissez « Garder mAI Code » ou « Prendre amont ».
                              </div>
                            }
                          >
                            <div class="max-h-[600px] overflow-auto">
                              <Dynamic
                                component={FileDiffViewer}
                                mode="diff"
                                diffStyle={dev.state.viewMode === "unified" ? "unified" : "split"}
                                before={{ name: `${file().path} (mAI Code)`, contents: file().ours }}
                                after={{ name: `${file().path} (Upstream)`, contents: file().theirs }}
                              />
                            </div>
                          </Show>
                        </Match>
                      </Switch>
                    </ConflictDiffCard>
                  </ShimmerSurface>
                )}
              </Show>
            </main>
          </Show>
        </Show>
      </div>
    </div>
  )
}
