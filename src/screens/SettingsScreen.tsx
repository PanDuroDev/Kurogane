import { useEffect, useState, type ChangeEvent } from "react";
import { version as appVersion } from "../../package.json";
import UpdateWindow from "../components/update/UpdateWindow";
import { useUpdateState } from "../lib/update-center";
import { Icon } from "../ui/Icon";
import {
  readAmbientPreference,
  readDesktopHaloPreference,
  IS_DESKTOP,
  writeAmbientPreference,
  writeDesktopHaloPreference,
} from "../lib/ambient";
import { setSleepSettings, SLEEP_EPISODE_LIMITS, SLEEP_START_VOLUMES, useSleep } from "../lib/sleep-mode";
import { setStudioSound, useStudioSound } from "../lib/music-player";
import { readAutoNextPreference, writeAutoNextPreference } from "../lib/auto-next";
import { readAppControlsPreference, writeAppControlsPreference } from "../lib/app-controls";
import { IS_WINDOWS } from "../lib/platform";
import { floatingIslandAvailable, setFloatingIsland, useFloatingIsland } from "../lib/floating-island";
import { providerHealth } from "../lib/api";
import { PROVIDER_CATEGORIES, PROVIDER_DEFINITIONS, PROVIDER_SECTIONS, SECTION_NAMES, sectionProviders } from "../lib/provider-definitions";
import type { ProviderHealth } from "../lib/providers";
import {
  getExcludedSearchProviders,
  getSectionProvider,
  searchedProviders,
  setExcludedSearchProviders,
  setSectionProvider,
  subscribeProvider,
  withProviderSearched,
} from "../lib/provider-selection";
import {
  applyBackup,
  createBackup,
  parseBackup,
  prepareBackupImport,
  summarizeBackup,
  type ParsedBackupFile,
  type ImportPolicy,
} from "../lib/backup";
import { pickBackupFile, readBackupFile, writeBackupFile } from "../lib/backup-file";
import { readProfileData } from "../lib/profile-data";
import { getAccountStorage, getAccountsStatus, subscribeAccounts } from "../lib/accounts";
import {
  resetPickerBackground,
  setPickerBackground,
} from "../lib/avatar-assets";
import { processPickerBackgroundFile } from "../lib/avatar-image";
import { readPreferences, setPreference, type ThemePreference } from "../lib/preferences";
import {
  readVisualEffects,
  subscribeVisualEffects,
  systemPrefersReducedMotion,
  writeVisualEffects,
  type GlassChoice,
  type MotionChoice,
} from "../lib/visual-effects";
import { Button } from "../ui/Button";
import { ImagePickButton } from "../ui/FilePickButton";
import { SelectRow, SettingsCard, SettingsNote, SettingsRow, SettingsSection, Switch, SwitchRow } from "../ui/Settings";
import { AccountIdentity } from "../components/ProfileAvatar";
import { usePickerBackground } from "../lib/use-picker-background";
import { readAutoSkipPreference, writeAutoSkipPreference } from "../lib/auto-skip";
import { errorText } from "../lib/text";
import { countOf, currentLocale, dateLocale, LOCALES, said, t, type Locale } from "../lib/i18n";

type SettingsScreenProps = {
  themePreference: ThemePreference;
  onThemePreferenceChange: (preference: ThemePreference) => void;
  onOpenAccount?: () => void;
};

function healthLabel(status: ProviderHealth["status"]): string {
  switch (status) {
    case "healthy": return t("Healthy");
    case "degraded": return t("Degraded");
    case "unavailable": return t("Unavailable");
    default: return t("Not checked");
  }
}

const MOTION_OPTIONS: Array<{ value: MotionChoice; label: string }> = [
  { value: "system", label: t("Follow system") },
  { value: "on", label: t("Always on") },
  { value: "off", label: t("Off") },
];
const GLASS_OPTIONS: Array<{ value: GlassChoice; label: string }> = [
  { value: "auto", label: t("Auto") },
  { value: "full", label: t("Full") },
  { value: "light", label: t("Light") },
];

