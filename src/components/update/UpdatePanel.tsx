import { useMemo } from "react";
import appLogo from "../../../src-tauri/icons/128x128.png";
import { parseReleaseNotes } from "../../lib/release-notes";
import { formatBytes } from "../../lib/update";
import { dismissUpdate, installUpdate, startUpdate, useUpdateState, type UpdateState } from "../../lib/update-center";
import { Icon } from "../../ui/Icon";
import { t } from "../../lib/i18n";

const IOS = /iPhone|iPad|iPod/i.test(navigator.userAgent);

function ReleaseNotes({ notes }: { notes: string }) {
  const lines = useMemo(() => parseReleaseNotes(notes), [notes]);
  if (!lines.length) return null;
  return (
    <div className="update-notes" role="region" aria-label={t("What's new")} tabIndex={0}>
      {lines.map((line, index) => (
        <p key={index} data-kind={line.kind} data-level={line.level || undefined}>
          {line.spans.map((span, at) => (span.strong ? <strong key={at}>{span.text}</strong> : span.text))}
        </p>
      ))}
    </div>
  );
}

function DownloadMeter({ progress, installing }: { progress: UpdateState["progress"]; installing: boolean }) {
  const total = progress?.totalBytes ?? 0;
  const percentage = installing || !progress || total <= 0
    ? null
    : progress.finished ? 100 : Math.min(99, Math.floor((progress.downloadedBytes / total) * 100));
  return (
    <div className="update-progress">
      <div
        className={`update-progress-track${percentage === null ? " is-indeterminate" : ""}`}
        role="progressbar"
        aria-label={installing ? t("Installing the update") : t("Update download progress")}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percentage ?? undefined}
      >
        <i style={percentage === null ? undefined : { width: `${percentage}%` }} />
      </div>
      {!installing && progress && (
        <p className="update-progress-label">
          <span>
            {total > 0
              ? t("{size} of {size2}", { size: formatBytes(progress.downloadedBytes), size2: formatBytes(total) })
              : t("{size} downloaded", { size: formatBytes(progress.downloadedBytes) })}
          </span>
          {percentage !== null && <span>{percentage}%</span>}
        </p>
      )}
    </div>
  );
}

/** The heading and the line under it for each step. */
function wording({ phase, update }: UpdateState): [title: string, detail: string] {
  const version = update?.version ?? "";
  switch (phase) {
    case "downloading": return [t("Downloading {version}", { version }), t("You can keep using the app.")];
    case "ready": return [t("Version {version} is ready to install", { version }), t("Kurogane closes and opens again.")];
    case "installing": return [t("Installing {version}", { version }), t("Kurogane opens again when it's done.")];
    case "opened": return [
      t("Downloading {version}", { version }),
      IOS
        ? t("The IPA opened in your browser. Install it with your sideloading app.")
        : t("The APK opened in your browser. Open it when it's downloaded to install it."),
    ];
    case "blocked": return [t("Version {version} can't be installed", { version }), t("You're still on {version}.", { version: update?.currentVersion })];
    default: return [
      t("Version {version} is available", { version }),
      [
        t("You have {version}", { version: update?.currentVersion }),
        typeof update?.size === "number" && update.size > 0 ? formatBytes(update.size) : "",
      ].filter(Boolean).join(" · "),
    ];
  }
}

/** The offered update: what it is, what's new, how far it got, and what to do next. */
export default function UpdatePanel({ titleId, onDismiss }: { titleId: string; onDismiss?: () => void }) {
  const state = useUpdateState();
  const { phase, update, progress, error } = state;
  if (!update) return null;
  const [title, detail] = wording(state);
  const dismiss = () => {
    dismissUpdate();
    onDismiss?.();
  };

  return (
    <div className="update-panel" data-state={phase}>
      <div className="update-head">
        <img className="update-logo" src={appLogo} alt="" width={48} height={48} />
        <div className="update-text">
          <h2 id={titleId}>{title}</h2>
          <p>{detail}</p>
        </div>
      </div>

      {phase === "available" && update.notes && <ReleaseNotes notes={update.notes} />}
      {(phase === "downloading" || phase === "installing") && (
        <DownloadMeter progress={progress} installing={phase === "installing"} />
      )}
      {error && (
        <p className="update-error" role="alert">
          <Icon name="warning" size={16} />
          <span>{error}</span>
        </p>
      )}

      {phase !== "installing" && (
        <div className="update-actions">
          {phase === "opened" ? (
            <button className="update-later" type="button" onClick={() => void startUpdate()}>{t("Download again")}</button>
          ) : (
            <button className="update-later" type="button" onClick={dismiss}>
              {phase === "downloading" ? t("Hide") : phase === "blocked" ? t("Close") : t("Later")}
            </button>
          )}
          {phase === "available" && (
            <button className="update-install" type="button" onClick={() => void startUpdate()}>
              {error ? t("Try again") : update.external ? t("Download") : t("Update now")}
            </button>
          )}
          {phase === "ready" && (
            <button className="update-install" type="button" onClick={() => void installUpdate()}>
              {error ? t("Try again") : t("Restart now")}
            </button>
          )}
          {phase === "opened" && (
            <button className="update-install" type="button" onClick={dismiss}>{t("Done")}</button>
          )}
        </div>
      )}
      <span className="sr-only" role="status">{title}</span>
    </div>
  );
}
