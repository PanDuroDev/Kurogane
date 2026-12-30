import { useCallback, useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { AppMark } from "../components/AppMark";
import { WindowControls } from "../components/WindowControls";
import {
  closeInstaller,
  installApp,
  installerInfo,
  pickInstallDir,
  uninstallApp,
  type InstallProgress,
  type InstallerMode,
} from "../lib/installer";
import { errorText } from "../lib/text";
import { Button } from "../ui/Button";
import { SettingsNote, SwitchRow } from "../ui/Settings";
import { said, t } from "../lib/i18n";

type InstallerScreenProps = {
  mode: Exclude<InstallerMode, "app">;
};

const isSetup = (mode: InstallerScreenProps["mode"]) => mode === "setup";

export default function InstallerScreen({ mode }: InstallerScreenProps) {
  const setup = isSetup(mode);
  const [version, setVersion] = useState("");
  const [dir, setDir] = useState("");
  const [desktopShortcut, setDesktopShortcut] = useState(true);
  const [launch, setLaunch] = useState(true);
  const [removeData, setRemoveData] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [progress, setProgress] = useState<InstallProgress | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void installerInfo().then((info) => {
      if (!active || !info) return;
      setVersion(info.version);
      setDir(info.defaultDir);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | undefined;
    void listen<InstallProgress>("installer-progress", (event) => {
      setProgress(event.payload);
    }).then((stop) => {
      if (active) unlisten = stop;
      else stop();
    });
    return () => {
      active = false;
      unlisten?.();
    };
  }, []);

  const close = useCallback(() => {
    void closeInstaller();
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) close();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [busy, close]);

  const browse = async () => {
    try {
      const picked = await pickInstallDir(dir);
      if (picked) setDir(picked);
    } catch (cause) {
      setError(errorText(cause));
    }
  };

  const start = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    setProgress(null);
    try {
      if (setup) {
        await installApp({ dir, desktopShortcut, launch });
      } else {
        await uninstallApp(removeData);
      }
      setDone(true);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  };

  const percent = progress ? Math.max(0, Math.min(100, progress.percent)) : 0;
  const progressed = done ? 1 : busy ? percent / 100 : 0;
  // Setup starts from the whole mark too, then fills it again as files arrive.
  const filled = setup ? (busy ? progressed : 1) : 1 - progressed;
  const heading = done
    ? setup ? t("Kurogane is installed") : t("Kurogane was removed")
    : busy
      ? setup ? t("Installing Kurogane") : t("Removing Kurogane")
      : setup ? t("Install Kurogane") : t("Remove Kurogane");
  const copy = done
    ? setup
      ? launch
        ? t("It opens in a moment.")
        : desktopShortcut ? t("Open it from your desktop or the Start menu.") : t("Open it from the Start menu.")
      : removeData
        ? t("The app, its shortcuts and your watch data are gone.")
        : t("The app and its shortcuts are gone. Your watch history is still on this PC.")
    : busy
      ? setup
        ? t("Keep this window open until it finishes.")
        : removeData ? t("Your watch data goes with it.") : t("Your watch history stays on this PC.")
      : setup
        ? t("For your Windows account only. No admin rights needed.")
        : t("Your watch history stays on this PC unless you delete it too.");

  return (
    <div className="installer">
      <aside className="installer-pane" data-tauri-drag-region>
        <WindowControls maximize={false} onClose={() => { if (!busy) close(); }} />
        <AppMark filled={filled} />
        <p className="installer-name" data-tauri-drag-region>
          <strong data-tauri-drag-region>{t("Kurogane")}</strong>
          <span data-tauri-drag-region>{version && t("Version {version}", { version })}</span>
        </p>
      </aside>

      <form className="installer-page" data-tauri-drag-region onSubmit={(event) => { event.preventDefault(); void start(); }}>
        <div role={done ? "status" : undefined}>
          <h1>{heading}</h1>
          <p className="installer-copy">{copy}</p>
        </div>

        {busy ? (
          <div
            className="installer-progress"
            role="progressbar"
            aria-label={t("Progress")}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            aria-valuetext={`${progress ? said(progress.label) : t("Starting…")} ${percent}%`}
          >
            <span>{progress ? said(progress.label) : t("Starting…")}</span>
            <strong>{percent}%</strong>
          </div>
        ) : !done && (
          <div className="installer-options">
            {setup ? (
              <>
                <div className="installer-field">
                  <label htmlFor="install-folder">{t("Install folder")}</label>
                  <span className="installer-dir">
                    <input id="install-folder" value={dir} onChange={(event) => setDir(event.target.value)} spellCheck={false} />
                    <Button onClick={() => void browse()}>{t("Choose…")}</Button>
                  </span>
                </div>
                <SwitchRow title={t("Desktop shortcut")} on={desktopShortcut} onToggle={() => setDesktopShortcut((on) => !on)} />
                <SwitchRow title={t("Open Kurogane when it’s installed")} on={launch} onToggle={() => setLaunch((on) => !on)} />
              </>
            ) : (
              <SwitchRow
                title={t("Also delete watch history and settings")}
                description={t("This can’t be undone.")}
                on={removeData}
                onToggle={() => setRemoveData((on) => !on)}
              />
            )}
            {error && <SettingsNote tone="error" mark>{error}</SettingsNote>}
          </div>
        )}

        {done ? (
          <div className="installer-actions">
            <Button key="close" variant="primary" autoFocus onClick={close}>{t("Close")}</Button>
          </div>
        ) : !busy && (
          <div className="installer-actions">
            <Button onClick={close}>{t("Cancel")}</Button>
            <Button type="submit" variant="primary" className={setup ? "" : "is-destructive"} disabled={setup && !dir.trim()}>
              {setup ? t("Install") : removeData ? t("Remove with my data") : t("Remove")}
            </Button>
          </div>
        )}
      </form>
    </div>
  );
}
