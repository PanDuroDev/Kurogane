import { useEffect } from "react";
import { STORAGE_FULL_EVENT } from "../lib/storage-warning";
import { dismissToast, notify, useToasts } from "../lib/toasts";
import { Icon } from "../ui/Icon";
import { t } from "../lib/i18n";

/** Shows the app's short messages at the top of the window. */
export default function Toasts() {
  const toasts = useToasts();

  useEffect(() => {
    const show = () => notify({
      id: "storage-full",
      title: t("Couldn't save your changes"),
      text: t("Device storage is full. Free up space, or export a backup from Settings, so new progress isn't lost."),
      stays: true,
    });
    window.addEventListener(STORAGE_FULL_EVENT, show);
    return () => window.removeEventListener(STORAGE_FULL_EVENT, show);
  }, []);

  if (toasts.length === 0) return null;
  return (
    <div className="toasts">
      {toasts.map((toast) => (
        <div key={toast.id} className="toast" role="alert">
          <span className="notice-mark" aria-hidden="true"><Icon name="warning" size={18} /></span>
          <div className="notice-copy">
            <strong>{toast.title}</strong>
            {toast.text && <span>{toast.text}</span>}
          </div>
          <button type="button" className="toast-close" aria-label={t("Dismiss")} onClick={() => dismissToast(toast.id)}>
            <Icon name="close" size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
