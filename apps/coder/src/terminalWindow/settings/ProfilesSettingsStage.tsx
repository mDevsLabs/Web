import { CreateProfileDialog } from "./CreateProfileDialog";
import { ProfileEditorDrawer, type ProfilePasswordModalState } from "./ProfileEditorDrawer";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { VoidSelect, type VoidSelectOption } from "../../VoidSelect";
import {
  cloneTerminalProfile,
  DEFAULT_PROFILE_ID,
  defaultTerminalSettings,
  getSshIdentityFiles,
  isBuiltinTerminalProfileId,
  mergeTypeDefaultsIntoProfile,
  resolveTerminalProfile,
  TERMINAL_SSH_ALGORITHM_OPTIONS,
  terminalProfileToTypeDefaultsPatch,
  type TerminalLoginScript,
  type TerminalPortForward,
  type TerminalProfile,
} from "../terminalSettings";
import {
  IconMoreVerticalSmall,
  IconPlaySmall,
  IconSearchSmall,
} from "./SettingsIcons";
import {
  SubtabButton,
  ToggleSwitch,
} from "./SettingsFormElements";
import {
  applyProfileNameFallback,
  applySshConnectionMode,
  createEmptyProfileDraft,
  createProfileFromTemplate,
  describeProfileTarget,
  filterProfilesByQuery,
  getEditorTabsForProfile,
  getTerminalProfileVisual,
  groupProfilesByCustomGroup,
  inferSshConnectionMode,
  withTerminalProfileDisplayName,
} from "./profilesUtils";
import type {
  ProfileDefaultsKind,
  ProfileEditorMode,
  ProfileEditorTabId,
  ProfilesSettingsStageProps,
  TerminalSshConnectionMode,
} from "./types";


