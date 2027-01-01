"use client";
import { hours, money } from "@/components/places";
import { createClient } from "@supabase/supabase-js";
import { useEffect, useState } from "react";
import { SUPABASE_KEY, SUPABASE_URL, useApp, useLoad, type Row } from "@/lib/app";
import { drName } from "@/lib/doctor";
import { ROLE } from "@/lib/labels";
import { Area, Btn, Card, Check, Empty, Err, H2, Input, Label, LinkBtn, Loading, Note, Select } from "@/components/ui";

/** Who is signed in, with a way to end the sessions on other devices. */
export function Account() {
  const { t, me, supabase } = useApp(); const [msg, setMsg] = useState(""); const [err, setErr] = useState("");
  async function others() { setMsg(""); setErr(""); const { error } = await supabase!.auth.signOut({ scope: "others" }); if (error) setErr(error.message); else setMsg("Signed out on all other devices."); }
  return <Card><H2>{t("Your account")}</H2><dl className="mt-4 grid gap-4 text-sm sm:grid-cols-3">{[["Name", (me!.role === "doctor" ? drName(me!.full_name) : me!.full_name) || "—"], ["Email address", me!.email], ["Role", t(ROLE[me!.role])]].map(([k, v]) => <div key={k} className="min-w-0"><dt className="text-xs font-bold text-soft">{t(k)}</dt><dd className="mt-1 break-words">{v}</dd></div>)}</dl>
    <div className="mt-4 space-y-3"><Btn kind="outline" onClick={others}>{t("Sign out on other devices")}</Btn><Err text={err} />{msg && <Note tone="ok">{t(msg)}</Note>}</div></Card>;
}

/** What the assistant remembers. It is kept on the server for this account only, never in the browser. */
export function AssistantMemory() {
  const { t, api } = useApp(); const { data: saved, error, reload } = useLoad("/me/ai-memory"); const { data: places } = useLoad("/public/places");
  const [f, setF] = useState({ language: "", hospital_id: "", area_id: "", contact: "" }); const [err, setErr] = useState(""); const [msg, setMsg] = useState(""); const [busy, setBusy] = useState(false);
  useEffect(() => { if (saved) setF({ language: saved.language ?? "", hospital_id: saved.hospital_id ?? "", area_id: String(saved.area_id ?? ""), contact: saved.contact ?? "" }); }, [saved]);
  const run = async (g: () => Promise<unknown>, m: string) => { setErr(""); setMsg(""); setBusy(true); try { await g(); setMsg(m); reload(); } catch (e) { setErr((e as Error).message); } setBusy(false); };
  const pick = (k: keyof typeof f, label: string, options: [string, string][]) => <Label label={t(label)}><Select value={f[k]} onChange={(e) => { setMsg(""); setF({ ...f, [k]: e.target.value }); }}><option value="">{t("Nothing saved")}</option>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Label>;
  return <div id="assistant-memory"><Card><H2>{t("What the AI assistant remembers")}</H2><p className="mt-2 text-xs text-soft">{t("Only these choices are saved, for your account only. Symptoms, diagnoses and medicines are never saved here.")} {t("If nothing is saved, the hospital of a visit you book in the chat becomes your usual one.")}</p><Err text={error} />{!saved ? !error && <Loading /> : <form className="mt-4 space-y-4" onSubmit={(e) => { e.preventDefault(); run(() => api("/me/ai-memory", { method: "PUT", body: { language: f.language || null, hospital_id: f.hospital_id || null, area_id: f.area_id ? Number(f.area_id) : null, contact: f.contact || null } }), "Saved"); }}>
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{pick("language", "Language of the assistant", [["en", "English"], ["bn", "বাংলা"]])}{pick("hospital_id", "Usual hospital", places?.hospitals.map((h: Row) => [h.id, h.name]) ?? [])}{pick("area_id", "Usual area", places?.areas.map((a: Row) => [String(a.id), `${a.name}, ${a.city}`]) ?? [])}{pick("contact", "How staff should reach you", [["phone", t("Phone call")], ["message", t("Message")], ["email", t("Email")]])}</div>
    <Err text={err} />{msg && <Note tone="ok">{t(msg)}</Note>}<div className="flex flex-wrap gap-3"><Btn type="submit" disabled={busy}>{t("Save")}</Btn><Btn kind="outline" disabled={busy || !saved.updated_at} onClick={() => confirm(t("Clear everything the assistant remembers about you?")) && run(() => api("/me/ai-memory/clear", { method: "POST" }), "Memory cleared.")}>{t("Clear memory")}</Btn></div></form>}</Card></div>;
}

