"use client";
/** Medicines a patient copies from a paper prescription, so that the site can remind them. */
import { useState } from "react";
import { Btn, Card, Check, Err, H2, Input, Label, Note } from "@/components/ui";
import { clock, useApp, type Row } from "@/lib/app";

const blank = { medicine: "", dose: "", instructions: "", prescribed_by: "", times: ["08:00"], days: "7" };
const daysLeft = (iso: string) => String(Math.max(1, Math.ceil((Date.parse(iso) - Date.now()) / 864e5)));

export function OwnMedicines({ list, reload }: { list: Row[]; reload: () => void }) {
  const { t, api, lang, fmt } = useApp();
  const [f, setF] = useState(blank); const [editing, setEditing] = useState<string | null>(null); const [checked, setChecked] = useState(false); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const close = () => { setEditing(null); setF(blank); setChecked(false); setErr(""); };
  const set = (k: "medicine" | "dose" | "instructions" | "prescribed_by" | "days") => ({ value: f[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value }) });
  async function run(work: () => Promise<unknown>) { setErr(""); setBusy(true); try { await work(); reload(); return true; } catch (e) { setErr((e as Error).message); return false; } finally { setBusy(false); } }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (await run(() => api(editing === "new" ? "/me/medicines" : `/me/medicines/${editing}/own`, { method: editing === "new" ? "POST" : "PUT", body: { ...f, times: f.times.filter(Boolean), days: +f.days } }))) close();
  }
  return <Card><H2>{t("Medicines you added")}</H2><p className="mt-1 text-sm text-soft">{t("Have a paper prescription? Copy each medicine here and we will remind you.")}</p>
    {!!list.length && <ul className="mt-2 divide-y divide-line">{list.map((m) => <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
      <span><b>{m.medicine}</b> <span className="text-soft">{m.dose}</span><span className="block text-xs text-soft">{m.times.map((x: string) => clock(x, lang)).join(", ")} • {t("until")} {fmt(m.ends_at, "date")}{m.prescribed_by && ` • ${m.prescribed_by}`}</span></span>
      <span className="flex flex-wrap items-center gap-3"><Check checked={m.is_on} onChange={(e) => run(() => api(`/me/medicines/${m.id}`, { method: "PUT", body: { is_on: e.target.checked } }))}>{t("Remind me")}</Check>
        <button type="button" className="text-xs font-bold text-link underline" onClick={() => { setEditing(m.id); setChecked(false); setF({ medicine: m.medicine, dose: m.dose, instructions: m.instructions ?? "", prescribed_by: m.prescribed_by ?? "", times: m.times.map((x: string) => x.slice(0, 5)), days: daysLeft(m.ends_at) }); }}>{t("Edit")}</button>
        <button type="button" className="text-xs font-bold text-bad underline" onClick={() => confirm(t("Stop the reminders for this medicine?")) && run(() => api(`/me/medicines/${m.id}/stop`, { method: "POST" }))}>{t("Remove")}</button></span></li>)}</ul>}
    {!editing && <><Err text={err} /><Btn className="mt-3" onClick={() => setEditing("new")}>{t("Add a medicine")}</Btn></>}
    {editing && <form onSubmit={save} className="mt-4 grid gap-4 rounded-2xl bg-page p-4 sm:grid-cols-2">
      <Label label={`${t("Medicine name")} *`}><Input required maxLength={200} {...set("medicine")} /></Label><Label label={`${t("How much each time")} *`}><Input required maxLength={100} placeholder={t("For example: 1 tablet")} {...set("dose")} /></Label>
      <Label label={t("Instructions")}><Input maxLength={300} placeholder={t("For example: after food")} {...set("instructions")} /></Label><Label label={t("Doctor who prescribed it")}><Input maxLength={120} {...set("prescribed_by")} /></Label>
      <div className="flex flex-wrap items-end gap-3 sm:col-span-2">{f.times.map((c, i) => <span key={i} className="flex items-center gap-1"><Input required type="time" aria-label={`${t("Reminder time")} ${i + 1}`} className="!mt-0 !w-32" value={c} onChange={(e) => setF({ ...f, times: f.times.map((x, n) => (n === i ? e.target.value : x)) })} />
        {f.times.length > 1 && <button type="button" aria-label={`${t("Remove")} ${i + 1}`} className="px-1 font-bold text-bad" onClick={() => setF({ ...f, times: f.times.filter((_, n) => n !== i) })}>×</button>}</span>)}
        {f.times.length < 6 && <Btn kind="soft" onClick={() => setF({ ...f, times: [...f.times, ["14:00", "20:00"][f.times.length - 1] ?? "12:00"] })}>{t("Add time")}</Btn>}
        <Label label={`${t("For how many days")} *`}><Input required type="number" min={1} max={365} className="!w-32" {...set("days")} /></Label></div>
      <div className="space-y-3 sm:col-span-2"><Check required checked={checked} onChange={(e) => setChecked(e.target.checked)}>{t("I have checked this against my prescription.")}</Check><Note tone="warn">{t("The website only reminds you. It does not check medicines or doses.")}</Note><Err text={err} />
        <div className="flex gap-3"><Btn type="submit" disabled={busy}>{t(busy ? "Saving..." : "Save")}</Btn><Btn kind="outline" onClick={close}>{t("Close")}</Btn></div></div></form>}
  </Card>;
}