export function ProfilesSettingsStage({
  t,
  settings,
  activeProfile,
  profilesSubtab,
  onChangeSubtab,
  filter,
  onFilterChange,
  collapsedGroups,
  onToggleGroup,
  onSelectProfile,
  onPatchSettings,
  onLaunchProfile,
  builtinProfiles,
  openProfileRequest,
}: ProfilesSettingsStageProps) {
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [createFilter, setCreateFilter] = useState("");
  const [editorDraft, setEditorDraft] = useState<TerminalProfile | null>(null);
  const [editorMode, setEditorMode] = useState<ProfileEditorMode>("edit");
  const [defaultsKind, setDefaultsKind] = useState<ProfileDefaultsKind | null>(
    null
  );
  const [passwordModal, setPasswordModal] = useState<ProfilePasswordModalState>(
    { open: false }
  );
  const [passwordModalInput, setPasswordModalInput] = useState("");
  const profilePasswordInputRef = useRef<HTMLInputElement | null>(null);
  const [editorTab, setEditorTab] = useState<ProfileEditorTabId>("general");
  const [editorSshConnectionMode, setEditorSshConnectionMode] =
    useState<TerminalSshConnectionMode>("direct");
  const [editorHasSavedPassword, setEditorHasSavedPassword] = useState(false);
  const [rowMenuProfileId, setRowMenuProfileId] = useState<string | null>(null);
  const rowMenuRef = useRef<HTMLDivElement | null>(null);
  const handledOpenProfileRequestRef = useRef<number | null>(null);
  const displayBuiltinProfiles = useMemo(
    () =>
      builtinProfiles.map((profile) =>
        withTerminalProfileDisplayName(profile, t)
      ),
    [builtinProfiles, t]
  );
  const defaultProfileSelectOptions = useMemo((): VoidSelectOption[] => {
    const rows: VoidSelectOption[] = [];
    if (settings.profiles.length > 0) {
      rows.push({
        disabled: true,
        label: (
          <span className="ref-uterm-settings-default-optgroup">
            {t("app.universalTerminalSettings.profiles.group.custom")}
          </span>
        ),
        value: "__void_optgroup_custom__",
      });
      for (const profile of settings.profiles) {
        rows.push({
          label:
            withTerminalProfileDisplayName(profile, t).name ||
            t("app.universalTerminalSettings.profiles.untitled"),
          value: profile.id,
        });
      }
    }
    if (displayBuiltinProfiles.length > 0) {
      rows.push({
        disabled: true,
        label: (
          <span className="ref-uterm-settings-default-optgroup">
            {t("app.universalTerminalSettings.profiles.group.builtin")}
          </span>
        ),
        value: "__void_optgroup_builtin__",
      });
      for (const profile of displayBuiltinProfiles) {
        rows.push({ label: profile.name, value: profile.id });
      }
    }
    if (!rows.length) {
      return [
        {
          disabled: true,
          label: t("app.universalTerminalSettings.profiles.untitled"),
          value: settings.defaultProfileId || DEFAULT_PROFILE_ID,
        },
      ];
    }
    return rows;
  }, [displayBuiltinProfiles, settings.defaultProfileId, settings.profiles, t]);
  const filteredCustomProfiles = useMemo(
    () => filterProfilesByQuery(settings.profiles, filter, t),
    [filter, settings.profiles, t]
  );
  const customProfileGroups = useMemo(
    () => groupProfilesByCustomGroup(filteredCustomProfiles, t),
    [filteredCustomProfiles, t]
  );
  const filteredBuiltinProfiles = useMemo(
    () => filterProfilesByQuery(displayBuiltinProfiles, filter, t),
    [displayBuiltinProfiles, filter, t]
  );
  const createDialogGroups = useMemo(
    () =>
      [
        {
          id: "builtin" as const,
          items: filterProfilesByQuery(displayBuiltinProfiles, createFilter, t),
          label: t("app.universalTerminalSettings.profiles.group.builtin"),
        },
        {
          id: "custom" as const,
          items: filterProfilesByQuery(settings.profiles, createFilter, t),
          label: t("app.universalTerminalSettings.profiles.group.custom"),
        },
      ].filter((group) => group.items.length > 0),
    [createFilter, displayBuiltinProfiles, settings.profiles, t]
  );
  const editorOpen = Boolean(editorDraft);
  const editorVisual = editorDraft
    ? getTerminalProfileVisual(editorDraft)
    : null;
  const sshIncomplete =
    editorDraft?.kind === "ssh" &&
    (!editorDraft.sshHost.trim() || !editorDraft.sshUser.trim());
  const canDeleteDraft =
    editorMode !== "defaults" && editorDraft
      ? settings.profiles.length > 1 &&
        editorDraft.id !== DEFAULT_PROFILE_ID &&
        settings.profiles.some((profile) => profile.id === editorDraft.id)
      : false;

  const loadPasswordState = useCallback(async (profileId: string) => {
    const shell = window.maiShell;
    if (!shell || !profileId) {
      setEditorHasSavedPassword(false);
      return;
    }
    const result = (await shell.invoke(
      "term:profilePasswordState",
      profileId
    )) as { ok?: boolean; hasPassword?: boolean };
    setEditorHasSavedPassword(Boolean(result?.ok && result.hasPassword));
  }, []);

  const closeProfilePasswordModal = useCallback(() => {
    setPasswordModal({ open: false });
    setPasswordModalInput("");
  }, []);

  const openProfilePasswordSetModal = useCallback(() => {
    if (!editorDraft?.id) {
      return;
    }
    setPasswordModalInput("");
    setPasswordModal({ mode: "set", open: true });
  }, [editorDraft?.id]);

  const openProfilePasswordClearModal = useCallback(() => {
    if (!editorDraft?.id) {
      return;
    }
    setPasswordModal({ mode: "clear", open: true });
  }, [editorDraft?.id]);

  const confirmProfilePasswordModal = useCallback(async () => {
    if (!passwordModal.open || !editorDraft?.id) {
      return;
    }
    const shell = window.maiShell;
    if (!shell) {
      closeProfilePasswordModal();
      return;
    }
    if (passwordModal.mode === "clear") {
      const result = (await shell.invoke(
        "term:profilePasswordClear",
        editorDraft.id
      )) as { ok?: boolean };
      if (result?.ok) {
        setEditorHasSavedPassword(false);
      }
      closeProfilePasswordModal();
      return;
    }
    const value = passwordModalInput.trim();
    if (!value) {
      return;
    }
    const result = (await shell.invoke(
      "term:profilePasswordSet",
      editorDraft.id,
      value
    )) as { ok?: boolean };
    if (result?.ok) {
      setEditorHasSavedPassword(true);
    }
    closeProfilePasswordModal();
  }, [
    closeProfilePasswordModal,
    editorDraft?.id,
    passwordModal,
    passwordModalInput,
  ]);

  const openProfileEditor = useCallback(
    (id: string) => {
      const source = settings.profiles.find((profile) => profile.id === id);
      if (!source) {
        return;
      }
      onSelectProfile(id);
      setCreateDialogOpen(false);
      setRowMenuProfileId(null);
      setEditorMode("edit");
      setDefaultsKind(null);
      setEditorTab("general");
      setEditorSshConnectionMode(inferSshConnectionMode(source));
      setEditorHasSavedPassword(false);
      setEditorDraft({ ...source });
      void loadPasswordState(id);
    },
    [loadPasswordState, onSelectProfile, settings.profiles]
  );

  const closeProfileEditor = useCallback(() => {
    closeProfilePasswordModal();
    if (
      (editorMode === "create" || editorMode === "defaults") &&
      editorDraft &&
      !settings.profiles.some((profile) => profile.id === editorDraft.id)
    ) {
      void window.maiShell?.invoke("term:profilePasswordClear", editorDraft.id);
    }
    setEditorDraft(null);
    setDefaultsKind(null);
    setEditorHasSavedPassword(false);
  }, [closeProfilePasswordModal, editorDraft, editorMode, settings.profiles]);

  const openTemplateEditor = useCallback(
    (profileId?: string) => {
      const source = profileId
        ? resolveTerminalProfile(settings.profiles, profileId, builtinProfiles)
        : null;
      const typeDefaults =
        source?.kind === "ssh"
          ? settings.profileTypeDefaults.ssh
          : source
            ? settings.profileTypeDefaults.local
            : undefined;
      const draft = source
        ? createProfileFromTemplate(
            settings.profiles,
            withTerminalProfileDisplayName(source, t),
            t,
            typeDefaults
          )
        : createEmptyProfileDraft(settings.profiles, "local", t);
      setCreateDialogOpen(false);
      setCreateFilter("");
      setRowMenuProfileId(null);
      setEditorMode("create");
      setDefaultsKind(null);
      setEditorTab("general");
      setEditorSshConnectionMode(inferSshConnectionMode(draft));
      setEditorHasSavedPassword(false);
      setEditorDraft(draft);
      void loadPasswordState(draft.id);
    },
    [
      builtinProfiles,
      loadPasswordState,
      settings.profileTypeDefaults,
      settings.profiles,
      t,
    ]
  );

  const openDefaultsEditor = useCallback(
    (kind: ProfileDefaultsKind) => {
      const profileId =
        kind === "local" ? "builtin:system-default" : "builtin:ssh-template";
      const source = resolveTerminalProfile(
        settings.profiles,
        profileId,
        builtinProfiles
      );
      if (!source) {
        return;
      }
      const withDisplay = withTerminalProfileDisplayName(source, t);
      const base = cloneTerminalProfile(settings.profiles, withDisplay);
      const saved =
        kind === "ssh"
          ? settings.profileTypeDefaults.ssh
          : settings.profileTypeDefaults.local;
      const merged = mergeTypeDefaultsIntoProfile(base, saved);
      setCreateDialogOpen(false);
      setCreateFilter("");
      setRowMenuProfileId(null);
      setEditorMode("defaults");
      setDefaultsKind(kind);
      setEditorTab("general");
      setEditorSshConnectionMode(inferSshConnectionMode(merged));
      setEditorHasSavedPassword(false);
      setEditorDraft(merged);
      void loadPasswordState(merged.id);
    },
    [
      builtinProfiles,
      loadPasswordState,
      settings.profileTypeDefaults,
      settings.profiles,
      t,
    ]
  );

  useEffect(() => {
    if (!openProfileRequest) {
      return;
    }
    if (handledOpenProfileRequestRef.current === openProfileRequest.nonce) {
      return;
    }
    handledOpenProfileRequestRef.current = openProfileRequest.nonce;
    setCreateDialogOpen(false);
    setRowMenuProfileId(null);
    if (isBuiltinTerminalProfileId(openProfileRequest.profileId)) {
      openTemplateEditor(openProfileRequest.profileId);
    } else {
      openProfileEditor(openProfileRequest.profileId);
    }
    setEditorTab(openProfileRequest.tab);
  }, [openProfileEditor, openProfileRequest, openTemplateEditor]);

  const openCreateDialog = useCallback(() => {
    setRowMenuProfileId(null);
    setEditorDraft(null);
    setCreateFilter("");
    setCreateDialogOpen(true);
  }, []);

  const patchEditorDraft = useCallback((partial: Partial<TerminalProfile>) => {
    setEditorDraft((current) =>
      current ? { ...current, ...partial } : current
    );
  }, []);

  const addLoginScript = useCallback(() => {
    setEditorDraft((current) =>
      current
        ? {
            ...current,
            loginScripts: [
              ...current.loginScripts,
              {
                expect: "",
                isRegex: false,
                optional: false,
                send: "",
              } satisfies TerminalLoginScript,
            ],
          }
        : current
    );
  }, []);

  const patchLoginScript = useCallback(
    (index: number, partial: Partial<TerminalLoginScript>) => {
      setEditorDraft((current) =>
        current
          ? {
              ...current,
              loginScripts: current.loginScripts.map((script, scriptIndex) =>
                scriptIndex === index ? { ...script, ...partial } : script
              ),
            }
          : current
      );
    },
    []
  );

  const removeLoginScript = useCallback((index: number) => {
    setEditorDraft((current) =>
      current
        ? {
            ...current,
            loginScripts: current.loginScripts.filter(
              (_, scriptIndex) => scriptIndex !== index
            ),
          }
        : current
    );
  }, []);

  const addForwardedPort = useCallback(() => {
    setEditorDraft((current) =>
      current
        ? {
            ...current,
            sshForwardedPorts: [
              ...current.sshForwardedPorts,
              {
                description: "",
                host: "127.0.0.1",
                id: `forward-${Date.now()}`,
                port: 3000,
                targetAddress: "127.0.0.1",
                targetPort: 3000,
                type: "local",
              } satisfies TerminalPortForward,
            ],
          }
        : current
    );
  }, []);

  const patchForwardedPort = useCallback(
    (index: number, partial: Partial<TerminalPortForward>) => {
      setEditorDraft((current) =>
        current
          ? {
              ...current,
              sshForwardedPorts: current.sshForwardedPorts.map(
                (forward, forwardIndex) =>
                  forwardIndex === index ? { ...forward, ...partial } : forward
              ),
            }
          : current
      );
    },
    []
  );

  const removeForwardedPort = useCallback((index: number) => {
    setEditorDraft((current) =>
      current
        ? {
            ...current,
            sshForwardedPorts: current.sshForwardedPorts.filter(
              (_, forwardIndex) => forwardIndex !== index
            ),
          }
        : current
    );
  }, []);

  const toggleAlgorithm = useCallback(
    (kind: keyof typeof TERMINAL_SSH_ALGORITHM_OPTIONS, algorithm: string) => {
      setEditorDraft((current) => {
        if (!current) {
          return current;
        }
        const active = current.sshAlgorithms[kind];
        const next = active.includes(algorithm)
          ? active.filter((item) => item !== algorithm)
          : [...active, algorithm];
        return {
          ...current,
          sshAlgorithms: {
            ...current.sshAlgorithms,
            [kind]: next,
          },
        };
      });
    },
    []
  );

  const pickPath = useCallback(
    async (opts: {
      kind: "file" | "directory";
      title: string;
      multi?: boolean;
      filters?: Array<{ name: string; extensions: string[] }>;
    }): Promise<string[]> => {
      const shell = window.maiShell;
      if (!shell) {
        return [];
      }
      const result = (await shell.invoke("term:pickPath", opts)) as {
        ok?: boolean;
        path?: string;
        paths?: string[];
      };
      if (!result?.ok) {
        return [];
      }
      return Array.isArray(result.paths)
        ? result.paths.filter(
            (item): item is string =>
              typeof item === "string" && item.trim().length > 0
          )
        : typeof result.path === "string" && result.path.trim()
          ? [result.path]
          : [];
    },
    []
  );

  const pickWorkingDirectory = useCallback(async () => {
    const [picked] = await pickPath({
      kind: "directory",
      title: t("app.universalTerminalSettings.profiles.pickWorkingDirectory"),
    });
    if (picked) {
      patchEditorDraft({ cwd: picked });
    }
  }, [patchEditorDraft, pickPath, t]);

  const pickShellExecutable = useCallback(async () => {
    const [picked] = await pickPath({
      kind: "file",
      title: t("app.universalTerminalSettings.profiles.pickExecutable"),
    });
    if (picked) {
      patchEditorDraft({ shell: picked });
    }
  }, [patchEditorDraft, pickPath, t]);

  const addPrivateKeys = useCallback(async () => {
    const picked = await pickPath({
      kind: "file",
      multi: true,
      title: t("app.universalTerminalSettings.profiles.pickPrivateKeys"),
    });
    if (!picked.length) {
      return;
    }
    setEditorDraft((current) =>
      current
        ? {
            ...current,
            sshIdentityFiles: Array.from(
              new Set([...getSshIdentityFiles(current), ...picked])
            ),
          }
        : current
    );
  }, [pickPath, t]);

  const removePrivateKey = useCallback((index: number) => {
    setEditorDraft((current) =>
      current
        ? {
            ...current,
            sshIdentityFiles: current.sshIdentityFiles.filter(
              (_, itemIndex) => itemIndex !== index
            ),
          }
        : current
    );
  }, []);

  const saveEditorProfile = useCallback(() => {
    if (!editorDraft) {
      return;
    }
    const nextProfile = applyProfileNameFallback(
      applySshConnectionMode(editorDraft, editorSshConnectionMode),
      t
    );
    if (editorMode === "defaults" && defaultsKind) {
      const patch = terminalProfileToTypeDefaultsPatch(nextProfile);
      onPatchSettings({
        profileTypeDefaults: {
          ...settings.profileTypeDefaults,
          [defaultsKind]: patch,
        },
      });
      setEditorDraft(null);
      setDefaultsKind(null);
      setEditorMode("edit");
      return;
    }
    const alreadyExists = settings.profiles.some(
      (profile) => profile.id === nextProfile.id
    );
    const nextProfiles = alreadyExists
      ? settings.profiles.map((profile) =>
          profile.id === nextProfile.id ? nextProfile : profile
        )
      : [...settings.profiles, nextProfile];
    onPatchSettings({
      defaultProfileId: settings.defaultProfileId,
      profiles: nextProfiles,
    });
    onSelectProfile(nextProfile.id);
    setEditorDraft(null);
    setDefaultsKind(null);
  }, [
    defaultsKind,
    editorDraft,
    editorMode,
    editorSshConnectionMode,
    onPatchSettings,
    onSelectProfile,
    settings.defaultProfileId,
    settings.profileTypeDefaults,
    settings.profiles,
    t,
  ]);

  const deleteEditorProfile = useCallback(() => {
    if (!editorDraft || !canDeleteDraft) {
      return;
    }
    const remaining = settings.profiles.filter(
      (profile) => profile.id !== editorDraft.id
    );
    if (!remaining.length) {
      return;
    }
    const nextDefaultProfileId =
      settings.defaultProfileId === editorDraft.id
        ? remaining[0].id
        : settings.defaultProfileId;
    onPatchSettings({
      defaultProfileId: nextDefaultProfileId,
      profiles: remaining,
    });
    void window.maiShell?.invoke("term:profilePasswordClear", editorDraft.id);
    onSelectProfile(remaining[0].id);
    setEditorDraft(null);
    setDefaultsKind(null);
    setEditorHasSavedPassword(false);
  }, [
    canDeleteDraft,
    editorDraft,
    onPatchSettings,
    onSelectProfile,
    settings.defaultProfileId,
    settings.profiles,
  ]);

  useEffect(() => {
    if (!rowMenuProfileId) {
      return;
    }
    const onMouseDown = (event: MouseEvent) => {
      if (rowMenuRef.current?.contains(event.target as Node)) {
        return;
      }
      setRowMenuProfileId(null);
    };
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, [rowMenuProfileId]);

  useEffect(() => {
    if (!editorOpen && !createDialogOpen && !passwordModal.open) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") {
        return;
      }
      if (passwordModal.open) {
        event.preventDefault();
        event.stopPropagation();
        closeProfilePasswordModal();
        return;
      }
      setCreateDialogOpen(false);
      setEditorDraft(null);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [
    closeProfilePasswordModal,
    createDialogOpen,
    editorOpen,
    passwordModal.open,
  ]);

  useEffect(() => {
    if (!passwordModal.open || passwordModal.mode !== "set") {
      return;
    }
    const id = window.requestAnimationFrame(() => {
      profilePasswordInputRef.current?.focus();
      profilePasswordInputRef.current?.select();
    });
    return () => window.cancelAnimationFrame(id);
  }, [passwordModal]);

  useEffect(() => {
    if (profilesSubtab !== "profiles") {
      setCreateDialogOpen(false);
    }
  }, [profilesSubtab]);

  useEffect(() => {
    setRowMenuProfileId(null);
  }, [filter, activeProfile.id]);

  useEffect(() => {
    if (!editorDraft) {
      return;
    }
    const availableTabs = new Set(
      getEditorTabsForProfile(editorDraft, t).map((tab) => tab.id)
    );
    if (!availableTabs.has(editorTab)) {
      setEditorTab("general");
    }
  }, [editorDraft, editorTab, t]);

  return (
    <div className="ref-uterm-settings-page">
      <div className="ref-uterm-settings-page-head">
        <div>
          <h2 className="ref-uterm-settings-page-title">
            {t("app.universalTerminalSettings.profilesPageTitle")}
          </h2>
          <p className="ref-uterm-settings-page-copy">
            {profilesSubtab === "profiles"
              ? t("app.universalTerminalSettings.profiles.lead")
              : t("app.universalTerminalSettings.profiles.advancedLead")}
          </p>
        </div>
      </div>

      <div
        aria-label={t("app.universalTerminalSettings.profilesPageTitle")}
        className="ref-uterm-settings-subtabs ref-uterm-settings-subtabs--profiles"
        role="tablist"
      >
        <SubtabButton
          active={profilesSubtab === "profiles"}
          label={t("app.universalTerminalSettings.profilesSubtab.profiles")}
          onClick={() => onChangeSubtab("profiles")}
        />
        <SubtabButton
          active={profilesSubtab === "advanced"}
          label={t("app.universalTerminalSettings.profilesSubtab.advanced")}
          onClick={() => onChangeSubtab("advanced")}
        />
      </div>

      {profilesSubtab === "profiles" ? (
        <>
          <div className="ref-uterm-settings-default-stack">
            <div className="ref-uterm-settings-default-label">
              {t("app.universalTerminalSettings.profiles.defaultProfileLabel")}
            </div>
            <div className="ref-uterm-settings-default-copy">
              {t("app.universalTerminalSettings.profiles.defaultProfileHint")}
            </div>
            <div className="ref-uterm-settings-default-picker">
              <VoidSelect
                ariaLabel={t(
                  "app.universalTerminalSettings.profiles.defaultProfileLabel"
                )}
                className="ref-uterm-settings-default-void-select"
                id="ref-uterm-settings-default-profile-select"
                onChange={(next) => onPatchSettings({ defaultProfileId: next })}
                options={defaultProfileSelectOptions}
                value={settings.defaultProfileId}
              />
            </div>
          </div>

          <div className="ref-uterm-settings-toolbar">
            <div className="ref-uterm-settings-toolbar-actions">
              <div className="ref-uterm-settings-search">
                <span aria-hidden className="ref-uterm-settings-search-ico">
                  <IconSearchSmall />
                </span>
                <input
                  className="ref-uterm-settings-input"
                  onChange={(event) => onFilterChange(event.target.value)}
                  placeholder={t(
                    "app.universalTerminalSettings.profiles.filter"
                  )}
                  type="search"
                  value={filter}
                />
              </div>
              <button
                className="ref-uterm-settings-primary-btn"
                onClick={openCreateDialog}
                type="button"
              >
                <span className="ref-uterm-settings-primary-btn-plus">+</span>
                <span>
                  {t("app.universalTerminalSettings.profiles.newButton")}
                </span>
              </button>
            </div>
          </div>

          <div className="ref-uterm-settings-profiles-workbench">
            <div className="ref-uterm-settings-profile-list-shell">
              {[
                ...customProfileGroups,
                {
                  id: "builtin",
                  items: filteredBuiltinProfiles,
                  label: t(
                    "app.universalTerminalSettings.profiles.group.builtin"
                  ),
                },
              ].map((group) => (
                <div
                  className={`ref-uterm-settings-profile-group ${collapsedGroups[group.id] ? "is-collapsed" : "is-expanded"}`}
                  key={group.id}
                >
                  <button
                    aria-expanded={!collapsedGroups[group.id]}
                    className="ref-uterm-settings-profile-group-head"
                    onClick={() => onToggleGroup(group.id)}
                    type="button"
                  >
                    <span
                      className={`ref-uterm-settings-profile-group-chevron ${collapsedGroups[group.id] ? "is-collapsed" : ""}`}
                    >
                      ▾
                    </span>
                    <span className="ref-uterm-settings-profile-group-label">
                      {group.label}
                    </span>
                    <span className="ref-uterm-settings-profile-group-count">
                      {group.items.length}
                    </span>
                  </button>
                  {collapsedGroups[group.id] ? null : group.items.length > 0 ? (
                    <div className="ref-uterm-settings-profile-group-body">
                      {group.items.map((profile) => {
                        const displayProfile = withTerminalProfileDisplayName(
                          profile,
                          t
                        );
                        const isBuiltin = isBuiltinTerminalProfileId(
                          profile.id
                        );
                        const isActive =
                          !isBuiltin && profile.id === activeProfile.id;
                        const visual = getTerminalProfileVisual(displayProfile);
                        const menuOpen = rowMenuProfileId === profile.id;
                        const canRemove =
                          !isBuiltin &&
                          settings.profiles.length > 1 &&
                          profile.id !== DEFAULT_PROFILE_ID;
                        return (
                          <div
                            className={`ref-uterm-settings-profile-list-item ${isActive ? "is-active" : ""} ${menuOpen ? "has-menu-open" : ""} ${isBuiltin ? "is-builtin" : ""}`}
                            key={profile.id}
                            onClick={() => {
                              if (!isBuiltin) {
                                openProfileEditor(profile.id);
                              }
                            }}
                            onKeyDown={(event) => {
                              if (isBuiltin) {
                                return;
                              }
                              if (event.key === "Enter" || event.key === " ") {
                                event.preventDefault();
                                openProfileEditor(profile.id);
                              }
                            }}
                            role={isBuiltin ? undefined : "button"}
                            tabIndex={isBuiltin ? undefined : 0}
                          >
                            <span
                              className={`ref-uterm-settings-profile-list-item-icon is-${visual.tone}`}
                            >
                              {visual.icon}
                            </span>
                            <div className="ref-uterm-settings-profile-list-item-main">
                              <span className="ref-uterm-settings-profile-list-item-title">
                                {displayProfile.name ||
                                  t(
                                    "app.universalTerminalSettings.profiles.untitled"
                                  )}
                              </span>
                              <span
                                className="ref-uterm-settings-profile-list-item-meta"
                                title={describeProfileTarget(displayProfile, t)}
                              >
                                {describeProfileTarget(displayProfile, t)}
                              </span>
                            </div>
                            <div className="ref-uterm-settings-profile-list-item-actions">
                              <button
                                aria-label={t(
                                  "app.universalTerminalSettings.profiles.open"
                                )}
                                className="ref-uterm-settings-profile-action-btn"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  onLaunchProfile(profile.id);
                                }}
                                title={t(
                                  "app.universalTerminalSettings.profiles.open"
                                )}
                                type="button"
                              >
                                <IconPlaySmall />
                              </button>
                              <div
                                className="ref-uterm-settings-profile-action-menu"
                                ref={menuOpen ? rowMenuRef : null}
                              >
                                <button
                                  aria-label={t(
                                    "app.universalTerminalSettings.profileActions"
                                  )}
                                  className={`ref-uterm-settings-profile-action-btn ${menuOpen ? "is-active" : ""}`}
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    setRowMenuProfileId((prev) =>
                                      prev === profile.id ? null : profile.id
                                    );
                                  }}
                                  title={t(
                                    "app.universalTerminalSettings.profileActions"
                                  )}
                                  type="button"
                                >
                                  <IconMoreVerticalSmall />
                                </button>
                                {menuOpen ? (
                                  <div
                                    className="ref-uterm-dropdown ref-uterm-settings-row-dropdown"
                                    role="menu"
                                  >
                                    <button
                                      className="ref-uterm-dropdown-item"
                                      onClick={(event) => {
                                        event.stopPropagation();
                                        setRowMenuProfileId(null);
                                        onLaunchProfile(profile.id);
                                      }}
                                      role="menuitem"
                                      type="button"
                                    >
                                      {t(
                                        "app.universalTerminalSettings.profiles.open"
                                      )}
                                    </button>
                                    <button
                                      className="ref-uterm-dropdown-item"
                                      onClick={(event) => {
                                        event.stopPropagation();
                                        setRowMenuProfileId(null);
                                        openTemplateEditor(profile.id);
                                      }}
                                      role="menuitem"
                                      type="button"
                                    >
                                      {t(
                                        "app.universalTerminalSettings.duplicateProfile"
                                      )}
                                    </button>
                                    {settings.defaultProfileId ===
                                    profile.id ? null : (
                                      <button
                                        className="ref-uterm-dropdown-item"
                                        onClick={(event) => {
                                          event.stopPropagation();
                                          setRowMenuProfileId(null);
                                          onPatchSettings({
                                            defaultProfileId: profile.id,
                                          });
                                        }}
                                        role="menuitem"
                                        type="button"
                                      >
                                        {t(
                                          "app.universalTerminalSettings.profiles.setDefault"
                                        )}
                                      </button>
                                    )}
                                    {isBuiltin ? null : (
                                      <button
                                        className="ref-uterm-dropdown-item"
                                        onClick={(event) => {
                                          event.stopPropagation();
                                          setRowMenuProfileId(null);
                                          openProfileEditor(profile.id);
                                        }}
                                        role="menuitem"
                                        type="button"
                                      >
                                        {t(
                                          "app.universalTerminalSettings.profiles.edit"
                                        )}
                                      </button>
                                    )}
                                    {isBuiltin ? null : (
                                      <button
                                        className="ref-uterm-dropdown-item ref-uterm-dropdown-item--danger"
                                        disabled={!canRemove}
                                        onClick={(event) => {
                                          event.stopPropagation();
                                          setRowMenuProfileId(null);
                                          if (!canRemove) {
                                            return;
                                          }
                                          const remaining =
                                            settings.profiles.filter(
                                              (item) => item.id !== profile.id
                                            );
                                          const nextDefaultProfileId =
                                            settings.defaultProfileId ===
                                            profile.id
                                              ? (remaining[0]?.id ??
                                                DEFAULT_PROFILE_ID)
                                              : settings.defaultProfileId;
                                          onPatchSettings({
                                            defaultProfileId:
                                              nextDefaultProfileId,
                                            profiles: remaining,
                                          });
                                          void window.maiShell?.invoke(
                                            "term:profilePasswordClear",
                                            profile.id
                                          );
                                          if (isActive) {
                                            setEditorDraft(null);
                                            onSelectProfile(
                                              remaining[0]?.id ??
                                                DEFAULT_PROFILE_ID
                                            );
                                          }
                                        }}
                                        role="menuitem"
                                        type="button"
                                      >
                                        {t(
                                          "app.universalTerminalSettings.profiles.remove"
                                        )}
                                      </button>
                                    )}
                                  </div>
                                ) : null}
                              </div>
                            </div>
                            <div className="ref-uterm-settings-profile-list-item-side">
                              {settings.defaultProfileId === profile.id ? (
                                <span className="ref-uterm-settings-badge ref-uterm-settings-badge--accent">
                                  {t(
                                    "app.universalTerminalSettings.profiles.defaultBadge"
                                  )}
                                </span>
                              ) : null}
                              {displayProfile.kind === "ssh" ? (
                                <span className="ref-uterm-settings-badge ref-uterm-settings-badge--ssh">
                                  {t(
                                    "app.universalTerminalSettings.profiles.kindBadge.ssh"
                                  )}
                                </span>
                              ) : null}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="ref-uterm-settings-empty-list">
                      {t("app.universalTerminalSettings.profiles.emptyGroup")}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </>
      ) : (
        <div className="ref-uterm-settings-advanced-page">
          <div className="ref-uterm-settings-advanced-page-inner">
            {settings.profiles.length > 0 ? (
              <>
                <div className="ref-uterm-settings-form-line">
                  <div className="ref-uterm-settings-form-line-header">
                    <div className="ref-uterm-settings-form-line-title">
                      {t(
                        "app.universalTerminalSettings.profiles.advancedRecentTitle"
                      )}
                    </div>
                    <div className="ref-uterm-settings-form-line-desc">
                      {t(
                        "app.universalTerminalSettings.profiles.advancedRecentDesc"
                      )}
                    </div>
                  </div>
                  <div className="ref-uterm-settings-form-line-control">
                    <input
                      className="ref-uterm-settings-input ref-uterm-settings-input--form-line"
                      max={50}
                      min={0}
                      onChange={(event) => {
                        const raw = Number(event.target.value);
                        const next = Number.isFinite(raw)
                          ? Math.min(50, Math.max(0, Math.floor(raw)))
                          : 0;
                        onPatchSettings({ profileSelectorRecentMax: next });
                      }}
                      step={1}
                      type="number"
                      value={settings.profileSelectorRecentMax}
                    />
                  </div>
                </div>
                <div className="ref-uterm-settings-form-line">
                  <div className="ref-uterm-settings-form-line-header">
                    <div className="ref-uterm-settings-form-line-title">
                      {t(
                        "app.universalTerminalSettings.profiles.advancedBuiltinTitle"
                      )}
                    </div>
                    <div className="ref-uterm-settings-form-line-desc">
                      {t(
                        "app.universalTerminalSettings.profiles.advancedBuiltinDesc"
                      )}
                    </div>
                  </div>
                  <div className="ref-uterm-settings-form-line-control ref-uterm-settings-form-line-control--toggle">
                    <ToggleSwitch
                      checked={settings.profileSelectorShowBuiltin}
                      onChange={(next) =>
                        onPatchSettings({ profileSelectorShowBuiltin: next })
                      }
                    />
                  </div>
                </div>
              </>
            ) : null}

            <div className="ref-uterm-settings-advanced-defaults-block">
              <div className="ref-uterm-settings-form-line-header ref-uterm-settings-form-line-header--block">
                <div className="ref-uterm-settings-form-line-title">
                  {t(
                    "app.universalTerminalSettings.profiles.advancedDefaultsTitle"
                  )}
                </div>
                <div className="ref-uterm-settings-form-line-desc">
                  {t(
                    "app.universalTerminalSettings.profiles.advancedDefaultsDesc"
                  )}
                </div>
              </div>
              <div
                className="ref-uterm-settings-advanced-defaults-list"
                role="list"
              >
                {(
                  [
                    {
                      id: "builtin:system-default" as const,
                      label: t(
                        "app.universalTerminalSettings.profiles.advancedDefaultRowLocal"
                      ),
                    },
                    {
                      id: "builtin:ssh-template" as const,
                      label: t(
                        "app.universalTerminalSettings.profiles.advancedDefaultRowSsh"
                      ),
                    },
                  ] as const
                ).map((row) => (
                  <button
                    className="ref-uterm-settings-advanced-defaults-row"
                    key={row.id}
                    onClick={() =>
                      openDefaultsEditor(
                        row.id === "builtin:ssh-template" ? "ssh" : "local"
                      )
                    }
                    role="listitem"
                    type="button"
                  >
                    <span className="ref-uterm-settings-advanced-defaults-row-label">
                      {row.label}
                    </span>
                    <span
                      aria-hidden
                      className="ref-uterm-settings-advanced-defaults-row-chevron"
                    >
                      ›
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="ref-uterm-settings-form-line ref-uterm-settings-form-line--footer">
              <div className="ref-uterm-settings-form-line-header">
                <div className="ref-uterm-settings-form-line-title">
                  {t("app.universalTerminalSettings.resetAll")}
                </div>
                <div className="ref-uterm-settings-form-line-desc">
                  {t(
                    "app.universalTerminalSettings.profiles.advancedResetDesc"
                  )}
                </div>
              </div>
              <div className="ref-uterm-settings-form-line-control">
                <button
                  className="ref-uterm-settings-danger-btn ref-uterm-settings-danger-btn--form-line"
                  onClick={() => onPatchSettings(defaultTerminalSettings())}
                  type="button"
                >
                  {t("app.universalTerminalSettings.resetAll")}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      <CreateProfileDialog
        createDialogGroups={createDialogGroups}
        createDialogOpen={createDialogOpen}
        createFilter={createFilter}
        openTemplateEditor={openTemplateEditor}
        setCreateDialogOpen={setCreateDialogOpen}
        setCreateFilter={setCreateFilter}
        t={t}
      />

      <ProfileEditorDrawer
        addForwardedPort={addForwardedPort}
        addLoginScript={addLoginScript}
        addPrivateKeys={addPrivateKeys}
        canDeleteDraft={canDeleteDraft}
        closeProfileEditor={closeProfileEditor}
        closeProfilePasswordModal={closeProfilePasswordModal}
        confirmProfilePasswordModal={confirmProfilePasswordModal}
        defaultsKind={defaultsKind}
        deleteEditorProfile={deleteEditorProfile}
        editorDraft={editorDraft}
        editorHasSavedPassword={editorHasSavedPassword}
        editorMode={editorMode}
        editorOpen={editorOpen}
        editorSshConnectionMode={editorSshConnectionMode}
        editorTab={editorTab}
        editorVisual={editorVisual}
        openProfilePasswordClearModal={openProfilePasswordClearModal}
        openProfilePasswordSetModal={openProfilePasswordSetModal}
        passwordModal={passwordModal}
        passwordModalInput={passwordModalInput}
        patchEditorDraft={patchEditorDraft}
        patchForwardedPort={patchForwardedPort}
        patchLoginScript={patchLoginScript}
        pickShellExecutable={pickShellExecutable}
        pickWorkingDirectory={pickWorkingDirectory}
        profilePasswordInputRef={profilePasswordInputRef}
        removeForwardedPort={removeForwardedPort}
        removeLoginScript={removeLoginScript}
        removePrivateKey={removePrivateKey}
        saveEditorProfile={saveEditorProfile}
        setEditorSshConnectionMode={setEditorSshConnectionMode}
        setEditorTab={setEditorTab}
        setPasswordModalInput={setPasswordModalInput}
        sshIncomplete={sshIncomplete}
        t={t}
        toggleAlgorithm={toggleAlgorithm}
      />
    </div>
  );
}