/** Settings → Animations and Glass, kept current when the system setting changes. */
function useVisualEffects() {
  const [effects, setEffects] = useState(() => ({ ...readVisualEffects(), systemReduced: systemPrefersReducedMotion() }));
  useEffect(() => subscribeVisualEffects(
    () => setEffects({ ...readVisualEffects(), systemReduced: systemPrefersReducedMotion() }),
  ), []);
  return effects;
}

const THEME_OPTIONS: Array<{ value: ThemePreference; title: string }> = [
  { value: "light", title: t("Light") },
  { value: "dark", title: t("Dark") },
  { value: "system", title: t("System") },
];

/** Providers under their kind's heading. One this build does not know goes under Other. */
function providerGroups(providers: ProviderHealth[]): [string, ProviderHealth[]][] {
  const categoryOf = (id: string) => PROVIDER_DEFINITIONS.find((definition) => definition.id === id)?.category ?? "Other";
  return [...PROVIDER_CATEGORIES, "Other"]
    .map((category): [string, ProviderHealth[]] => [category, providers.filter((provider) => categoryOf(provider.id) === category)])
    .filter(([, group]) => group.length > 0);
}

/** When a provider last answered, and what it last said. */
function ProviderDetails({ provider }: { provider: ProviderHealth }) {
  const { lastSuccessAt, lastFailureAt, circuitOpenUntil } = provider;
  return (
    <>
      {(lastSuccessAt !== null || lastFailureAt !== null || circuitOpenUntil !== null) && (
        // Folded so five providers still fit on one screen; an error stays visible below.
        <details className="provider-health-details" open={provider.status === "unavailable"}>
          <summary>{t("Details")}<Icon name="chevron-down" size={12} /></summary>
          {lastSuccessAt !== null && <p>{t("Last successful request: {time}", { time: new Date(lastSuccessAt).toLocaleString(dateLocale()) })}</p>}
          {lastFailureAt !== null && <p>{t("Last failed request: {time}", { time: new Date(lastFailureAt).toLocaleString(dateLocale()) })}</p>}
          {circuitOpenUntil !== null && <p>{t("Paused after repeated failures until: {time}", { time: new Date(circuitOpenUntil).toLocaleTimeString(dateLocale()) })}</p>}
        </details>
      )}
      {provider.lastError && <p className="provider-health-error">{said(provider.lastError.replace(" (circuit open)", ""))}</p>}
    </>
  );
}

/** A preference that is read once and written each time it is switched. */
function useStoredSwitch(read: () => boolean, write: (on: boolean) => void) {
  const [on, setOn] = useState(read);
  return {
    on,
    onToggle: () => {
      setOn(!on);
      write(!on);
    },
  };
}

