"use client";
import { useEffect, useState } from "react";
import { useApp } from "@/lib/app";
import { Btn, Card, H2, Note } from "@/components/ui";

/** Shown instead of the workspace while a staff or doctor sign-up waits for an administrator. */
export function Waiting() {
  const { t, me, supabase, refresh } = useApp(); const [checked, setChecked] = useState(false); const [busy, setBusy] = useState(false);
  useEffect(() => { const i = setInterval(refresh, 60000); return () => clearInterval(i); }, [refresh]);
  return <Card><H2>{t("Waiting for approval")}</H2><p className="mt-3 text-sm leading-6">{t(me!.access_request!.requested === "doctor" ? "You asked for a doctor account. An administrator of the clinic must approve it before you can use the doctor workspace." : "You asked for a staff account. An administrator of the clinic must approve it before you can use the staff workspace.")}</p><p className="mt-2 break-all text-sm text-soft">{me!.email}</p>
    <div className="mt-5 space-y-4">{checked && <Note tone="warn">{t("Not approved yet. Please check again later.")}</Note>}<div className="flex flex-wrap gap-3"><Btn disabled={busy} onClick={async () => { setBusy(true); await refresh(); setBusy(false); setChecked(true); }}>{t("Check again")}</Btn><Btn kind="outline" onClick={() => supabase?.auth.signOut()}>{t("Sign out")}</Btn></div></div></Card>;
}
