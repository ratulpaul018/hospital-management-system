"use client";
import { useState } from "react";
import { useApp } from "@/lib/app";
import { isContact, isMobile, mobile } from "@/lib/phone";
import { Mfa } from "@/components/mfa";
import { AppHead } from "@/components/pills";
import { Btn, Card, Check, Err, H2, Input, Label, Note, Select } from "@/components/ui";

function Profile() {
  const { t, me, api, refresh } = useApp(); const p = me!.profile ?? {}, c = me!.consents;
  const init = () => ({ full_name: p.full_name ?? me!.full_name, date_of_birth: p.date_of_birth ?? "", sex: p.sex ?? "", phone: p.phone ?? "", address: p.address ?? "", blood_group: p.blood_group ?? "", emergency_contact: p.emergency_contact ?? "", privacy: !!c?.privacy, ai_processing: !!c?.ai_processing, messaging: !!c?.messaging });
  const [f, setF] = useState(init); const [err, setErr] = useState(""); const [ok, setOk] = useState(false); const [busy, setBusy] = useState(false);
  const txt = (k: keyof typeof f) => ({ value: f[k] as string, onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => { setOk(false); setF({ ...f, [k]: e.target.value }); } });
  const chk = (k: keyof typeof f) => ({ checked: f[k] as boolean, onChange: (e: React.ChangeEvent<HTMLInputElement>) => { setOk(false); setF({ ...f, [k]: e.target.checked }); } });
  const phoneErr = f.phone && !isMobile(f.phone) ? t("Enter an 11-digit mobile number starting with 01.") : "";
  const contactErr = isContact(f.emergency_contact) ? "" : t("Emergency contact needs one 11-digit mobile number starting with 01.");
  const changed = !p.full_name || JSON.stringify(f) !== JSON.stringify(init());
  const blocked = !f.full_name.trim() || !f.date_of_birth || !f.sex || !f.phone ? "Fill in all fields marked with *." : phoneErr || contactErr ? "Correct the fields marked in red." : !f.privacy ? "The required consent must be ticked to save." : !changed ? "There are no changes to save." : "";
  const hint = (text: string) => text && <span role="alert" className="mt-1 block text-xs font-normal text-bad">{text}</span>;
  async function save(e: React.FormEvent) { e.preventDefault(); if (blocked) return; setBusy(true); setErr(""); const body = { ...f, phone: mobile(f.phone) }; try { await api("/me/profile", { method: "PUT", body }); setF(body); setOk(true); await refresh(); } catch (x) { setErr((x as Error).message); } setBusy(false); }
  return <Card><H2>{t("Patient profile")}</H2><form onSubmit={save} className="mt-4 grid gap-4 sm:grid-cols-2"><Label label={`${t("Full name")} *`}><Input required minLength={2} autoComplete="name" {...txt("full_name")} /></Label><Label label={`${t("Date of birth")} *`}><Input required type="date" max={new Date().toISOString().slice(0, 10)} autoComplete="bday" {...txt("date_of_birth")} /></Label>
    <Label label={`${t("Sex")} *`}><Select required {...txt("sex")}><option value="" /><option value="female">{t("Female")}</option><option value="male">{t("Male")}</option><option value="other">{t("Other")}</option></Select></Label><Label label={`${t("Mobile number")} *`}><Input required type="tel" inputMode="tel" autoComplete="tel" placeholder="01XXXXXXXXX" aria-invalid={!!phoneErr} {...txt("phone")} />{hint(phoneErr)}</Label>
    <Label label={t("Address")}><Input maxLength={300} autoComplete="street-address" {...txt("address")} /></Label><Label label={t("Blood group")}><Select {...txt("blood_group")}>{["", "A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map((b) => <option key={b}>{b}</option>)}</Select></Label><Label className="sm:col-span-2" label={t("Emergency contact")}><Input maxLength={120} placeholder={t("Name and mobile number, e.g. Rahim 01712345678")} aria-invalid={!!contactErr} {...txt("emergency_contact")} />{hint(contactErr)}</Label>
    <fieldset className="space-y-3 sm:col-span-2"><legend className="mb-3 text-sm font-bold">{t("Your consent")}</legend><Check required {...chk("privacy")}>{t("I agree that the clinic stores and uses my information to provide care. (required)")}</Check>{!f.privacy && <Note tone="warn">{t("Without this consent the clinic cannot save your profile.")}</Note>}<Check {...chk("messaging")}>{t("Send me appointment confirmations and reminders.")}</Check><Check {...chk("ai_processing")}>{t("An AI language model may process my chat messages. Names and numbers are masked first.")}</Check></fieldset>
    <div className="space-y-3 sm:col-span-2"><Err text={err} />{ok && <Note tone="ok">{t("Saved")}</Note>}<Btn type="submit" disabled={busy || !!blocked} aria-describedby="save-why">{t(busy ? "Saving..." : "Save")}</Btn>{blocked && !(ok && !changed) && <p id="save-why" className="text-xs text-soft">{t(blocked)}</p>}</div></form></Card>;
}
function Identity() {
  const { t, me, api, refresh } = useApp(); const [sent, setSent] = useState(false); const [sending, setSending] = useState(false); const [code, setCode] = useState(""); const [dob, setDob] = useState(""); const [err, setErr] = useState("");
  const run = async (f: () => Promise<unknown>) => { setErr(""); try { await f(); } catch (e) { setErr((e as Error).message); } };
  return <Card><H2>{t("Identity")}</H2>{me!.identity_verified ? <div className="mt-4"><Note tone="ok">{t("Your identity is verified.")}</Note></div> : <div className="mt-3 space-y-4"><p className="text-sm text-soft">{t("We will email you a 6-digit code. Enter it with your date of birth. You can also show a photo ID at the front desk.")}</p><Btn kind={sent ? "outline" : "primary"} disabled={!me!.patient_id || sending} onClick={async () => { setSending(true); await run(async () => { await api("/me/identity/code", { method: "POST" }); setSent(true); }); setSending(false); }}>{t(sending ? "Sending..." : "Send code")}</Btn>
    {!me!.patient_id && <p className="text-xs text-soft">{t("Save your profile first.")}</p>}
    {!sent && !!me!.patient_id && <button type="button" className="block text-xs font-bold text-link underline" onClick={() => setSent(true)}>{t("I already have a code")}</button>}
    {sent && <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); run(async () => { await api("/me/identity/verify", { method: "POST", body: { code, date_of_birth: dob } }); await refresh(); }); }}><Label label={t("6-digit code")}><Input required inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} /></Label><Label label={t("Date of birth")}><Input required type="date" value={dob} onChange={(e) => setDob(e.target.value)} /></Label><Btn type="submit">{t("Verify")}</Btn></form>}<Err text={err} /></div>}</Card>;
}
export default function Settings() { const { me } = useApp(); return <><AppHead title="Settings" sub="Your profile, privacy choices and security" /><div className="space-y-5">{me!.role === "patient" && <><Profile /><Identity /></>}<Mfa /></div></>; }
