import type React from "react";
import type { TFunction } from "../../i18n";
import {
  getSshIdentityFiles,
  TERMINAL_SSH_ALGORITHM_OPTIONS,
  type TerminalPortForward,
  type TerminalPortForwardType,
  type TerminalProfile,
  type TerminalSshAlgorithms,
  type TerminalSshAuthMode,
} from "../terminalSettings";
import { ColorSchemeList, Field, FieldStack, SettingsSection, ToggleField } from "./SettingsFormElements";
import { getEditorTabsForProfile, type getTerminalProfileVisual, renderSshAuthGlyph } from "./profilesUtils";
import type {
  ProfileDefaultsKind,
  ProfileEditorMode,
  ProfileEditorTabId,
  TerminalSshConnectionMode,
} from "./types";

export type ProfilePasswordModalState =
  | { open: false }
  | { open: true; mode: "set" | "clear" };

export interface ProfileEditorDrawerProps {
  addForwardedPort: () => void;
  addLoginScript: () => void;
  addPrivateKeys: () => void;
  canDeleteDraft: boolean;
  closeProfileEditor: () => void;
  closeProfilePasswordModal: () => void;
  confirmProfilePasswordModal: () => void;
  defaultsKind: ProfileDefaultsKind | null;
  deleteEditorProfile: () => void;
  editorDraft: TerminalProfile | null;
  editorHasSavedPassword: boolean;
  editorMode: ProfileEditorMode;
  editorOpen: boolean;
  editorSshConnectionMode: TerminalSshConnectionMode;
  editorTab: ProfileEditorTabId;
  editorVisual: ReturnType<typeof getTerminalProfileVisual> | null;
  openProfilePasswordClearModal: () => void;
  openProfilePasswordSetModal: () => void;
  passwordModal: ProfilePasswordModalState;
  passwordModalInput: string;
  patchEditorDraft: (partial: Partial<TerminalProfile>) => void;
  patchForwardedPort: (index: number, patch: Partial<TerminalPortForward>) => void;
  patchLoginScript: (index: number, patch: Partial<TerminalProfile["loginScripts"][number]>) => void;
  pickShellExecutable: () => void;
  pickWorkingDirectory: () => void;
  profilePasswordInputRef: React.RefObject<HTMLInputElement | null>;
  removeForwardedPort: (index: number) => void;
  removeLoginScript: (index: number) => void;
  removePrivateKey: (index: number) => void;
  saveEditorProfile: () => void;
  setEditorSshConnectionMode: React.Dispatch<React.SetStateAction<TerminalSshConnectionMode>>;
  setEditorTab: React.Dispatch<React.SetStateAction<ProfileEditorTabId>>;
  setPasswordModalInput: React.Dispatch<React.SetStateAction<string>>;
  sshIncomplete: boolean;
  t: TFunction;
  toggleAlgorithm: (kind: keyof TerminalSshAlgorithms, algorithm: string) => void;
}

