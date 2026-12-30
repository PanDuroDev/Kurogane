import { useEffect, useState } from "react";
import { accountInitials, type LocalAccount, type ProfileAvatar } from "../lib/accounts";
import { ASSET_CHANGED_EVENT, getAsset } from "../lib/avatar-assets";
import { bundledAvatarFor } from "../lib/avatars";
import { prefersReducedMotion } from "../lib/motion";
import { subscribeVisualEffects } from "../lib/visual-effects";
import { t } from "../lib/i18n";

/** Object URL for an IndexedDB asset, revoked when the key changes. */
export function useAssetUrl(key: string | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    setUrl(null);
    if (!key) return;
    let disposed = false;
    let objectUrl: string | null = null;
    let requestId = 0;
    const load = () => {
      const current = ++requestId;
      void getAsset(key).then((asset) => {
        if (disposed || current !== requestId) return;
        if (!asset) {
          if (objectUrl) URL.revokeObjectURL(objectUrl);
          objectUrl = null;
          setUrl(null);
          return;
        }
        const nextUrl = URL.createObjectURL(asset.blob);
        if (objectUrl) URL.revokeObjectURL(objectUrl);
        objectUrl = nextUrl;
        setUrl(nextUrl);
      });
    };
    const onAssetChanged = (event: Event) => {
      if ((event as CustomEvent<string>).detail === key) load();
    };
    load();
    window.addEventListener(ASSET_CHANGED_EVENT, onAssetChanged);
    return () => {
      disposed = true;
      requestId += 1;
      window.removeEventListener(ASSET_CHANGED_EVENT, onAssetChanged);
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [key]);
  return url;
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(prefersReducedMotion);
  // The system setting and Settings → Animations both notify here.
  useEffect(() => subscribeVisualEffects(() => setReduced(prefersReducedMotion())), []);
  return reduced;
}

type ProfileAvatarImageProps = {
  avatar: ProfileAvatar;
  large?: boolean;
  className?: string;
  /** Use the static poster for uploaded animated avatars (header). */
  still?: boolean;
  /** Shown while an upload loads and when its IndexedDB asset is missing. */
  initials?: string;
};

/** Renders every ProfileAvatar variant with the shared avatar box styles. */
export function ProfileAvatarImage({ avatar, large = false, className = "", still = false, initials }: ProfileAvatarImageProps) {
  const reducedMotion = usePrefersReducedMotion();
  const preferStill = still || (reducedMotion && avatar.kind === "upload" && Boolean(avatar.posterKey));
  const uploadKey = avatar.kind === "upload"
    ? (preferStill ? avatar.posterKey ?? avatar.assetKey : avatar.assetKey)
    : undefined;
  const uploadUrl = useAssetUrl(uploadKey);
  const classes = ["account-avatar", large ? "account-avatar-large" : "", className].filter(Boolean).join(" ");

  if (avatar.kind === "image") {
    return <span className={classes}><img src={avatar.dataUrl} alt="" /></span>;
  }
  if (avatar.kind === "upload") {
    return (
      <span className={classes}>
        {uploadUrl ? <img src={uploadUrl} alt="" /> : <span aria-hidden="true">{initials?.slice(0, 2).toLocaleUpperCase() || "…"}</span>}
      </span>
    );
  }
  if (avatar.kind === "bundled") {
    const bundled = bundledAvatarFor(avatar.id);
    return (
      <span className={classes} style={bundled ? { backgroundColor: bundled.background } : undefined}>
        {bundled && (
          <svg className="account-avatar-art" viewBox="0 0 96 96" aria-hidden="true" focusable="false"
            dangerouslySetInnerHTML={{ __html: bundled.body }} />
        )}
      </span>
    );
  }
  return (
    <span className={classes} style={{ backgroundColor: avatar.color }}>
      {avatar.initials}
    </span>
  );
}

export function profileLabel(account: LocalAccount): string {
  // The guest's name is saved in English until the person gives another.
  if (account.kind === "guest" && account.displayName === "Guest") return t("Guest");
  return account.displayName || account.email || t("Guest");
}

/** The small line under a profile's name. */
export const profileDetail = (account: LocalAccount) =>
  account.kind === "guest" ? t("Guest profile") : account.email || t("On this device");

/** An account's picture with its name and email beside it. */
export function AccountIdentity({ account, large = false }: { account: LocalAccount; large?: boolean }) {
  return (
    <span className="account-identity">
      <ProfileAvatarImage avatar={account.avatar} large={large} initials={accountInitials(account.displayName, account.email)} />
      <span className="account-identity-copy">
        <strong>{profileLabel(account)}</strong>
        <small>{profileDetail(account)}</small>
      </span>
    </span>
  );
}