/** Who may message this person. The server checks it again when a message is sent. */
export function MessagePrivacy() {
  const { t, me, api, refresh } = useApp(); const [err, setErr] = useState(""); const [ok, setOk] = useState(false); const [busy, setBusy] = useState(false); const patient = me!.role === "patient";
  const HINT = { everyone: patient ? "Your doctors, the staff of your hospitals and the administrators." : "Doctors, staff and administrators, and for a doctor also their own patients.",
    care_team: patient ? "Your doctors and the staff of your hospitals, not the administrators." : "Doctors, nurses and front desk of your hospital. Patients and administrators cannot message you.", admin_only: "Only the administrators." };
  async function save(who: string) { setErr(""); setOk(false); setBusy(true); try { await api("/me/message-privacy", { method: "PUT", body: { who } }); await refresh(); setOk(true); } catch (e) { setErr((e as Error).message); } setBusy(false); }
  return <Card><H2>{t("Messaging privacy")}</H2><div className="mt-4 max-w-md"><Label label={t("Who can message you")}><Select disabled={busy} value={me!.message_privacy} onChange={(e) => save(e.target.value)}><option value="everyone">{t("Everyone allowed by role")}</option><option value="care_team">{t("Care team & clinic staff only")}</option><option value="admin_only">{t("Admin only")}</option></Select></Label></div>
    <p className="mt-2 text-xs text-soft">{t(HINT[me!.message_privacy])}</p><p className="mt-2 text-xs text-soft">{t("Patients can never message each other. Someone you have written to can always answer you.")}{!patient && me!.role !== "doctor" && ` ${t("Questions sent to your team's shared inbox still arrive.")}`}</p><div className="mt-3"><Err text={err} />{ok && <Note tone="ok">{t("Saved")}</Note>}</div></Card>;
}

export function Password() {
  const { t, me, supabase } = useApp(); const empty = { now: "", next: "", again: "" }; const [f, setF] = useState(empty); const [err, setErr] = useState(""); const [ok, setOk] = useState(false); const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => { setOk(false); setF({ ...f, [k]: e.target.value }); };
  async function save(e: React.FormEvent) {
    e.preventDefault(); setErr(""); setOk(false);
    if (f.next !== f.again) return setErr("The two new passwords are not the same.");
    setBusy(true);
    try {
      // The current password is checked with a separate client, so this session and its two-step sign-in stay as they are.
      const probe = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false, storageKey: "password-check" } });
      if ((await probe.auth.signInWithPassword({ email: me!.email, password: f.now })).error) throw new Error("The current password is not right.");
      await probe.auth.signOut({ scope: "local" });
      const { error } = await supabase!.auth.updateUser({ password: f.next }); if (error) throw error;
      setF(empty); setOk(true);
    } catch (x) { setErr((x as Error).message); }
    setBusy(false);
  }
  return <Card><H2>{t("Change password")}</H2><form onSubmit={save} className="mt-4 grid items-end gap-4 sm:grid-cols-3"><Label label={`${t("Current password")} *`}><Input required type="password" autoComplete="current-password" value={f.now} onChange={set("now")} /></Label><Label label={`${t("New password")} *`}><Input required type="password" minLength={10} autoComplete="new-password" placeholder={t("At least 10 characters")} value={f.next} onChange={set("next")} /></Label><Label label={`${t("New password again")} *`}><Input required type="password" minLength={10} autoComplete="new-password" value={f.again} onChange={set("again")} /></Label>
    <div className="space-y-3 sm:col-span-3"><Err text={err} />{ok && <Note tone="ok">{t("Password changed.")}</Note>}<Btn type="submit" disabled={busy}>{t(busy ? "Saving..." : "Change password")}</Btn></div></form></Card>;
}