export function ProfileEditorDrawer({
  addForwardedPort,
  addLoginScript,
  addPrivateKeys,
  canDeleteDraft,
  closeProfileEditor,
  closeProfilePasswordModal,
  confirmProfilePasswordModal,
  defaultsKind,
  deleteEditorProfile,
  editorDraft,
  editorHasSavedPassword,
  editorMode,
  editorOpen,
  editorSshConnectionMode,
  editorTab,
  editorVisual,
  openProfilePasswordClearModal,
  openProfilePasswordSetModal,
  passwordModal,
  passwordModalInput,
  patchEditorDraft,
  patchForwardedPort,
  patchLoginScript,
  pickShellExecutable,
  pickWorkingDirectory,
  profilePasswordInputRef,
  removeForwardedPort,
  removeLoginScript,
  removePrivateKey,
  saveEditorProfile,
  setEditorSshConnectionMode,
  setEditorTab,
  setPasswordModalInput,
  sshIncomplete,
  t,
  toggleAlgorithm,
}: ProfileEditorDrawerProps) {
  return (
    <>
      {editorOpen && editorDraft && editorVisual ? (
        <div className="ref-uterm-settings-drawer-layer" role="presentation">
          <button
            aria-label={t("app.universalTerminalSettings.closeEditor")}
            className="ref-uterm-settings-drawer-backdrop"
            onClick={closeProfileEditor}
            type="button"
          />
          <div
            aria-label={
              editorMode === "defaults" && defaultsKind
                ? defaultsKind === "ssh"
                  ? t(
                      "app.universalTerminalSettings.profiles.defaultsEditorTitleSsh"
                    )
                  : t(
                      "app.universalTerminalSettings.profiles.defaultsEditorTitleLocal"
                    )
                : editorMode === "create"
                  ? t("app.universalTerminalSettings.profiles.editorTitleNew")
                  : editorDraft.name ||
                    t("app.universalTerminalSettings.profiles.untitled")
            }
            aria-modal="true"
            className="ref-uterm-settings-profile-modal"
            role="dialog"
          >
            <div className="ref-uterm-settings-profile-modal-shell">
              <div className="ref-uterm-settings-profile-editor-head">
                <div className="ref-uterm-settings-profile-editor-heading">
                  <div>
                    <div className="ref-uterm-settings-profile-editor-title">
                      {editorMode === "defaults" && defaultsKind
                        ? defaultsKind === "ssh"
                          ? t(
                              "app.universalTerminalSettings.profiles.defaultsEditorTitleSsh"
                            )
                          : t(
                              "app.universalTerminalSettings.profiles.defaultsEditorTitleLocal"
                            )
                        : editorMode === "create"
                          ? t(
                              "app.universalTerminalSettings.profiles.editorTitleNew"
                            )
                          : editorDraft.name ||
                            t(
                              "app.universalTerminalSettings.profiles.untitled"
                            )}
                    </div>
                  </div>
                </div>
              </div>

              <div className="ref-uterm-settings-profile-modal-body">
                <div className="ref-uterm-settings-profile-modal-sidebar">
                  <div className="ref-uterm-settings-profile-side-form">
                    <FieldStack
                      label={t("app.universalTerminalSettings.profiles.name")}
                    >
                      <input
                        autoFocus
                        className="ref-uterm-settings-input"
                        onChange={(event) =>
                          patchEditorDraft({ name: event.target.value })
                        }
                        type="text"
                        value={editorDraft.name}
                      />
                    </FieldStack>

                    <FieldStack
                      label={t(
                        "app.universalTerminalSettings.profiles.groupLabel"
                      )}
                    >
                      <input
                        className="ref-uterm-settings-input"
                        onChange={(event) =>
                          patchEditorDraft({ group: event.target.value })
                        }
                        placeholder={t(
                          "app.universalTerminalSettings.profiles.groupPlaceholder"
                        )}
                        type="text"
                        value={editorDraft.group}
                      />
                    </FieldStack>

                    <FieldStack
                      label={t(
                        "app.universalTerminalSettings.profiles.iconLabel"
                      )}
                    >
                      <div className="ref-uterm-settings-input-action">
                        <input
                          className="ref-uterm-settings-input"
                          onChange={(event) =>
                            patchEditorDraft({ icon: event.target.value })
                          }
                          placeholder={t(
                            "app.universalTerminalSettings.profiles.iconPlaceholder"
                          )}
                          type="text"
                          value={editorDraft.icon}
                        />
                        <div
                          aria-hidden
                          className="ref-uterm-settings-icon-preview"
                        >
                          {editorVisual.icon}
                        </div>
                      </div>
                    </FieldStack>

                    <FieldStack
                      label={t(
                        "app.universalTerminalSettings.profiles.colorLabel"
                      )}
                    >
                      <input
                        className="ref-uterm-settings-input"
                        onChange={(event) =>
                          patchEditorDraft({ color: event.target.value })
                        }
                        placeholder="#000000"
                        type="text"
                        value={editorDraft.color}
                      />
                    </FieldStack>

                    <ToggleField
                      checked={editorDraft.disableDynamicTitle}
                      hint={t(
                        "app.universalTerminalSettings.profiles.disableDynamicTitleHint"
                      )}
                      label={t(
                        "app.universalTerminalSettings.profiles.disableDynamicTitle"
                      )}
                      onChange={(next) =>
                        patchEditorDraft({ disableDynamicTitle: next })
                      }
                    />

                    <FieldStack
                      hint={t(
                        "app.universalTerminalSettings.profiles.sessionEndBehaviorHint"
                      )}
                      label={t(
                        "app.universalTerminalSettings.profiles.sessionEndBehavior"
                      )}
                    >
                      <select
                        className="ref-uterm-settings-select"
                        onChange={(event) =>
                          patchEditorDraft({
                            behaviorOnSessionEnd: event.target
                              .value as TerminalProfile["behaviorOnSessionEnd"],
                          })
                        }
                        value={editorDraft.behaviorOnSessionEnd}
                      >
                        <option value="auto">
                          {t(
                            "app.universalTerminalSettings.profiles.sessionEnd.auto"
                          )}
                        </option>
                        <option value="keep">
                          {t(
                            "app.universalTerminalSettings.profiles.sessionEnd.keep"
                          )}
                        </option>
                        <option value="reconnect">
                          {t(
                            "app.universalTerminalSettings.profiles.sessionEnd.reconnect"
                          )}
                        </option>
                        <option value="close">
                          {t(
                            "app.universalTerminalSettings.profiles.sessionEnd.close"
                          )}
                        </option>
                      </select>
                    </FieldStack>

                    {editorDraft.kind === "ssh" ? (
                      <ToggleField
                        checked={editorDraft.clearServiceMessagesOnConnect}
                        label={t(
                          "app.universalTerminalSettings.profiles.clearOnConnect"
                        )}
                        onChange={(next) =>
                          patchEditorDraft({
                            clearServiceMessagesOnConnect: next,
                          })
                        }
                      />
                    ) : null}
                  </div>

                  {sshIncomplete ? (
                    <div className="ref-uterm-settings-callout">
                      {t(
                        "app.universalTerminalSettings.profiles.sshIncomplete"
                      )}
                    </div>
                  ) : null}
                </div>

                <div className="ref-uterm-settings-profile-modal-main">
                  <div
                    aria-label={t(
                      "app.universalTerminalSettings.profiles.editorTabsLabel"
                    )}
                    className="ref-uterm-settings-editor-tabs"
                    role="tablist"
                  >
                    {getEditorTabsForProfile(editorDraft, t).map((tab) => (
                      <button
                        aria-selected={editorTab === tab.id}
                        className={`ref-uterm-settings-editor-tab ${editorTab === tab.id ? "is-active" : ""}`}
                        key={tab.id}
                        onClick={() => setEditorTab(tab.id)}
                        role="tab"
                        type="button"
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                  {editorDraft.kind === "ssh" ? (
                    <>
                      {editorTab === "general" ? (
                        <div className="ref-uterm-settings-modal-page">
                          <div className="ref-uterm-settings-ssh-grid">
                            <FieldStack
                              label={t(
                                "app.universalTerminalSettings.profiles.connectionMode"
                              )}
                            >
                              <select
                                className="ref-uterm-settings-select"
                                onChange={(event) =>
                                  setEditorSshConnectionMode(
                                    event.target
                                      .value as TerminalSshConnectionMode
                                  )
                                }
                                value={editorSshConnectionMode}
                              >
                                <option value="direct">
                                  {t(
                                    "app.universalTerminalSettings.profiles.connection.direct"
                                  )}
                                </option>
                                <option value="proxyCommand">
                                  {t(
                                    "app.universalTerminalSettings.profiles.connection.proxyCommand"
                                  )}
                                </option>
                                <option value="jumpHost">
                                  {t(
                                    "app.universalTerminalSettings.profiles.connection.jumpHost"
                                  )}
                                </option>
                              </select>
                            </FieldStack>

                            {editorSshConnectionMode === "proxyCommand" ? (
                              <FieldStack
                                label={t(
                                  "app.universalTerminalSettings.profiles.sshProxyCommand"
                                )}
                              >
                                <input
                                  className="ref-uterm-settings-input"
                                  onChange={(event) =>
                                    patchEditorDraft({
                                      sshProxyCommand: event.target.value,
                                    })
                                  }
                                  placeholder={t(
                                    "app.universalTerminalSettings.profiles.sshProxyCommandPlaceholder"
                                  )}
                                  type="text"
                                  value={editorDraft.sshProxyCommand}
                                />
                              </FieldStack>
                            ) : (
                              <FieldStack
                                label={t(
                                  "app.universalTerminalSettings.profiles.sshHost"
                                )}
                              >
                                <input
                                  className="ref-uterm-settings-input"
                                  onChange={(event) =>
                                    patchEditorDraft({
                                      sshHost: event.target.value,
                                    })
                                  }
                                  placeholder="192.168.1.201"
                                  type="text"
                                  value={editorDraft.sshHost}
                                />
                              </FieldStack>
                            )}

                            <FieldStack
                              label={t(
                                "app.universalTerminalSettings.profiles.sshPort"
                              )}
                            >
                              <input
                                className="ref-uterm-settings-input"
                                max={65_535}
                                min={1}
                                onChange={(event) =>
                                  patchEditorDraft({
                                    sshPort: Math.max(
                                      1,
                                      Math.min(
                                        65_535,
                                        Math.floor(
                                          Number(event.target.value) || 22
                                        )
                                      )
                                    ),
                                  })
                                }
                                type="number"
                                value={editorDraft.sshPort}
                              />
                            </FieldStack>
                          </div>

                          {editorSshConnectionMode === "jumpHost" ? (
                            <FieldStack
                              label={t(
                                "app.universalTerminalSettings.profiles.sshJumpHost"
                              )}
                            >
                              <input
                                className="ref-uterm-settings-input"
                                onChange={(event) =>
                                  patchEditorDraft({
                                    sshJumpHost: event.target.value,
                                  })
                                }
                                placeholder={t(
                                  "app.universalTerminalSettings.profiles.sshJumpHostPlaceholder"
                                )}
                                type="text"
                                value={editorDraft.sshJumpHost}
                              />
                            </FieldStack>
                          ) : null}

                          <FieldStack
                            label={t(
                              "app.universalTerminalSettings.profiles.sshUser"
                            )}
                          >
                            <input
                              className="ref-uterm-settings-input"
                              onChange={(event) =>
                                patchEditorDraft({
                                  sshUser: event.target.value,
                                })
                              }
                              placeholder="licl"
                              type="text"
                              value={editorDraft.sshUser}
                            />
                          </FieldStack>

                          <FieldStack
                            label={t(
                              "app.universalTerminalSettings.profiles.sshAuthMode"
                            )}
                          >
                            <div className="ref-uterm-settings-authbar">
                              {(
                                [
                                  "auto",
                                  "password",
                                  "publicKey",
                                  "agent",
                                  "keyboardInteractive",
                                ] as TerminalSshAuthMode[]
                              ).map((mode) => (
                                <button
                                  className={`ref-uterm-settings-authbar-item ${editorDraft.sshAuthMode === mode ? "is-active" : ""}`}
                                  key={mode}
                                  onClick={() =>
                                    patchEditorDraft({ sshAuthMode: mode })
                                  }
                                  type="button"
                                >
                                  <span
                                    aria-hidden
                                    className="ref-uterm-settings-authbar-icon"
                                  >
                                    {renderSshAuthGlyph(mode)}
                                  </span>
                                  <span>
                                    {t(
                                      `app.universalTerminalSettings.profiles.sshAuth.${mode}`
                                    )}
                                  </span>
                                </button>
                              ))}
                            </div>
                          </FieldStack>

                          {editorDraft.sshAuthMode === "password" ? (
                            <div className="ref-uterm-settings-password-row">
                              <div>
                                <div className="ref-uterm-settings-profile-meta-label">
                                  {t(
                                    "app.universalTerminalSettings.profiles.passwordLabel"
                                  )}
                                </div>
                                <div className="ref-uterm-settings-hint">
                                  {t(
                                    "app.universalTerminalSettings.profiles.passwordHint"
                                  )}
                                </div>
                              </div>
                              <button
                                className={
                                  editorHasSavedPassword
                                    ? "ref-uterm-settings-danger-btn"
                                    : "ref-uterm-settings-success-btn"
                                }
                                onClick={() =>
                                  void (editorHasSavedPassword
                                    ? openProfilePasswordClearModal()
                                    : openProfilePasswordSetModal())
                                }
                                type="button"
                              >
                                {editorHasSavedPassword
                                  ? t(
                                      "app.universalTerminalSettings.profiles.forgetPassword"
                                    )
                                  : t(
                                      "app.universalTerminalSettings.profiles.setPassword"
                                    )}
                              </button>
                            </div>
                          ) : null}

                          <FieldStack
                            label={t(
                              "app.universalTerminalSettings.profiles.sshPrivateKeys"
                            )}
                          >
                            <div className="ref-uterm-settings-stack-control">
                              <div className="ref-uterm-settings-pathlist">
                                {getSshIdentityFiles(editorDraft).length > 0 ? (
                                  getSshIdentityFiles(editorDraft).map(
                                    (item, index) => (
                                      <div
                                        className="ref-uterm-settings-pathlist-item"
                                        key={`${item}:${index}`}
                                      >
                                        <span
                                          className="ref-uterm-settings-pathlist-text"
                                          title={item}
                                        >
                                          {item}
                                        </span>
                                        <button
                                          className="ref-uterm-settings-pathlist-remove"
                                          onClick={() =>
                                            removePrivateKey(index)
                                          }
                                          type="button"
                                        >
                                          {t(
                                            "app.universalTerminalSettings.profiles.removeKey"
                                          )}
                                        </button>
                                      </div>
                                    )
                                  )
                                ) : (
                                  <div className="ref-uterm-settings-pathlist-empty">
                                    {t(
                                      "app.universalTerminalSettings.profiles.sshPrivateKeysEmpty"
                                    )}
                                  </div>
                                )}
                              </div>
                              <button
                                className="ref-uterm-settings-secondary-btn"
                                onClick={() => void addPrivateKeys()}
                                type="button"
                              >
                                {t(
                                  "app.universalTerminalSettings.profiles.pickPrivateKeys"
                                )}
                              </button>
                            </div>
                          </FieldStack>
                        </div>
                      ) : null}

                      {editorTab === "advanced" ? (
                        <SettingsSection
                          title={t(
                            "app.universalTerminalSettings.profiles.editorAdvancedTitle"
                          )}
                        >
                          <div className="ref-uterm-settings-form">
                            <Field
                              label={t(
                                "app.universalTerminalSettings.profiles.sshExtraArgs"
                              )}
                            >
                              <input
                                className="ref-uterm-settings-input"
                                onChange={(event) =>
                                  patchEditorDraft({
                                    sshExtraArgs: event.target.value,
                                  })
                                }
                                placeholder={t(
                                  "app.universalTerminalSettings.profiles.sshExtraArgsPlaceholder"
                                )}
                                type="text"
                                value={editorDraft.sshExtraArgs}
                              />
                            </Field>
                            <Field
                              label={t(
                                "app.universalTerminalSettings.profiles.sshRemoteCommand"
                              )}
                            >
                              <input
                                className="ref-uterm-settings-input"
                                onChange={(event) =>
                                  patchEditorDraft({
                                    sshRemoteCommand: event.target.value,
                                  })
                                }
                                placeholder={t(
                                  "app.universalTerminalSettings.profiles.sshRemoteCommandPlaceholder"
                                )}
                                type="text"
                                value={editorDraft.sshRemoteCommand}
                              />
                            </Field>
                            <Field
                              label={t(
                                "app.universalTerminalSettings.profiles.cwd"
                              )}
                            >
                              <div className="ref-uterm-settings-input-action">
                                <input
                                  className="ref-uterm-settings-input"
                                  onChange={(event) =>
                                    patchEditorDraft({
                                      cwd: event.target.value,
                                    })
                                  }
                                  placeholder={t(
                                    "app.universalTerminalSettings.profiles.cwdPlaceholder"
                                  )}
                                  type="text"
                                  value={editorDraft.cwd}
                                />
                                <button
                                  className="ref-uterm-settings-secondary-btn ref-uterm-settings-secondary-btn--compact"
                                  onClick={() => void pickWorkingDirectory()}
                                  type="button"
                                >
                                  {t(
                                    "app.universalTerminalSettings.profiles.browse"
                                  )}
                                </button>
                              </div>
                            </Field>
                            <Field
                              label={t(
                                "app.universalTerminalSettings.profiles.sshKeepAliveInterval"
                              )}
                            >
                              <input
                                className="ref-uterm-settings-input ref-uterm-settings-input--narrow"
                                max={86_400}
                                min={0}
                                onChange={(event) =>
                                  patchEditorDraft({
                                    sshKeepAliveInterval: Math.max(
                                      0,
                                      Math.floor(
                                        Number(event.target.value) || 0
                                      )
                                    ),
                                  })
                                }
                                type="number"
                                value={editorDraft.sshKeepAliveInterval}
                              />
                            </Field>
                            <Field
                              label={t(
                                "app.universalTerminalSettings.profiles.sshKeepAliveCountMax"
                              )}
                            >
                              <input
                                className="ref-uterm-settings-input ref-uterm-settings-input--narrow"
                                max={20}
                                min={1}
                                onChange={(event) =>
                                  patchEditorDraft({
                                    sshKeepAliveCountMax: Math.max(
                                      1,
                                      Math.floor(
                                        Number(event.target.value) || 3
                                      )
                                    ),
                                  })
                                }
                                type="number"
                                value={editorDraft.sshKeepAliveCountMax}
                              />
                            </Field>
                          </div>
                        </SettingsSection>
                      ) : null}

                      {editorTab === "ports" ? (
                        <SettingsSection
                          title={t(
                            "app.universalTerminalSettings.profiles.tab.ports"
                          )}
                        >
                          <div className="ref-uterm-settings-stack-control">
                            {editorDraft.sshForwardedPorts.map(
                              (forward, index) => (
                                <div
                                  className="ref-uterm-settings-port-card"
                                  key={forward.id}
                                >
                                  <div className="ref-uterm-settings-port-grid">
                                    <FieldStack
                                      label={t(
                                        "app.universalTerminalSettings.profiles.forward.type"
                                      )}
                                    >
                                      <select
                                        className="ref-uterm-settings-select"
                                        onChange={(event) =>
                                          patchForwardedPort(index, {
                                            type: event.target
                                              .value as TerminalPortForwardType,
                                          })
                                        }
                                        value={forward.type}
                                      >
                                        <option value="local">
                                          {t(
                                            "app.universalTerminalSettings.profiles.forward.local"
                                          )}
                                        </option>
                                        <option value="remote">
                                          {t(
                                            "app.universalTerminalSettings.profiles.forward.remote"
                                          )}
                                        </option>
                                        <option value="dynamic">
                                          {t(
                                            "app.universalTerminalSettings.profiles.forward.dynamic"
                                          )}
                                        </option>
                                      </select>
                                    </FieldStack>
                                    <FieldStack
                                      label={t(
                                        "app.universalTerminalSettings.profiles.forward.host"
                                      )}
                                    >
                                      <input
                                        className="ref-uterm-settings-input"
                                        onChange={(event) =>
                                          patchForwardedPort(index, {
                                            host: event.target.value,
                                          })
                                        }
                                        type="text"
                                        value={forward.host}
                                      />
                                    </FieldStack>
                                    <FieldStack
                                      label={t(
                                        "app.universalTerminalSettings.profiles.forward.port"
                                      )}
                                    >
                                      <input
                                        className="ref-uterm-settings-input"
                                        max={65_535}
                                        min={0}
                                        onChange={(event) =>
                                          patchForwardedPort(index, {
                                            port: Math.max(
                                              0,
                                              Math.min(
                                                65_535,
                                                Math.floor(
                                                  Number(event.target.value) ||
                                                    0
                                                )
                                              )
                                            ),
                                          })
                                        }
                                        type="number"
                                        value={forward.port}
                                      />
                                    </FieldStack>
                                  </div>
                                  {forward.type === "dynamic" ? null : (
                                    <div className="ref-uterm-settings-port-grid ref-uterm-settings-port-grid--target">
                                      <FieldStack
                                        label={t(
                                          "app.universalTerminalSettings.profiles.forward.targetAddress"
                                        )}
                                      >
                                        <input
                                          className="ref-uterm-settings-input"
                                          onChange={(event) =>
                                            patchForwardedPort(index, {
                                              targetAddress: event.target.value,
                                            })
                                          }
                                          type="text"
                                          value={forward.targetAddress}
                                        />
                                      </FieldStack>
                                      <FieldStack
                                        label={t(
                                          "app.universalTerminalSettings.profiles.forward.targetPort"
                                        )}
                                      >
                                        <input
                                          className="ref-uterm-settings-input"
                                          max={65_535}
                                          min={0}
                                          onChange={(event) =>
                                            patchForwardedPort(index, {
                                              targetPort: Math.max(
                                                0,
                                                Math.min(
                                                  65_535,
                                                  Math.floor(
                                                    Number(
                                                      event.target.value
                                                    ) || 0
                                                  )
                                                )
                                              ),
                                            })
                                          }
                                          type="number"
                                          value={forward.targetPort}
                                        />
                                      </FieldStack>
                                    </div>
                                  )}
                                  <div className="ref-uterm-settings-port-actions">
                                    <button
                                      className="ref-uterm-settings-danger-btn"
                                      onClick={() => removeForwardedPort(index)}
                                      type="button"
                                    >
                                      {t(
                                        "app.universalTerminalSettings.profiles.forward.remove"
                                      )}
                                    </button>
                                  </div>
                                </div>
                              )
                            )}
                            <button
                              className="ref-uterm-settings-secondary-btn"
                              onClick={addForwardedPort}
                              type="button"
                            >
                              {t(
                                "app.universalTerminalSettings.profiles.forward.add"
                              )}
                            </button>
                          </div>
                        </SettingsSection>
                      ) : null}
                      {editorTab === "ciphers" ? (
                        <SettingsSection
                          title={t(
                            "app.universalTerminalSettings.profiles.tab.ciphers"
                          )}
                        >
                          <div className="ref-uterm-settings-algorithm-sections">
                            {(
                              Object.entries(
                                TERMINAL_SSH_ALGORITHM_OPTIONS
                              ) as Array<
                                [
                                  keyof typeof TERMINAL_SSH_ALGORITHM_OPTIONS,
                                  string[],
                                ]
                              >
                            ).map(([kind, options]) => (
                              <div
                                className="ref-uterm-settings-algorithm-group"
                                key={kind}
                              >
                                <div className="ref-uterm-settings-profile-meta-label">
                                  {t(
                                    `app.universalTerminalSettings.profiles.algorithms.${kind}`
                                  )}
                                </div>
                                <div className="ref-uterm-settings-checkbox-grid">
                                  {options.map((algorithm) => (
                                    <label
                                      className="ref-uterm-settings-checkbox"
                                      key={algorithm}
                                    >
                                      <input
                                        checked={editorDraft.sshAlgorithms[
                                          kind
                                        ].includes(algorithm)}
                                        onChange={() =>
                                          toggleAlgorithm(kind, algorithm)
                                        }
                                        type="checkbox"
                                      />
                                      <span>{algorithm}</span>
                                    </label>
                                  ))}
                                </div>
                              </div>
                            ))}
                          </div>
                        </SettingsSection>
                      ) : null}
                      {editorTab === "colors" ? (
                        <SettingsSection
                          title={t(
                            "app.universalTerminalSettings.profiles.tab.colors"
                          )}
                        >
                          <ColorSchemeList
                            onSelect={(colorSchemeId) =>
                              patchEditorDraft({
                                terminalColorSchemeId: colorSchemeId,
                              })
                            }
                            selectedId={editorDraft.terminalColorSchemeId}
                          />
                        </SettingsSection>
                      ) : null}
                      {editorTab === "loginScripts" ? (
                        <SettingsSection
                          title={t(
                            "app.universalTerminalSettings.profiles.tab.loginScripts"
                          )}
                        >
                          <div className="ref-uterm-settings-stack-control">
                            {editorDraft.loginScripts.map((script, index) => (
                              <div
                                className="ref-uterm-settings-script-row"
                                key={`${script.expect}:${index}`}
                              >
                                <input
                                  className="ref-uterm-settings-input"
                                  onChange={(event) =>
                                    patchLoginScript(index, {
                                      expect: event.target.value,
                                    })
                                  }
                                  placeholder={t(
                                    "app.universalTerminalSettings.profiles.login.expect"
                                  )}
                                  type="text"
                                  value={script.expect}
                                />
                                <input
                                  className="ref-uterm-settings-input"
                                  onChange={(event) =>
                                    patchLoginScript(index, {
                                      send: event.target.value,
                                    })
                                  }
                                  placeholder={t(
                                    "app.universalTerminalSettings.profiles.login.send"
                                  )}
                                  type="text"
                                  value={script.send}
                                />
                                <div className="ref-uterm-settings-script-options">
                                  <label className="ref-uterm-settings-checkbox">
                                    <input
                                      checked={script.isRegex}
                                      onChange={(event) =>
                                        patchLoginScript(index, {
                                          isRegex: event.target.checked,
                                        })
                                      }
                                      type="checkbox"
                                    />
                                    <span>
                                      {t(
                                        "app.universalTerminalSettings.profiles.login.regex"
                                      )}
                                    </span>
                                  </label>
                                  <label className="ref-uterm-settings-checkbox">
                                    <input
                                      checked={script.optional}
                                      onChange={(event) =>
                                        patchLoginScript(index, {
                                          optional: event.target.checked,
                                        })
                                      }
                                      type="checkbox"
                                    />
                                    <span>
                                      {t(
                                        "app.universalTerminalSettings.profiles.login.optional"
                                      )}
                                    </span>
                                  </label>
                                  <button
                                    className="ref-uterm-settings-danger-btn"
                                    onClick={() => removeLoginScript(index)}
                                    type="button"
                                  >
                                    {t(
                                      "app.universalTerminalSettings.profiles.login.remove"
                                    )}
                                  </button>
                                </div>
                              </div>
                            ))}
                            <button
                              className="ref-uterm-settings-secondary-btn"
                              onClick={addLoginScript}
                              type="button"
                            >
                              {t(
                                "app.universalTerminalSettings.profiles.login.add"
                              )}
                            </button>
                          </div>
                        </SettingsSection>
                      ) : null}
                      {editorTab === "input" ? (
                        <SettingsSection
                          title={t(
                            "app.universalTerminalSettings.profiles.tab.input"
                          )}
                        >
                          <div className="ref-uterm-settings-form">
                            <Field
                              label={t(
                                "app.universalTerminalSettings.profiles.inputBackspace"
                              )}
                            >
                              <select
                                className="ref-uterm-settings-select"
                                onChange={(event) =>
                                  patchEditorDraft({
                                    inputBackspace: event.target
                                      .value as TerminalProfile["inputBackspace"],
                                  })
                                }
                                value={editorDraft.inputBackspace}
                              >
                                <option value="backspace">
                                  {t(
                                    "app.universalTerminalSettings.profiles.backspace.backspace"
                                  )}
                                </option>
                                <option value="ctrl-h">
                                  {t(
                                    "app.universalTerminalSettings.profiles.backspace.ctrl-h"
                                  )}
                                </option>
                                <option value="ctrl-?">
                                  {t(
                                    "app.universalTerminalSettings.profiles.backspace.ctrl-?"
                                  )}
                                </option>
                                <option value="delete">
                                  {t(
                                    "app.universalTerminalSettings.profiles.backspace.delete"
                                  )}
                                </option>
                              </select>
                            </Field>
                          </div>
                        </SettingsSection>
                      ) : null}
                    </>
                  ) : (
                    <>
                      {editorTab === "general" ? (
                        <SettingsSection
                          title={t(
                            "app.universalTerminalSettings.profiles.editorGeneralTitle"
                          )}
                        >
                          <div className="ref-uterm-settings-form">
                            <Field
                              label={t(
                                "app.universalTerminalSettings.profiles.shell"
                              )}
                            >
                              <div className="ref-uterm-settings-input-action">
                                <input
                                  className="ref-uterm-settings-input"
                                  onChange={(event) =>
                                    patchEditorDraft({
                                      shell: event.target.value,
                                    })
                                  }
                                  placeholder={t(
                                    "app.universalTerminalSettings.profiles.shellPlaceholder"
                                  )}
                                  type="text"
                                  value={editorDraft.shell}
                                />
                                <button
                                  className="ref-uterm-settings-secondary-btn ref-uterm-settings-secondary-btn--compact"
                                  onClick={() => void pickShellExecutable()}
                                  type="button"
                                >
                                  {t(
                                    "app.universalTerminalSettings.profiles.browse"
                                  )}
                                </button>
                              </div>
                            </Field>
                            <Field
                              label={t(
                                "app.universalTerminalSettings.profiles.args"
                              )}
                            >
                              <input
                                className="ref-uterm-settings-input"
                                onChange={(event) =>
                                  patchEditorDraft({ args: event.target.value })
                                }
                                placeholder={t(
                                  "app.universalTerminalSettings.profiles.argsPlaceholder"
                                )}
                                type="text"
                                value={editorDraft.args}
                              />
                            </Field>
                            <Field
                              label={t(
                                "app.universalTerminalSettings.profiles.cwd"
                              )}
                            >
                              <div className="ref-uterm-settings-input-action">
                                <input
                                  className="ref-uterm-settings-input"
                                  onChange={(event) =>
                                    patchEditorDraft({
                                      cwd: event.target.value,
                                    })
                                  }
                                  placeholder={t(
                                    "app.universalTerminalSettings.profiles.cwdPlaceholder"
                                  )}
                                  type="text"
                                  value={editorDraft.cwd}
                                />
                                <button
                                  className="ref-uterm-settings-secondary-btn ref-uterm-settings-secondary-btn--compact"
                                  onClick={() => void pickWorkingDirectory()}
                                  type="button"
                                >
                                  {t(
                                    "app.universalTerminalSettings.profiles.browse"
                                  )}
                                </button>
                              </div>
                            </Field>
                          </div>
                        </SettingsSection>
                      ) : null}

                      {editorTab === "colors" ? (
                        <SettingsSection
                          title={t(
                            "app.universalTerminalSettings.profiles.tab.colors"
                          )}
                        >
                          <ColorSchemeList
                            onSelect={(colorSchemeId) =>
                              patchEditorDraft({
                                terminalColorSchemeId: colorSchemeId,
                              })
                            }
                            selectedId={editorDraft.terminalColorSchemeId}
                          />
                        </SettingsSection>
                      ) : null}
                      {editorTab === "input" ? (
                        <SettingsSection
                          title={t(
                            "app.universalTerminalSettings.profiles.tab.input"
                          )}
                        >
                          <div className="ref-uterm-settings-form">
                            <Field
                              label={t(
                                "app.universalTerminalSettings.profiles.inputBackspace"
                              )}
                            >
                              <select
                                className="ref-uterm-settings-select"
                                onChange={(event) =>
                                  patchEditorDraft({
                                    inputBackspace: event.target
                                      .value as TerminalProfile["inputBackspace"],
                                  })
                                }
                                value={editorDraft.inputBackspace}
                              >
                                <option value="backspace">
                                  {t(
                                    "app.universalTerminalSettings.profiles.backspace.backspace"
                                  )}
                                </option>
                                <option value="ctrl-h">
                                  {t(
                                    "app.universalTerminalSettings.profiles.backspace.ctrl-h"
                                  )}
                                </option>
                                <option value="ctrl-?">
                                  {t(
                                    "app.universalTerminalSettings.profiles.backspace.ctrl-?"
                                  )}
                                </option>
                                <option value="delete">
                                  {t(
                                    "app.universalTerminalSettings.profiles.backspace.delete"
                                  )}
                                </option>
                              </select>
                            </Field>
                          </div>
                        </SettingsSection>
                      ) : null}
                    </>
                  )}
                </div>
              </div>

              <div className="ref-uterm-settings-profile-modal-footer">
                <div className="ref-uterm-settings-profile-modal-footer-main">
                  {canDeleteDraft ? (
                    <button
                      className="ref-uterm-settings-danger-btn"
                      onClick={deleteEditorProfile}
                      type="button"
                    >
                      {t("app.universalTerminalSettings.profiles.remove")}
                    </button>
                  ) : (
                    <div className="ref-uterm-settings-profile-modal-footer-note">
                      {t(
                        "app.universalTerminalSettings.profiles.editorSaveHint"
                      )}
                    </div>
                  )}
                </div>
                <div className="ref-uterm-settings-profile-modal-footer-actions">
                  <button
                    className="ref-uterm-settings-secondary-btn"
                    onClick={closeProfileEditor}
                    type="button"
                  >
                    {t("app.universalTerminalSettings.profiles.editorCancel")}
                  </button>
                  <button
                    className="ref-uterm-settings-primary-btn"
                    onClick={saveEditorProfile}
                    type="button"
                  >
                    {t("app.universalTerminalSettings.profiles.editorSave")}
                  </button>
                </div>
              </div>
            </div>
          </div>
          {passwordModal.open ? (
            <div
              className="ref-uterm-settings-nested-password-layer"
              role="presentation"
            >
              <button
                aria-label={t(
                  "app.universalTerminalSettings.profiles.passwordModalDismiss"
                )}
                className="ref-uterm-settings-modal-backdrop"
                onClick={closeProfilePasswordModal}
                type="button"
              />
              <div
                aria-labelledby="ref-uterm-profile-password-modal-title"
                aria-modal="true"
                className="ref-uterm-settings-nested-password-dialog"
                role="dialog"
              >
                <h3
                  className="ref-uterm-settings-nested-password-title"
                  id="ref-uterm-profile-password-modal-title"
                >
                  {passwordModal.mode === "set"
                    ? t("app.universalTerminalSettings.profiles.setPassword")
                    : t(
                        "app.universalTerminalSettings.profiles.forgetPassword"
                      )}
                </h3>
                {passwordModal.mode === "set" ? (
                  <>
                    <p className="ref-uterm-settings-nested-password-copy">
                      {t("app.universalTerminalSettings.profiles.passwordHint")}
                    </p>
                    <input
                      autoComplete="new-password"
                      className="ref-uterm-settings-input"
                      onChange={(event) =>
                        setPasswordModalInput(event.target.value)
                      }
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          void confirmProfilePasswordModal();
                        }
                      }}
                      ref={profilePasswordInputRef}
                      type="password"
                      value={passwordModalInput}
                    />
                  </>
                ) : (
                  <p className="ref-uterm-settings-nested-password-copy">
                    {t(
                      "app.universalTerminalSettings.profiles.passwordClearConfirm"
                    )}
                  </p>
                )}
                <div className="ref-uterm-settings-nested-password-actions">
                  <button
                    className="ref-uterm-settings-secondary-btn"
                    onClick={closeProfilePasswordModal}
                    type="button"
                  >
                    {t("app.universalTerminalSettings.profiles.editorCancel")}
                  </button>
                  <button
                    className={
                      passwordModal.mode === "clear"
                        ? "ref-uterm-settings-danger-btn"
                        : "ref-uterm-settings-primary-btn"
                    }
                    onClick={() => void confirmProfilePasswordModal()}
                    type="button"
                  >
                    {passwordModal.mode === "set"
                      ? t(
                          "app.universalTerminalSettings.profiles.passwordModalSave"
                        )
                      : t(
                          "app.universalTerminalSettings.profiles.passwordModalConfirmForget"
                        )}
                  </button>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