export default function SettingsScreen({
  themePreference,
  onThemePreferenceChange,
  onOpenAccount,
}: SettingsScreenProps) {
  const cinematicLight = useStoredSwitch(readAmbientPreference, writeAmbientPreference);
  const floatingIsland = useFloatingIsland();
  const { settings: sleep } = useSleep();
  const studioSound = useStudioSound();
  const desktopHalo = useStoredSwitch(readDesktopHaloPreference, writeDesktopHaloPreference);
  const autoNext = useStoredSwitch(readAutoNextPreference, writeAutoNextPreference);
  const appControls = useStoredSwitch(readAppControlsPreference, writeAppControlsPreference);
  const autoSkip = useStoredSwitch(readAutoSkipPreference, writeAutoSkipPreference);
  const skipButtons = useStoredSwitch(
    () => readPreferences().skipButtons,
    (on) => setPreference("skipButtons", on),
  );
  const hideAdultContent = useStoredSwitch(
    () => readPreferences().hideAdultContent,
    (on) => setPreference("hideAdultContent", on),
  );
  const [busy, setBusy] = useState(false);
  const [pendingBackup, setPendingBackup] = useState<ParsedBackupFile | null>(null);
  const [policy, setPolicy] = useState<ImportPolicy>("merge");
  const [notice, setNotice] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [updatesOpen, setUpdatesOpen] = useState(false);
  const { update: newVersion } = useUpdateState();
  const [providers, setProviders] = useState<ProviderHealth[]>([]);
  const [providersLoading, setProvidersLoading] = useState(true);
  const [providersError, setProvidersError] = useState<string | null>(null);
  const [excludedFromSearch, setExcludedFromSearch] = useState(getExcludedSearchProviders);
  const [backgroundRevision, setBackgroundRevision] = useState(0);
  const backgroundUrl = usePickerBackground(backgroundRevision);
  const [backgroundError, setBackgroundError] = useState("");
  const [accountsStatus, setAccountsStatus] = useState(getAccountsStatus);
  const account = accountsStatus.corrupt ? null : accountsStatus.current;
  useEffect(() => subscribeAccounts(() => setAccountsStatus(getAccountsStatus())), []);
  const visualEffects = useVisualEffects();

  const onPickerBackgroundChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setBackgroundError("");
    try {
      const processed = await processPickerBackgroundFile(file);
      const updatedAt = Date.now();
      await setPickerBackground(
        { ...processed.image, updatedAt },
        processed.poster && { ...processed.poster, updatedAt },
      );
      setBackgroundRevision((value) => value + 1);
    } catch (caught) {
      setBackgroundError(errorText(caught, t("Could not use that background.")));
    }
  };

  const clearPickerBackground = async () => {
    setBackgroundError("");
    try {
      await resetPickerBackground();
      setBackgroundRevision((value) => value + 1);
    } catch (caught) {
      setBackgroundError(errorText(caught, t("Could not reset the background.")));
    }
  };

  const refreshProviderHealth = async () => {
    setProvidersLoading(true);
    setProvidersError(null);
    try {
      setProviders(await providerHealth());
    } catch (error) {
      setProvidersError(errorText(error, t("Could not load provider health.")));
    } finally {
      setProvidersLoading(false);
    }
  };

  useEffect(() => {
    void refreshProviderHealth();
  }, []);

  useEffect(
    () => subscribeProvider(() => {
      // The provider of each page is read while rendering.
      setExcludedFromSearch(getExcludedSearchProviders());
    }),
    []
  );

  const resetBackupMessages = () => {
    setNotice(null);
    setProblem(null);
  };

  const exportBackup = async () => {
    resetBackupMessages();
    setBusy(true);
    try {
      const backup = createBackup(readProfileData());
      if (await writeBackupFile(JSON.stringify(backup, null, 2))) {
        setNotice(t("Backup saved."));
      }
    } catch (error) {
      setProblem(errorText(error, t("Could not export your data.")));
    } finally {
      setBusy(false);
    }
  };

  const chooseBackup = async () => {
    resetBackupMessages();
    setBusy(true);
    try {
      const path = await pickBackupFile();
      if (path) setPendingBackup(parseBackup(await readBackupFile(path)));
    } catch (error) {
      setProblem(errorText(error, t("Could not read that backup.")));
    } finally {
      setBusy(false);
    }
  };

  const confirmImport = () => {
    if (!pendingBackup) return;
    resetBackupMessages();
    setBusy(true);
    try {
      applyBackup(prepareBackupImport(readProfileData(), pendingBackup, policy), getAccountStorage());
      const skipped = pendingBackup.importReport.skippedLibrary + pendingBackup.importReport.skippedProgress;
      setNotice(skipped > 0
        ? t("Backup imported. Skipped {records}. Reloading…", { records: countOf(skipped, "invalid record") })
        : t("Backup imported. Reloading…"));
      window.location.reload();
    } catch (error) {
      setProblem(errorText(error, t("Could not import that backup.")));
      setBusy(false);
    }
  };

  const pendingSummary = pendingBackup ? summarizeBackup(pendingBackup) : null;

  return (
    <section className="settings-page" aria-labelledby="settings-title">
      <header className="settings-intro">
        <h1 id="settings-title">{t("Settings")}</h1>
      </header>

      {onOpenAccount && (
        <SettingsSection id="settings-account-title" title={t("Account")}>
          <SettingsCard>
            <div className="settings-row">
              {account ? (
                <AccountIdentity account={account} large />
              ) : (
                <div className="settings-row-copy"><h3>{t("Local profiles")}</h3></div>
              )}
              <div className="settings-actions">
                <Button onClick={onOpenAccount}>{t("Manage account")}</Button>
              </div>
            </div>
          </SettingsCard>
        </SettingsSection>
      )}

      <SettingsSection id="settings-appearance-title" title={t("Appearance")}>
        <SettingsCard hasSelect>
          <SettingsRow
            className="settings-theme-row"
            title={t("Theme")}
          >
            <div className="theme-options" role="group" aria-label={t("Theme")}>
              {THEME_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  className="theme-option"
                  type="button"
                  aria-pressed={themePreference === option.value}
                  onClick={() => onThemePreferenceChange(option.value)}
                >
                  <span className={`theme-option-preview is-${option.value}`} aria-hidden="true">
                    <i /><i /><i />
                  </span>
                  <span className="theme-option-title">{option.title}</span>
                </button>
              ))}
            </div>
          </SettingsRow>
          <SelectRow
            title={t("Language")}
            value={currentLocale()}
            options={LOCALES.map(({ value, label }) => ({ value, label }))}
            onChange={(value) => {
              if (value === currentLocale()) return;
              setPreference("locale", value as Locale);
              // Words made while the app loaded change with a fresh page.
              window.location.reload();
            }}
          />
          <SelectRow
            title={t("Animations")}
            description={visualEffects.motion === "system" && visualEffects.systemReduced ? t("Off, because your device asks for less motion.") : undefined}
            value={visualEffects.motion}
            options={MOTION_OPTIONS}
            onChange={(value) => writeVisualEffects({ motion: value as MotionChoice })}
          />
          <SelectRow
            title={t("Glass effects")}
            value={visualEffects.glass}
            options={GLASS_OPTIONS}
            onChange={(value) => writeVisualEffects({ glass: value as GlassChoice })}
          />
          <SettingsRow title={t("Profile picker background")}>
            <div className="settings-actions">
              <ImagePickButton label={t("Profile picker background image")} onChange={(event) => void onPickerBackgroundChange(event)} />
              {backgroundUrl && <Button aria-label={t("Remove background")} onClick={() => void clearPickerBackground()}>{t("Remove")}</Button>}
            </div>
          </SettingsRow>
          {backgroundError && <SettingsNote tone="error">{backgroundError}</SettingsNote>}
        </SettingsCard>
      </SettingsSection>

      <SettingsSection id="settings-playback-title" title={t("Playback")}>
        <SettingsCard>
          <SwitchRow title={t("Auto-play next episode")} {...autoNext} />
          <SwitchRow title={t("Auto-skip openings and endings")} {...autoSkip} />
          <SwitchRow title={t("Skip and Next buttons")} {...skipButtons} />
          <SwitchRow
            title={t("App player controls")}
            description={t("Where the server allows.")}
            {...appControls}
          />
          <SwitchRow title={t("Cinematic light")} description={t("A glow around the video.")} {...cinematicLight} />
          <SwitchRow
            title={t("Studio sound for music")}
            description={t("A light room echo.")}
            on={studioSound}
            onToggle={() => setStudioSound(!studioSound)}
          />
          {floatingIslandAvailable() && (
            <SwitchRow
              title={t("Island over other apps")}
              description={floatingIsland.blocked
                ? t("Android hasn't allowed it yet. Turn it on and allow “Display over other apps”.")
                : t("Shows the song after you leave the app.")}
              on={floatingIsland.on}
              onToggle={() => setFloatingIsland(!floatingIsland.on)}
            />
          )}
          {IS_DESKTOP && IS_WINDOWS && (
            <SwitchRow title={t("Desktop window halo")} description={t("The glow outside the window.")} {...desktopHalo} />
          )}
        </SettingsCard>
      </SettingsSection>

      <SettingsSection id="settings-sleep-title" title={t("Sleep mode")}>
        <SettingsCard hasSelect>
          <SwitchRow
            title={t("Sleep mode")}
            description={t("Dims the video, lowers its volume, then closes the app.")}
            on={sleep.enabled}
            onToggle={() => setSleepSettings({ enabled: !sleep.enabled })}
          />
          {sleep.enabled && (
            <>
              <SelectRow
                title={t("Stop after")}
                value={String(sleep.episodeLimit)}
                options={SLEEP_EPISODE_LIMITS.map((count) => ({ value: String(count), label: countOf(count, "episode") }))}
                onChange={(value) => setSleepSettings({ episodeLimit: Number(value) })}
              />
              <SelectRow
                title={t("Starting volume")}
                value={String(sleep.startVolume)}
                options={SLEEP_START_VOLUMES.map((level) => ({ value: String(level), label: `${level}%` }))}
                onChange={(value) => setSleepSettings({ startVolume: Number(value) })}
              />
            </>
          )}
        </SettingsCard>
      </SettingsSection>

      <SettingsSection id="settings-content-title" title={t("Content")}>
        <SettingsCard hasSelect>
          {/* A page with one provider has nothing to choose. */}
          {PROVIDER_SECTIONS.map((section) => [section, sectionProviders(section)] as const).filter(([, choices]) => choices.length > 1).map(([section, choices]) => (
            <SelectRow
              key={section}
              title={t("{value} provider", { value: SECTION_NAMES[section] })}
              value={getSectionProvider(section)}
              options={choices.map(({ id, name }) => ({ value: id, label: name }))}
              onChange={(id) => setSectionProvider(section, id)}
            />
          ))}
          <SwitchRow title={t("Hide adult content")} {...hideAdultContent} />
        </SettingsCard>
      </SettingsSection>

      <SettingsSection
        id="settings-providers-title"
        title={t("Providers")}
        note={t("Search uses the ones that are on.")}
        action={<Button disabled={providersLoading} onClick={refreshProviderHealth}>{t("Refresh")}</Button>}
      >
        <div className="settings-provider-health" aria-live="polite" aria-busy={providersLoading}>
          {(providersLoading || providersError || providers.length === 0) && (
            <SettingsCard>
              {providersLoading && <SettingsNote role="status">{t("Checking provider health…")}</SettingsNote>}
              {providersError && <SettingsNote tone="error">{providersError}</SettingsNote>}
              {!providersLoading && !providersError && <SettingsNote>{t("No providers are registered.")}</SettingsNote>}
            </SettingsCard>
          )}
          {providerGroups(providers).map(([category, group]) => (
            <div key={category} role="group" aria-label={said(category)}>
              <p className="settings-group-title" aria-hidden="true">{said(category)}</p>
              <SettingsCard>
                {group.map((provider) => {
                  const searched = searchedProviders(providers, excludedFromSearch);
                  const inSearch = searched.some((entry) => entry.id === provider.id);
                  // The last provider in search stays on: search needs somewhere to look.
                  const onlyOne = inSearch && searched.length === 1;
                  return (
                    <SettingsRow
                      key={provider.id}
                      title={provider.name}
                      description={(
                        <>
                          <span className={`provider-health-state is-${provider.status}`}>
                            {healthLabel(provider.status)}
                          </span>
                          {provider.consecutiveFailures > 0 ? provider.consecutiveFailures === 1 ? ` · ${t("last request failed")}` : ` · ${t("failed {count} times in a row", { count: provider.consecutiveFailures })}` : ""}
                          {onlyOne ? ` · ${t("Search needs at least one provider.")}` : ""}
                        </>
                      )}
                      details={<ProviderDetails provider={provider} />}
                    >
                      <Switch
                        label={t("Search {name}", { name: provider.name })}
                        title={onlyOne ? t("Search needs at least one provider") : t("Include {name} in search", { name: provider.name })}
                        on={inSearch}
                        disabled={onlyOne}
                        onToggle={() => setExcludedSearchProviders(
                          withProviderSearched(providers, excludedFromSearch, provider.id, !inSearch),
                        )}
                      />
                    </SettingsRow>
                  );
                })}
              </SettingsCard>
            </div>
          ))}
        </div>
      </SettingsSection>

      <SettingsSection id="settings-data-title" title={t("Data")}>
        <SettingsCard className="settings-card-data">
          <div className="settings-card-content" aria-busy={busy}>
            <SettingsRow title={t("Backup file")} description={t("Without passwords, pictures and downloads.")}>
              <div className="settings-actions">
                <Button disabled={busy} onClick={exportBackup}>{t("Export")}</Button>
                <Button disabled={busy} onClick={chooseBackup}>{t("Import")}</Button>
              </div>
            </SettingsRow>

            {pendingBackup && pendingSummary && (
              <div role="group" aria-label={t("Review backup import")}>
                <SettingsRow
                  title={t("Backup contents")}
                  description={t("This backup has {favorites}, {watchlist}, {progress} and {songs}.", {
                    favorites: countOf(pendingSummary.favorites, "favorite"),
                    watchlist: countOf(pendingSummary.watchlist, "watchlist title"),
                    progress: countOf(pendingSummary.progress, "watch entry", "watch entries"),
                    songs: countOf(pendingSummary.songs, "liked song"),
                  })}
                />
                {(pendingBackup.importReport.skippedLibrary > 0 ||
                  pendingBackup.importReport.skippedProgress > 0) && (
                  <SettingsNote tone="warning" mark>{t("Invalid records will be skipped: {skippedLibrary} saved-title and {skippedProgress} watch-progress entries.", { skippedLibrary: pendingBackup.importReport.skippedLibrary, skippedProgress: pendingBackup.importReport.skippedProgress })}</SettingsNote>
                )}
                <SettingsRow title={t("Import mode")} description={policy === "merge" ? t("Keeps both, with the furthest progress.") : t("Uses only the backup.")}>
                  <div className="settings-actions" role="group" aria-label={t("Import mode")}>
                    <Button aria-pressed={policy === "merge"} onClick={() => setPolicy("merge")}>{t("Merge")}</Button>
                    <Button aria-pressed={policy === "replace"} onClick={() => setPolicy("replace")}>{t("Replace")}</Button>
                  </div>
                </SettingsRow>
                <div className="settings-row account-row-end">
                  <div className="settings-actions">
                    <Button disabled={busy} onClick={() => setPendingBackup(null)}>{t("Cancel")}</Button>
                    <Button variant="primary" className="settings-primary" disabled={busy} onClick={confirmImport}>{t("Import backup")}</Button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {busy && (
            <p className="settings-working" role="status" aria-live="polite">
              <span className="settings-working-mark" aria-hidden="true" />
              {t("Working…")}
            </p>
          )}
          {notice && <SettingsNote tone="success" mark>{notice}</SettingsNote>}
          {problem && <SettingsNote tone="error" mark>{problem}</SettingsNote>}
        </SettingsCard>
      </SettingsSection>

      <SettingsSection id="settings-updates-title" title={t("Updates")}>
        <SettingsCard>
          <SettingsRow
            title={t("Version {appVersion}", { appVersion })}
            description={newVersion && t("Version {version} is available.", { version: newVersion.version })}
          >
            <div className="settings-actions">
              <Button onClick={() => setUpdatesOpen(true)}>{newVersion ? t("Show update") : t("Check for updates")}</Button>
            </div>
          </SettingsRow>
        </SettingsCard>
      </SettingsSection>

      {updatesOpen && <UpdateWindow onClose={() => setUpdatesOpen(false)} />}
    </section>
  );
}