/** The global switch for the assistant, away from the everyday pages. */
export function AiSwitch() {
  const { t, api, refreshConfig } = useApp(); const { data: d, error, reload } = useLoad("/public/config"); const [err, setErr] = useState("");
  async function turn() {
    if (!confirm(t(d.ai_enabled ? "Turn the AI assistant off for everyone? Every chat will go to staff until you turn it on again." : "Turn the AI assistant on for everyone?"))) return;
    setErr(""); try { await api("/admin/ai", { method: "PUT", body: { enabled: !d.ai_enabled } }); reload(); refreshConfig().catch(() => {}); } catch (e) { setErr((e as Error).message); }
  }
  return <Card><H2>{t("AI assistant")}</H2><Err text={error || err} />{!d ? !error && <Loading /> : <div className="mt-3 flex flex-wrap items-center justify-between gap-4"><p className="min-w-0 max-w-3xl text-sm">{t(d.ai_enabled ? "The assistant is answering. Turning it off sends every chat to staff. Red-flag detection stays on." : "The assistant is off. Every chat goes to staff.")}</p><Btn kind={d.ai_enabled ? "danger" : "primary"} onClick={turn}>{t(d.ai_enabled ? "Turn AI off" : "Turn AI on")}</Btn></div>}</Card>;
}

export function ClinicInfo() {
  const { t, config } = useApp(); const c = config?.clinic; if (!c) return null;
  return <Card><div className="flex flex-wrap items-center justify-between gap-3"><H2>{t("Clinic information")}</H2><LinkBtn kind="outline" href="/app/setup">{t("Edit in Clinic setup")}</LinkBtn></div><dl className="mt-4 grid gap-4 text-sm sm:grid-cols-3">{[["Name", c.name], ["Phone", c.phone], ["Address", c.address], ["Emergency number", c.emergency_number]].map(([k, v]) => <div key={k} className="min-w-0"><dt className="text-xs font-bold text-soft">{t(k!)}</dt><dd className="mt-1 break-words">{v || "—"}</dd></div>)}</dl></Card>;
}

