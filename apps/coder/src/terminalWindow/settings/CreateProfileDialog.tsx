import type React from "react";
import type { TFunction } from "../../i18n";
import type { TerminalProfile } from "../terminalSettings";
import { IconSearchSmall } from "./SettingsIcons";
import { describeProfileTarget, getTerminalProfileVisual } from "./profilesUtils";

export interface CreateProfileDialogGroup {
  id: "builtin" | "custom";
  items: TerminalProfile[];
  label: string;
}

export interface CreateProfileDialogProps {
  createDialogGroups: CreateProfileDialogGroup[];
  createDialogOpen: boolean;
  createFilter: string;
  openTemplateEditor: (profileId?: string) => void;
  setCreateDialogOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setCreateFilter: React.Dispatch<React.SetStateAction<string>>;
  t: TFunction;
}

export function CreateProfileDialog({
  createDialogGroups,
  createDialogOpen,
  createFilter,
  openTemplateEditor,
  setCreateDialogOpen,
  setCreateFilter,
  t,
}: CreateProfileDialogProps) {
  return (
    <>
      {createDialogOpen ? (
        <div className="ref-uterm-settings-modal-layer" role="presentation">
          <button
            aria-label={t("app.universalTerminalSettings.closeEditor")}
            className="ref-uterm-settings-modal-backdrop"
            onClick={() => setCreateDialogOpen(false)}
            type="button"
          />
          <div
            aria-label={t(
              "app.universalTerminalSettings.profiles.newDialogTitle"
            )}
            aria-modal="true"
            className="ref-uterm-settings-modal"
            role="dialog"
          >
            <div className="ref-uterm-settings-modal-shell">
              <div className="ref-uterm-settings-modal-head">
                <div>
                  <div className="ref-uterm-settings-modal-title">
                    {t("app.universalTerminalSettings.profiles.newDialogTitle")}
                  </div>
                  <p className="ref-uterm-settings-modal-copy">
                    {t("app.universalTerminalSettings.profiles.newDialogCopy")}
                  </p>
                </div>
                <button
                  className="ref-uterm-settings-secondary-btn"
                  onClick={() => setCreateDialogOpen(false)}
                  type="button"
                >
                  {t("app.universalTerminalSettings.profiles.newDialogCancel")}
                </button>
              </div>

              <div className="ref-uterm-settings-search ref-uterm-settings-modal-search">
                <span aria-hidden className="ref-uterm-settings-search-ico">
                  <IconSearchSmall />
                </span>
                <input
                  className="ref-uterm-settings-input"
                  onChange={(event) => setCreateFilter(event.target.value)}
                  placeholder={t(
                    "app.universalTerminalSettings.profiles.newDialogSearch"
                  )}
                  type="search"
                  value={createFilter}
                />
              </div>

              <div className="ref-uterm-settings-modal-list">
                {createDialogGroups.length > 0 ? (
                  createDialogGroups.map((group) => (
                    <div
                      className="ref-uterm-settings-modal-section"
                      key={group.id}
                    >
                      <div className="ref-uterm-settings-modal-section-title">
                        {group.label}
                      </div>
                      <div className="ref-uterm-settings-profile-group-body">
                        {group.items.map((profile) => {
                          const visual = getTerminalProfileVisual(profile);
                          return (
                            <button
                              className="ref-uterm-settings-profile-list-item ref-uterm-settings-profile-list-item--template"
                              key={profile.id}
                              onClick={() => openTemplateEditor(profile.id)}
                              type="button"
                            >
                              <span
                                className={`ref-uterm-settings-profile-list-item-icon is-${visual.tone}`}
                              >
                                {visual.icon}
                              </span>
                              <div className="ref-uterm-settings-profile-list-item-main">
                                <span className="ref-uterm-settings-profile-list-item-title">
                                  {profile.name ||
                                    t(
                                      "app.universalTerminalSettings.profiles.untitled"
                                    )}
                                </span>
                                <span
                                  className="ref-uterm-settings-profile-list-item-meta"
                                  title={describeProfileTarget(profile, t)}
                                >
                                  {describeProfileTarget(profile, t)}
                                </span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="ref-uterm-settings-modal-empty">
                    {t("app.universalTerminalSettings.profiles.newDialogEmpty")}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
