"use client";

import {
  CheckIcon,
  CopyIcon,
  CpuIcon,
  HistoryIcon,
  PlayIcon,
  PlusIcon,
  Trash2Icon,
  WrenchIcon,
  ZapIcon,
} from "@mdevs/icons";
import type React from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { AgentIcon } from "@/components/agents/agent-icon";
import { AGENT_COLORS, AGENT_ICONS } from "@/components/agents/agent-presets";
import { ColorPicker } from "@/components/common/color-picker";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  extractSkillTemplateVars,
  findSingleBraceSkillVars,
  substituteSkillParams,
} from "@/lib/ai/skill-params";
import type { Skill } from "@/lib/db/schema";
import { cn } from "@/lib/utils";
import type { SkillParameter } from "./starter-templates";
import { AVAILABLE_TOOLS } from "./starter-templates";

export function SkillEditorModal({
  open,
  onOpenChange,
  editingSkill,
  formName,
  onFormNameChange,
  formColor,
  onFormColorChange,
  formIcon,
  onFormIconChange,
  formDescription,
  onFormDescriptionChange,
  formInstructions,
  onFormInstructionsChange,
  formTools,
  onFormToolsChange,
  formTags,
  onFormTagsChange,
  formParameters,
  onFormParametersChange,
  formMcpServerIds,
  onFormMcpServerIdsChange,
  formMcpToolFilter,
  onFormMcpToolFilterChange,
  mcpServers,
  isSaving,
  onSaveSkill,
  onOpenVersionHistory,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingSkill: Skill | null;
  formName: string;
  onFormNameChange: (val: string) => void;
  formColor: string;
  onFormColorChange: (val: string) => void;
  formIcon?: string;
  onFormIconChange?: (val: string) => void;
  formDescription: string;
  onFormDescriptionChange: (val: string) => void;
  formInstructions: string;
  onFormInstructionsChange: (val: string) => void;
  formTools: string[];
  onFormToolsChange: (tools: string[]) => void;
  formTags: string;
  onFormTagsChange: (val: string) => void;
  formParameters: SkillParameter[];
  onFormParametersChange: (
    updater: (prev: SkillParameter[]) => SkillParameter[]
  ) => void;
  formMcpServerIds: string[];
  onFormMcpServerIdsChange: (updater: (prev: string[]) => string[]) => void;
  formMcpToolFilter: Record<string, string[] | null>;
  onFormMcpToolFilterChange: (filter: Record<string, string[] | null>) => void;
  mcpServers: any[];
  isSaving: boolean;
  onSaveSkill: (e: React.FormEvent) => void;
  onOpenVersionHistory: () => void;
}) {
  const activeIcon = formIcon || "sparkles";
  const [testValues, setTestValues] = useState<Record<string, string>>({});
  const [previewPrompt, setPreviewPrompt] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setPreviewPrompt(null);
      setTestValues({});
    }
  }, [open]);

  const detectedVars = useMemo(
    () => extractSkillTemplateVars(formInstructions),
    [formInstructions]
  );

  const legacyBraceVars = useMemo(
    () => findSingleBraceSkillVars(formInstructions),
    [formInstructions]
  );

  const undeclaredVars = useMemo(() => {
    const declared = new Set(
      formParameters.map((param) => param.name.trim()).filter(Boolean)
    );
    return detectedVars.filter((name) => !declared.has(name));
  }, [detectedVars, formParameters]);

  const testableVars = useMemo(() => {
    const seen = new Set<string>();
    const vars: Array<{ defaultValue?: string; name: string }> = [];
    for (const param of formParameters) {
      const name = param.name.trim();
      if (name && !seen.has(name)) {
        seen.add(name);
        vars.push({ defaultValue: param.defaultValue, name });
      }
    }
    for (const name of detectedVars) {
      if (!seen.has(name)) {
        seen.add(name);
        vars.push({ name });
      }
    }
    return vars;
  }, [detectedVars, formParameters]);

  const handleConvertLegacyBraces = () => {
    const updated = formInstructions.replace(
      /(?<!\{)\{\s*([a-zA-Z0-9_-]+)\s*\}(?!\})/g,
      "{{$1}}"
    );
    onFormInstructionsChange(updated);
    toast.success("Variables converties au format {{param}}.");
  };

  const handleAddDetectedVar = (varName: string) => {
    onFormParametersChange((prev) => {
      if (prev.some((param) => param.name.trim() === varName)) {
        return prev;
      }
      return [
        ...prev,
        {
          defaultValue: "",
          description: "",
          name: varName,
          required: true,
          type: "string",
        },
      ];
    });
  };

  const handleRunPreview = () => {
    const resolved: Record<string, string> = {};
    for (const item of testableVars) {
      const candidate = testValues[item.name] ?? item.defaultValue ?? "";
      resolved[item.name] =
        candidate.trim().length > 0 ? candidate : `[exemple:${item.name}]`;
    }
    setPreviewPrompt(substituteSkillParams(formInstructions, resolved));
  };

  const paramKeysRef = useRef<string[]>([]);
  const nextParamKeyRef = useRef(0);
  while (paramKeysRef.current.length < formParameters.length) {
    paramKeysRef.current.push(`param-${nextParamKeyRef.current++}`);
  }
  if (paramKeysRef.current.length > formParameters.length) {
    paramKeysRef.current.length = formParameters.length;
  }

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader className="pr-10">
          <div className="flex items-center gap-3">
            <AgentIcon color={formColor} icon={activeIcon} size={20} />
            <div className="min-w-0">
              <DialogTitle>
                {editingSkill ? "Modifier le Skill" : "Créer un nouveau Skill"}
              </DialogTitle>
              <DialogDescription>
                Configurez l&apos;identité, le prompt avec variables{" "}
                {"{{param}}"} et les outils accessibles.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <form className="flex flex-col gap-4 py-2" onSubmit={onSaveSkill}>
          {/* Nom & Couleur */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2 space-y-1.5">
              <Label className="text-xs font-semibold" htmlFor="skill-name">
                Nom de la compétence *
              </Label>
              <Input
                id="skill-name"
                onChange={(e) => onFormNameChange(e.target.value)}
                placeholder="Ex: Spécialiste SEO & Rédaction"
                required
                value={formName}
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Couleur du badge</Label>
              <ColorPicker
                className="pt-1"
                colors={AGENT_COLORS}
                onChange={onFormColorChange}
                value={formColor}
              />
            </div>
          </div>

          {/* Sélecteur d'icône */}
          {onFormIconChange && (
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">
                Icône de la compétence
              </Label>
              <div className="flex flex-wrap gap-1.5 rounded-xl border border-border/60 bg-muted/20 p-2">
                {AGENT_ICONS.map((preset) => {
                  const selected = activeIcon === preset.id;
                  return (
                    <button
                      aria-label={preset.label}
                      aria-pressed={selected}
                      className={cn(
                        "flex size-8 items-center justify-center rounded-lg border transition-colors cursor-pointer",
                        selected
                          ? "border-foreground bg-foreground text-background shadow-xs"
                          : "border-transparent bg-background/70 text-muted-foreground hover:bg-muted hover:text-foreground"
                      )}
                      key={preset.id}
                      onClick={() => onFormIconChange(preset.id)}
                      title={preset.label}
                      type="button"
                    >
                      <AgentIcon icon={preset.id} size={15} variant="plain" />
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Description */}
          <div className="space-y-1.5">
            <Label
              className="text-xs font-semibold"
              htmlFor="skill-description"
            >
              Description courte
            </Label>
            <Input
              id="skill-description"
              onChange={(e) => onFormDescriptionChange(e.target.value)}
              placeholder="Rôle ou cas d'usage résumé..."
              value={formDescription}
            />
          </div>

          {/* Instructions Système */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label
                className="text-xs font-semibold"
                htmlFor="skill-instructions"
              >
                Instructions système (Prompt du Skill) *
              </Label>
              <span className="text-[11px] text-muted-foreground">
                Syntaxe des variables :{" "}
                <code className="rounded bg-muted px-1 py-0.5 font-mono text-[10px]">
                  {"{{sujet}}"}
                </code>
                ,{" "}
                <code className="rounded bg-muted px-1 py-0.5 font-mono text-[10px]">
                  {"{{langue}}"}
                </code>
              </span>
            </div>
            <Textarea
              className="min-h-[140px] font-mono text-xs leading-relaxed"
              id="skill-instructions"
              onChange={(e) => {
                onFormInstructionsChange(e.target.value);
                setPreviewPrompt(null);
              }}
              placeholder="Tu es un expert en {{sujet}}. Réponds toujours en {{langue}}..."
              required
              value={formInstructions}
            />

            {legacyBraceVars.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-[11px] text-foreground">
                <span>
                  Accolades simples détectées (
                  {legacyBraceVars.map((v) => `{${v}}`).join(", ")}) : utilisez{" "}
                  <code className="font-mono">{"{{nom}}"}</code> pour
                  qu&apos;elles soient injectées.
                </span>
                <Button
                  className="h-6 px-2 text-[11px]"
                  onClick={handleConvertLegacyBraces}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  Convertir en {"{{...}}"}
                </Button>
              </div>
            )}

            {undeclaredVars.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-border/50 bg-muted/25 px-3 py-2">
                <span className="text-[11px] text-muted-foreground">
                  Variables détectées non déclarées :
                </span>
                {undeclaredVars.map((varName) => (
                  <button
                    className="chip py-0.5 text-[11px]"
                    key={varName}
                    onClick={() => handleAddDetectedVar(varName)}
                    type="button"
                  >
                    <PlusIcon className="size-3" />
                    {`{{${varName}}}`}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Tester le Skill (prévisualisation non destructive) */}
          <div className="space-y-3 rounded-xl border border-border/60 bg-muted/20 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label className="text-xs font-semibold flex items-center gap-1.5">
                <ZapIcon className="size-3.5 text-warning" />
                Prévisualiser le prompt rendu
              </Label>
              <Button
                className="h-7 text-xs gap-1.5"
                disabled={!formInstructions.trim()}
                onClick={handleRunPreview}
                size="sm"
                type="button"
                variant="outline"
              >
                <PlayIcon className="size-3" />
                Tester le rendu
              </Button>
            </div>

            {testableVars.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {testableVars.map((item) => (
                  <div className="space-y-1" key={item.name}>
                    <Label
                      className="text-[11px] text-muted-foreground font-mono"
                      htmlFor={`skill-test-${item.name}`}
                    >
                      {`{{${item.name}}}`}
                    </Label>
                    <Input
                      className="h-8 text-xs bg-background"
                      id={`skill-test-${item.name}`}
                      onChange={(e) =>
                        setTestValues((prev) => ({
                          ...prev,
                          [item.name]: e.target.value,
                        }))
                      }
                      placeholder={
                        item.defaultValue || `Valeur test pour ${item.name}...`
                      }
                      value={testValues[item.name] ?? ""}
                    />
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-[11px] text-muted-foreground leading-relaxed">
                Ajoutez des variables{" "}
                <code className="font-mono">{"{{sujet}}"}</code> dans vos
                instructions ou des paramètres typés ci-dessous pour simuler
                l&apos;injection avant enregistrement.
              </p>
            )}

            {previewPrompt !== null && (
              <div className="space-y-1.5 rounded-lg border border-border/60 bg-background p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Rendu simulé (vos instructions ne sont pas modifiées)
                  </span>
                  <button
                    className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground cursor-pointer"
                    onClick={async () => {
                      await navigator.clipboard.writeText(previewPrompt);
                      toast.success("Rendu copié");
                    }}
                    type="button"
                  >
                    <CopyIcon className="size-3" />
                    Copier
                  </button>
                </div>
                <pre className="max-h-40 overflow-y-auto whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed text-foreground">
                  {previewPrompt}
                </pre>
              </div>
            )}
          </div>

          {/* Outils autorisés */}
          <div className="space-y-2">
            <Label className="text-xs font-semibold">
              Outils associés à cette compétence
            </Label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {AVAILABLE_TOOLS.map((tool) => {
                const isChecked = formTools.includes(tool.id);
                const Icon = tool.icon;
                const checkboxId = `skill-tool-${tool.id}`;
                return (
                  <div
                    className={cn(
                      "flex items-center gap-2.5 p-2.5 rounded-xl border transition-colors",
                      isChecked
                        ? "border-foreground/30 bg-muted/50 text-foreground"
                        : "border-border/50 hover:bg-muted/25 text-muted-foreground"
                    )}
                    key={tool.id}
                  >
                    <Checkbox
                      checked={isChecked}
                      id={checkboxId}
                      onCheckedChange={(checked) => {
                        if (checked === true) {
                          if (!formTools.includes(tool.id)) {
                            onFormToolsChange([...formTools, tool.id]);
                          }
                        } else {
                          onFormToolsChange(
                            formTools.filter((id) => id !== tool.id)
                          );
                        }
                      }}
                    />
                    <Label
                      className="flex flex-1 items-center gap-2.5 min-w-0 cursor-pointer font-normal"
                      htmlFor={checkboxId}
                    >
                      <Icon className="size-4 text-foreground shrink-0" />
                      <div className="min-w-0">
                        <span className="font-semibold text-xs block text-foreground">
                          {tool.label}
                        </span>
                        <span className="text-[11px] text-muted-foreground truncate block">
                          {tool.description}
                        </span>
                      </div>
                    </Label>
                  </div>
                );
              })}
            </div>
          </div>

          {/* MCP Whitelist — visible si outil mcp coché */}
          {formTools.includes("mcp") && (
            <div className="space-y-3 p-3.5 rounded-xl border border-border/70 bg-muted/25">
              <Label className="text-xs font-semibold flex items-center gap-1.5">
                <CpuIcon className="size-3.5 text-foreground" /> Serveurs MCP
                autorisés pour ce Skill (whitelist)
              </Label>
              <p className="text-[11px] text-muted-foreground">
                Cochez les serveurs que ce Skill pourra utiliser. Si aucun
                coché, le Skill n&apos;aura accès à aucun MCP. Déroulez pour
                filtrer les outils par serveur.
              </p>
              {mcpServers.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  Aucun plugin MCP — créez-en dans Applications
                </p>
              ) : (
                <div className="space-y-2">
                  {mcpServers.map((srv: any) => {
                    const isChecked = formMcpServerIds.includes(srv.id);
                    const tools = (srv.toolsCache as any[]) ?? [];
                    const overrides = (srv.toolOverrides as any) ?? {};
                    const allowedTools = tools.filter(
                      (t) => overrides[t.name]?.enabled !== false
                    );
                    const mcpId = `skill-mcp-srv-${srv.id}`;
                    return (
                      <div
                        className={cn(
                          "rounded-xl border p-2.5 transition-colors",
                          isChecked
                            ? "border-foreground/30 bg-background/80"
                            : "border-border/50 bg-background/40"
                        )}
                        key={srv.id}
                      >
                        <div className="flex items-center gap-2">
                          <Checkbox
                            checked={isChecked}
                            id={mcpId}
                            onCheckedChange={(checked) => {
                              if (checked === true) {
                                onFormMcpServerIdsChange((prev) => [
                                  ...prev,
                                  srv.id,
                                ]);
                              } else {
                                onFormMcpServerIdsChange((prev) =>
                                  prev.filter((id) => id !== srv.id)
                                );
                                const nf = { ...formMcpToolFilter };
                                delete nf[srv.id];
                                onFormMcpToolFilterChange(nf);
                              }
                            }}
                          />
                          <Label
                            className="flex items-center gap-2 cursor-pointer text-xs font-semibold"
                            htmlFor={mcpId}
                          >
                            <span>{srv.name}</span>
                            <span className="text-[10px] font-normal text-muted-foreground">
                              ({allowedTools.length} outils actifs)
                            </span>
                          </Label>
                        </div>
                        {isChecked && allowedTools.length > 0 && (
                          <div className="mt-2 ml-6 flex flex-wrap items-center gap-1.5">
                            {allowedTools.map((t: any) => {
                              const selected =
                                !formMcpToolFilter[srv.id] ||
                                (formMcpToolFilter[srv.id] ?? []).includes(
                                  t.name
                                );
                              return (
                                <button
                                  aria-pressed={selected}
                                  className="chip py-0.5 text-[11px]"
                                  data-active={selected ? "true" : undefined}
                                  key={t.name}
                                  onClick={() => {
                                    const cur =
                                      formMcpToolFilter[srv.id] ?? null;
                                    let next: string[] | null;
                                    if (cur === null) {
                                      next = allowedTools
                                        .map((x: any) => x.name)
                                        .filter((n: string) => n !== t.name);
                                    } else {
                                      next = selected
                                        ? cur.filter((n) => n !== t.name)
                                        : [...cur, t.name];
                                      if (next.length === allowedTools.length) {
                                        next = null;
                                      }
                                    }
                                    onFormMcpToolFilterChange({
                                      ...formMcpToolFilter,
                                      [srv.id]: next,
                                    });
                                  }}
                                  type="button"
                                >
                                  {selected && (
                                    <CheckIcon className="size-3 shrink-0" />
                                  )}
                                  {t.name}
                                </button>
                              );
                            })}
                            <button
                              className="text-[11px] underline text-muted-foreground hover:text-foreground cursor-pointer ml-1"
                              onClick={() => {
                                const nf = { ...formMcpToolFilter };
                                delete nf[srv.id];
                                onFormMcpToolFilterChange(nf);
                              }}
                              type="button"
                            >
                              Tous
                            </button>
                            <button
                              className="text-[11px] underline text-muted-foreground hover:text-foreground cursor-pointer"
                              onClick={() =>
                                onFormMcpToolFilterChange({
                                  ...formMcpToolFilter,
                                  [srv.id]: [],
                                })
                              }
                              type="button"
                            >
                              Aucun
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Parameters typés */}
          <div className="space-y-2">
            <Label className="text-xs font-semibold flex items-center gap-1.5">
              <WrenchIcon className="size-3.5 text-primary" /> Paramètres typés
              (variables {"{{param}}"})
            </Label>
            <p className="text-[11px] text-muted-foreground">
              Définissez des variables utilisables dans les instructions via{" "}
              {"{{nom}}"} — type, requis, défaut, enum.
            </p>
            {formParameters.map((p, idx) => (
              <div
                className="grid grid-cols-12 gap-2 items-end p-2 rounded-xl border border-border/40 bg-muted/20"
                key={paramKeysRef.current[idx] ?? `param-fb-${idx}`}
              >
                <div className="col-span-3 space-y-1">
                  <Label className="text-[11px]">Nom *</Label>
                  <Input
                    className="h-8 text-xs"
                    onChange={(e) =>
                      onFormParametersChange((prev) =>
                        prev.map((x, i) =>
                          i === idx ? { ...x, name: e.target.value } : x
                        )
                      )
                    }
                    placeholder="sujet"
                    value={p.name}
                  />
                </div>
                <div className="col-span-2 space-y-1">
                  <Label className="text-[11px]">Type</Label>
                  <Select
                    onValueChange={(value) =>
                      onFormParametersChange((prev) =>
                        prev.map((x, i) =>
                          i === idx ? { ...x, type: value } : x
                        )
                      )
                    }
                    value={p.type || "string"}
                  >
                    <SelectTrigger className="h-8 w-full text-xs" size="sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent position="popper">
                      <SelectItem value="string">string</SelectItem>
                      <SelectItem value="number">number</SelectItem>
                      <SelectItem value="boolean">boolean</SelectItem>
                      <SelectItem value="enum">enum</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="col-span-3 space-y-1">
                  <Label className="text-[11px]">Valeur défaut</Label>
                  <Input
                    className="h-8 text-xs"
                    onChange={(e) =>
                      onFormParametersChange((prev) =>
                        prev.map((x, i) =>
                          i === idx ? { ...x, defaultValue: e.target.value } : x
                        )
                      )
                    }
                    placeholder="défaut"
                    value={p.defaultValue || ""}
                  />
                </div>
                <div className="col-span-2 flex items-center gap-1.5 pt-6">
                  <Checkbox
                    checked={!!p.required}
                    id={`skill-param-req-${paramKeysRef.current[idx] ?? idx}`}
                    onCheckedChange={(checked) =>
                      onFormParametersChange((prev) =>
                        prev.map((x, i) =>
                          i === idx ? { ...x, required: checked === true } : x
                        )
                      )
                    }
                  />
                  <Label
                    className="text-xs font-normal cursor-pointer"
                    htmlFor={`skill-param-req-${paramKeysRef.current[idx] ?? idx}`}
                  >
                    Requis
                  </Label>
                </div>
                <div className="col-span-2 flex gap-1">
                  <Button
                    className="h-8"
                    onClick={() => {
                      paramKeysRef.current.splice(idx, 1);
                      onFormParametersChange((prev) =>
                        prev.filter((_, i) => i !== idx)
                      );
                    }}
                    size="sm"
                    type="button"
                    variant="ghost"
                  >
                    <Trash2Icon className="size-3" />
                  </Button>
                </div>
                <div className="col-span-12 space-y-1">
                  <Label className="text-[11px]">Description</Label>
                  <Input
                    className="h-8 text-xs"
                    onChange={(e) =>
                      onFormParametersChange((prev) =>
                        prev.map((x, i) =>
                          i === idx ? { ...x, description: e.target.value } : x
                        )
                      )
                    }
                    placeholder="Description courte"
                    value={p.description}
                  />
                </div>
                {p.type === "enum" && (
                  <div className="col-span-12 space-y-1">
                    <Label className="text-[11px]">
                      Valeurs enum (séparées par virgules)
                    </Label>
                    <Input
                      className="h-8 text-xs"
                      onChange={(e) =>
                        onFormParametersChange((prev) =>
                          prev.map((x, i) =>
                            i === idx
                              ? {
                                  ...x,
                                  enumValues: e.target.value
                                    .split(",")
                                    .map((s) => s.trim())
                                    .filter(Boolean),
                                }
                              : x
                          )
                        )
                      }
                      placeholder="opt1, opt2, opt3"
                      value={(p.enumValues || []).join(", ")}
                    />
                  </div>
                )}
              </div>
            ))}
            <Button
              className="h-7 text-xs"
              onClick={() =>
                onFormParametersChange((prev) => [
                  ...prev,
                  {
                    defaultValue: "",
                    description: "",
                    name: "",
                    required: false,
                    type: "string",
                  },
                ])
              }
              size="sm"
              type="button"
              variant="outline"
            >
              <PlusIcon className="size-3 mr-1" />
              Ajouter un paramètre
            </Button>
          </div>

          {/* Tags */}
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold">
              Tags (séparés par des virgules)
            </Label>
            <Input
              onChange={(e) => onFormTagsChange(e.target.value)}
              placeholder="Dev, Marketing, Rédaction, Analyse..."
              value={formTags}
            />
          </div>

          <DialogFooter className="pt-2">
            {editingSkill && (
              <Button
                onClick={onOpenVersionHistory}
                size="sm"
                type="button"
                variant="outline"
              >
                <HistoryIcon className="size-3.5 mr-1" />
                Historique
              </Button>
            )}
            <Button
              onClick={() => onOpenChange(false)}
              type="button"
              variant="outline"
            >
              Annuler
            </Button>
            <Button disabled={isSaving} type="submit">
              {isSaving ? "Enregistrement..." : "Enregistrer la compétence"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