/** The doctor's public profile, weekly shifts and leave. */
export function DoctorProfile() {
  const { t, lang, api, fmt } = useApp(); const { data: d, error, reload } = useLoad("/clinical/profile"); const [f, setF] = useState({ full_name_bn: "", qualifications: "", bio: "", phone: "", show_phone: false }); const [off, setOff] = useState({ from: "", to: "" }); const [err, setErr] = useState(""); const [msg, setMsg] = useState(""); const [busy, setBusy] = useState(false);
  useEffect(() => { if (d) setF({ full_name_bn: d.full_name_bn ?? "", qualifications: d.qualifications, bio: d.bio, phone: d.phone, show_phone: d.show_phone }); }, [d]);
  const run = async (g: () => Promise<string>) => { setErr(""); setMsg(""); setBusy(true); try { setMsg(await g()); reload(); } catch (e) { setErr((e as Error).message); } setBusy(false); };
  if (!d) return <Card><H2>{t("Doctor profile")}</H2>{error ? <Err text={error} /> : <Loading />}</Card>;
  return <><Err text={err} />{msg && <Note tone="ok">{t(msg)}</Note>}<Card><H2>{drName(d.full_name)}</H2><p className="mt-1 text-xs text-soft">{t("Doctor profile")}</p><dl className="mt-4 grid gap-4 text-sm sm:grid-cols-4">{[["Name", drName(d.full_name)], ["Specialty", lang === "bn" ? d.specialty_bn : d.specialty], ["Licence", d.licence_checked_at ? t("Checked") : t("Waiting for an administrator to check")], ["Minutes per visit", d.consultation_minutes]].map(([k, v]) => <div key={k}><dt className="text-xs font-bold text-soft">{t(k)}</dt><dd className="mt-1">{v}</dd></div>)}</dl><p className="mt-3 text-xs text-soft">{t("The administrator changes your name and specialty. Each hospital sets your fee and weekly shifts there.")}</p>
      <form className="mt-4 grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); run(async () => { await api("/clinical/profile", { method: "PUT", body: f }); return "Doctor profile saved."; }); }}><Label label={t("Name in Bangla")}><Input maxLength={120} value={f.full_name_bn} onChange={(e) => setF({ ...f, full_name_bn: e.target.value })} /></Label><Label label={t("Qualifications")}><Input maxLength={300} value={f.qualifications} onChange={(e) => setF({ ...f, qualifications: e.target.value })} /></Label><Label className="sm:col-span-2" label={t("About you, shown on the website")}><Area maxLength={2000} value={f.bio} onChange={(e) => setF({ ...f, bio: e.target.value })} /></Label><Label label={t("Your own phone number")}><Input type="tel" maxLength={40} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Label><div className="self-end pb-3"><Check checked={f.show_phone} onChange={(e) => setF({ ...f, show_phone: e.target.checked })}>{t("Show my number to patients")}</Check></div><Btn type="submit" className="w-fit" disabled={busy}>{t("Save doctor profile")}</Btn></form></Card>
    <Card><H2>{t("Schedule and leave")}</H2>{!d.places.length ? <Empty>{t("No hospital has added you yet.")}</Empty> : <ul className="mt-3 grid gap-2 text-sm sm:grid-cols-2">{d.places.map((p: Row) => <li key={p.hospital_id} className="rounded-xl bg-page px-4 py-3"><b>{p.hospital}</b>{!p.verified && <span className="ml-2 text-xs font-bold text-warn">{t("Not verified yet")}</span>}<p className="text-xs text-soft">{t("Consultation fee")}: {money(p.fee, p.currency, t("Not set"))} • {t("Reception")}: {p.reception_phone || "—"}</p><p className="mt-1">{p.schedule.length ? hours(p.schedule, lang) : t("No weekly shifts are set.")}</p></li>)}</ul>}
      <h3 className="mt-5 text-sm font-bold">{t("Upcoming leave")}</h3>{!d.time_off.length ? <Empty>{t("No leave is planned.")}</Empty> : <ul className="divide-y divide-line">{d.time_off.map((x: Row) => <li key={x.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"><span>{fmt(x.starts_at)} → {fmt(x.ends_at)}</span><Btn kind="soft" disabled={busy} onClick={() => confirm(t("Remove this leave?")) && run(async () => { await api(`/clinical/time-off/${x.id}/cancel`, { method: "POST" }); return "Leave removed."; })}>{t("Remove")}</Btn></li>)}</ul>}
      <form className="mt-3 flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); if (!confirm(t("Add this leave? Patients with a visit in that time are told to choose a new one."))) return; run(async () => { await api("/clinical/time-off", { method: "POST", body: { starts_at: new Date(off.from).toISOString(), ends_at: new Date(off.to).toISOString() } }); setOff({ from: "", to: "" }); return "Leave added. The front desk has a task if any visits must be moved."; }); }}><Label label={`${t("From")} *`}><Input required type="datetime-local" value={off.from} onChange={(e) => setOff({ ...off, from: e.target.value })} /></Label><Label label={`${t("To")} *`}><Input required type="datetime-local" min={off.from} value={off.to} onChange={(e) => setOff({ ...off, to: e.target.value })} /></Label><Btn type="submit" disabled={busy}>{t("Add leave")}</Btn></form></Card></>;
}
