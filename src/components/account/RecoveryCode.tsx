import { useState } from "react";
import { Button } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import { t } from "../../lib/i18n";

/** A new recovery code, the one time it can be seen. */
export function RecoveryCode({ code, onDone }: { code: string; onDone: () => void }) {
  const [copy, setCopy] = useState<"none" | "done" | "failed">("none");
  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopy("done");
    } catch {
      setCopy("failed");
    }
  };
  return (
    <section className="account-gate" aria-labelledby="account-title">
      <div className="account-gate-mark"><span className="account-gate-icon"><Icon name="key" size={30} /></span></div>
      <h1 id="account-title">{t("Save your recovery code")}</h1>
      <p className="account-gate-intro">{t("It sets a new password if you forget this one. It is shown only now, so keep it somewhere outside this app.")}</p>
      <p className="account-recovery-code" dir="ltr">{code}</p>
      {copy === "failed" && <p className="notice state-error account-message" role="alert">{t("Could not copy it. Select the code, or write it down.")}</p>}
      <Button variant="primary" className="account-submit" onClick={() => void copyCode()}>{copy === "done" ? t("Copied") : t("Copy code")}</Button>
      <Button className="account-submit" onClick={onDone}>{t("I saved it")}</Button>
    </section>
  );
}
