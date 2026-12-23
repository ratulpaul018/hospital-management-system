"use client";
import { useState } from "react";
import { useApp } from "@/lib/app";
import { AppHead } from "@/components/pills";
import { Area, Btn, Card, Check, Err, Input, Label, LinkBtn, Note, Select } from "@/components/ui";
const blank = { reason: "", duration: "", conditions: "", medicines: "", allergies: "", surgeries: "", pregnant: "not_applicable" };
export default function Intake() {
  const { t, me, api, emergency } = useApp(); const [f, setF] = useState(blank); const [ok, setOk] = useState(false); const [err, setErr] = useState(""); const [done, setDone] = useState<null | { emergency: boolean }>(null); const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  async function send(e: React.FormEvent) { e.preventDefault(); setBusy(true); setErr(""); try { setDone(await api("/intake", { method: "POST", body: { ...f, confirmed: true } })); } catch (x) { setErr((x as Error).message); } setBusy(false); }
  return <><AppHead title="Digital intake form" sub="Tell the clinic team what they need to know before your visit" />
    {!me?.patient_id ? <Card><p className="mb-4 text-sm">{t("Complete your patient profile first.")}</p><LinkBtn href="/app/settings">{t("Settings")}</LinkBtn></Card> : done ? <Card className="space-y-4">{done.emergency && <Note tone="bad"><b>{t("What you wrote may need urgent care. Do not wait for your appointment. Call")} {emergency}.</b></Note>}<Note tone="ok">{t("Thank you. The clinic team has received your form.")}</Note><LinkBtn href="/app">{t("Overview")}</LinkBtn></Card> :
    <Card><form onSubmit={send} className="grid gap-5 md:grid-cols-2"><Label className="md:col-span-2" label={`${t("Reason for your visit")} *`}><Area required minLength={3} maxLength={2000} value={f.reason} onChange={set("reason")} /></Label><Label label={t("How long has this been going on?")}><Input maxLength={200} value={f.duration} onChange={set("duration")} /></Label>
      <Label label={t("Are you pregnant?")}><Select value={f.pregnant} onChange={set("pregnant")}><option value="not_applicable">{t("Not applicable")}</option><option value="no">{t("No")}</option><option value="yes">{t("Yes")}</option><option value="prefer_not_to_say">{t("Prefer not to say")}</option></Select></Label>
      <Label label={t("Existing health conditions")}><Area maxLength={2000} value={f.conditions} onChange={set("conditions")} /></Label><Label label={t("Medicines you take now")}><Area maxLength={2000} value={f.medicines} onChange={set("medicines")} /></Label><Label label={t("Allergies")}><Area maxLength={1000} value={f.allergies} onChange={set("allergies")} /></Label><Label label={t("Past surgeries")}><Area maxLength={1000} value={f.surgeries} onChange={set("surgeries")} /></Label>
      <div className="space-y-4 md:col-span-2"><Check checked={ok} required onChange={(e) => setOk(e.target.checked)}>{t("The information above is correct to the best of my knowledge.")}</Check><Err text={err} /><Btn type="submit" disabled={busy || !ok}>{t("Submit form")}</Btn></div></form></Card>}</>;
}
