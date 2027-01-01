"use client";
import { useEffect, useState } from "react";
import { useApp, useLoad, type Row } from "@/lib/app";
import { Btn, Card, Err, H2, Input, Label, Note, Select } from "@/components/ui";

/** Shown instead of the workspace while a staff or doctor sign-up waits for an administrator. */
export function Waiting() {
  const { t, me, signOut, refresh } = useApp(); const [leaving, setLeaving] = useState(false); const [checked, setChecked] = useState(false); const [busy, setBusy] = useState(false);
  useEffect(() => { const i = setInterval(refresh, 60000); return () => clearInterval(i); }, [refresh]);
  return <Card><H2>{t("Waiting for approval")}</H2><p className="mt-3 text-sm leading-6">{t(me!.access_request!.requested === "doctor" ? "You asked for a doctor account. An administrator of the clinic must approve it before you can use the doctor workspace." : "You asked for a staff account. An administrator of the clinic must approve it before you can use the staff workspace.")}</p><p className="mt-2 break-all text-sm text-soft">{me!.email}</p>
    {me!.access_request!.requested === "doctor" && <Licence />}
    <div className="mt-5 space-y-4">{checked && <Note tone="warn">{t("Not approved yet. Please check again later.")}</Note>}<div className="flex flex-wrap gap-3"><Btn disabled={busy} onClick={async () => { setBusy(true); await refresh(); setBusy(false); setChecked(true); }}>{t("Check again")}</Btn><Btn kind="outline" disabled={leaving} onClick={() => { setLeaving(true); signOut().finally(() => setLeaving(false)); }}>{t(leaving ? "Signing out..." : "Sign out")}</Btn></div></div></Card>;
}

/** A doctor who signed up sends the licence, so an administrator can check it. */
function Licence() {
  const { t, lang, api } = useApp(); const { data: saved, reload } = useLoad("/me/licence"); const { data: specs } = useLoad<Row[]>("/public/specialties"); const { data: places } = useLoad("/public/places");
  const [f, setF] = useState({ specialty_id: "", licence_number: "", licence_country: "BD", hospital_id: "" }); const [file, setFile] = useState<File | null>(null); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false); const [sent, setSent] = useState(false);
  useEffect(() => { if (saved?.licence_number) setF({ specialty_id: String(saved.specialty_id), licence_number: saved.licence_number, licence_country: saved.licence_country, hospital_id: saved.hospital_id ?? "" }); }, [saved]);
  async function send(e: React.FormEvent) {
    e.preventDefault(); setErr(""); setSent(false); setBusy(true);
    const form = new FormData(); Object.entries(f).forEach(([k, v]) => form.append(k, v)); if (file) form.append("file", file);
    try { await api("/me/licence", { method: "POST", form }); setSent(true); reload(); } catch (x) { setErr((x as Error).message); }
    setBusy(false);
  }
  return <form onSubmit={send} className="mt-5 grid gap-4 rounded-2xl bg-page p-4"><p className="text-sm font-bold">{t("Your medical licence")}</p><p className="text-xs text-soft">{t("An administrator checks it with the medical council before patients can see you.")}</p>
    <Label label={`${t("Type of doctor")} *`}><Select required value={f.specialty_id} onChange={(e) => setF({ ...f, specialty_id: e.target.value })}><option value="">{t("Choose a type")}</option>{specs?.map((s) => <option key={s.id} value={s.id}>{lang === "bn" ? s.name_bn : s.name}</option>)}</Select></Label>
    <Label label={`${t("Hospital")} *`}><Select required={!!places?.hospitals.length} value={f.hospital_id} onChange={(e) => setF({ ...f, hospital_id: e.target.value })}><option value="">{t("Select hospital")}</option>{places?.hospitals.map((h: Row) => <option key={h.id} value={h.id}>{h.name}</option>)}</Select></Label>
    <Label label={`${t("Licence number")} *`}><Input required maxLength={60} value={f.licence_number} onChange={(e) => setF({ ...f, licence_number: e.target.value })} /></Label>
    <Label label={`${t("Country of the licence")} *`}><Select required value={f.licence_country} onChange={(e) => setF({ ...f, licence_country: e.target.value })}>{places?.countries.map((c: Row) => <option key={c.code} value={c.code}>{c.name}</option>)}</Select></Label>
    <Label label={t("Proof (PDF or photo, up to 3 MB)")}><Input type="file" accept="application/pdf,image/png,image/jpeg" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Label>
    {saved?.proof_name && <p className="text-xs text-soft">{t("Sent")}: {saved.proof_name}</p>}<Err text={err} />{sent && <Note tone="ok">{t("Licence details sent.")}</Note>}<Btn type="submit" className="w-fit" disabled={busy}>{t("Send licence details")}</Btn></form>;
}
