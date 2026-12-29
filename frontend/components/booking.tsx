"use client";
import Link from "next/link";
import { Fragment, useEffect, useMemo, useState } from "react";
import { MODES } from "@/components/visit-row";
import { ApiError, clock, useApp, useLoad, type Row } from "@/lib/app";
import { Avatar, Btn, Card, Err, H2, LanguagePill, LinkBtn, Loading, Note, PageHead, Pill, PublicNav, Skeleton, Wrap, ZonePill } from "@/components/ui";

const iso = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const HOW = { phone: "The doctor calls the phone number in your profile.", video: "Join from the Appointments page. The link opens 15 minutes before." };
export function Booking({ workspace }: { workspace?: boolean }) {
  const { t, lang, fmt, me, api, ready, config, zone } = useApp();
  const { data: doctors, error } = useLoad<Row[]>("/public/doctors");
  const [id, setId] = useState(""); const [move, setMove] = useState(""); const [step, setStep] = useState(0);
  const [day, setDay] = useState(""); const [slot, setSlot] = useState(""); const [kind, setKind] = useState("Consultation"); const [mode, setMode] = useState<keyof typeof MODES>("clinic");
  const [slots, setSlots] = useState<string[] | null>(null); const [err, setErr] = useState(""); const [done, setDone] = useState<Row>(null); const [busy, setBusy] = useState(false);
  const [patient, setPatient] = useState(""); const [reload, setReload] = useState(0);
  const clinicTz = config?.timezone ?? "Asia/Dhaka";
  const dayOf = useMemo(() => { const f = new Intl.DateTimeFormat("en-CA", { timeZone: clinicTz }); return (x: string | Date) => f.format(new Date(x)); }, [clinicTz]);
  const today = dayOf(new Date()); const [month, setMonth] = useState<[number, number]>(() => [+today.slice(0, 4), +today.slice(5, 7) - 1]);

  useEffect(() => { const p = new URLSearchParams(location.search); setId(p.get("doctor") ?? ""); const w = p.get("mode"); if (w === "phone" || w === "video") setMode(w); setMove(p.get("move") ?? ""); setPatient(p.get("patient") ?? "");
    const s = p.get("slot"); if (s && !Number.isNaN(Date.parse(s))) { setSlot(s); setStep(2); const d = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date(s)); setDay(d); setMonth([+d.slice(0, 4), +d.slice(5, 7) - 1]); } else if (p.get("doctor")) setStep(1); }, []);
  useEffect(() => { if (!id || !ready) return; setSlots(null); api<string[]>(`/public/doctors/${id}/slots?start=${iso(month[0], month[1], 1)}&days=31`).then(setSlots).catch((e) => setErr(e.message)); }, [id, month, ready, api, reload]);

  const doc = doctors?.find((d) => d.id === id);
  const byDay = useMemo(() => { const m: Record<string, string[]> = {}; slots?.forEach((s) => (m[dayOf(s)] ??= []).push(s)); return m; }, [slots, dayOf]);
  const lead = (new Date(Date.UTC(month[0], month[1], 1)).getUTCDay() + 6) % 7, count = new Date(Date.UTC(month[0], month[1] + 1, 0)).getUTCDate();
  const monthText = new Intl.DateTimeFormat(lang === "bn" ? "bn-BD" : "en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(month[0], month[1], 1)));
  const go = (n: number) => { const d = new Date(Date.UTC(month[0], month[1] + n, 1)); setMonth([d.getUTCFullYear(), d.getUTCMonth()]); setDay(""); setSlot(""); };
  const thisMonth = +today.slice(0, 4) * 12 + +today.slice(5, 7) - 1, shown = month[0] * 12 + month[1];
  const back = `/book?doctor=${id}&slot=${encodeURIComponent(slot)}&mode=${mode}`;
  const Frame = workspace ? Fragment : Wrap;
  const patientBooking = me?.role === "patient";
  const hoursOf = (d: Row) => (d.schedule ?? []).map((s: Row) => `${new Intl.DateTimeFormat(lang === "bn" ? "bn-BD" : "en-GB", { weekday: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2024, 0, 1 + s.weekday)))} ${clock(s.start_time, lang)}–${clock(s.end_time, lang)}`).join(", ");
  const fee = (d: Row) => (d.fee_bdt != null ? `৳${Number(d.fee_bdt).toLocaleString()}` : t("Ask the front desk"));

  async function confirm() {
    setBusy(true); setErr("");
    try { setDone(await api(move ? `/appointments/${move}/reschedule` : "/appointments", { method: "POST", body: move ? { starts_at: slot } : { doctor_id: id, starts_at: slot, visit_type: kind, mode, patient_id: patient || null } })); }
    catch (e) { setErr((e as Error).message); if ((e as ApiError).status === 409 && (e as Error).message !== "PROFILE_REQUIRED") { setSlot(""); setStep(1); setReload((x) => x + 1); } }
    setBusy(false);
  }
  const modes = (["clinic", "phone", "video"] as const).filter((k) => k !== "video" || config?.video_enabled);
  const steps = ["Doctor", "Date & time", "Confirm"];
  return <Frame><PageHead workspace={workspace} title="Book an appointment" sub="A simple three-step flow: select a doctor, choose a date and confirm" pills={<><LanguagePill /><ZonePill /></>} />{!workspace && <PublicNav />}
    <ol className="mb-5 flex items-center justify-between sm:px-10">{steps.map((s, i) => <li key={s} className={`flex items-center ${i ? "flex-1" : ""}`}>{i > 0 && <span aria-hidden className="h-[3px] flex-1 bg-teal" />}<button type="button" disabled={(i > 0 && !id) || (i > 1 && !slot) || !!done} onClick={() => setStep(i)} aria-current={step === i ? "step" : undefined} className={`min-h-10 rounded-xl px-3 text-xs font-bold disabled:opacity-100 sm:min-w-44 ${step === i ? "grad text-white" : "border-[1.5px] border-brand bg-card text-link"}`}>{i + 1}&nbsp; {t(s)}</button></li>)}</ol>
    <div className="mb-4 space-y-3"><Err text={error || err} />{err === "PROFILE_REQUIRED" && <LinkBtn href="/app/settings">{t("Settings")}</LinkBtn>}</div>
    {done ? <Card className="mx-auto max-w-lg text-center"><h2 className="text-xl font-bold">{t("Your appointment is confirmed")}</h2><p className="mt-3">{doc?.full_name}<br /><b>{fmt(done.starts_at)}</b></p><p className="mt-2 text-sm text-soft">{t("Serial number")}: {done.serial_no}</p><div className="mt-6 flex flex-wrap justify-center gap-3"><LinkBtn href="/app/appointments">{t(me?.role === "patient" ? "See my appointments" : "Appointments")}</LinkBtn>{me?.role === "patient" && <LinkBtn kind="outline" href="/app/intake">{t("Intake form")}</LinkBtn>}</div></Card>
    : step === 0 ? <Card><H2>{t("Choose a doctor")}</H2>{!doctors && <Loading />}<div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{doctors?.map((d) => <button type="button" key={d.id} onClick={() => { setId(d.id); setDay(""); setSlot(""); setStep(1); }} className={`flex items-center gap-4 rounded-2xl border p-4 text-left hover:bg-mint ${d.id === id ? "border-brand" : "border-line"}`}><Avatar name={d.full_name} /><span><b className="text-sm">{d.full_name}</b><span className="block text-xs text-soft">{lang === "bn" ? d.specialty_bn : d.title}</span><span className="mt-1 block text-xs font-bold text-ok">{t("Consultation fee")}: {fee(d)}</span><span className="block text-xs text-soft">{hoursOf(d) || t("No weekly hours listed")}</span></span></button>)}</div></Card>
    : <div className="grid gap-5 lg:grid-cols-[1fr_1.7fr_1.1fr]">
      <Card className="flex flex-col"><H2>{t("Selected doctor")}</H2>{doc && <><div className="mx-auto my-6"><Avatar name={doc.full_name} className="size-24 text-sm" /></div><p className="font-bold">{doc.full_name}</p><p className="mb-4 mt-1 text-sm text-soft">{lang === "bn" ? doc.specialty_bn : doc.title}</p>{doc.next_available && <div><Pill tone="ok">{t("AVAILABLE")}</Pill></div>}{!move && <div role="group" aria-label={t("Visit type")} className="mt-6"><p className="text-sm font-bold">{t("Visit type")}</p><div className="mt-3 flex flex-wrap gap-2">{["Consultation", "Follow-up", "Review"].map((k) => <button type="button" key={k} aria-pressed={kind === k} onClick={() => setKind(k)} className={`min-h-9 flex-1 rounded-xl px-3 text-xs font-bold ${kind === k ? "grad text-white" : "border-[1.5px] border-brand bg-card text-link"}`}>{t(k)}</button>)}</div></div>}{!move && <div role="group" aria-label={t("How would you like to meet?")} className="mt-6"><p className="text-sm font-bold">{t("How would you like to meet?")}</p><div className="mt-3 flex flex-wrap gap-2">{modes.map((k) => <button type="button" key={k} aria-pressed={mode === k} onClick={() => setMode(k)} className={`min-h-9 flex-1 rounded-xl px-3 text-xs font-bold ${mode === k ? "grad text-white" : "border-[1.5px] border-brand bg-card text-link"}`}>{t(MODES[k])}</button>)}</div>{mode !== "clinic" && <p className="mt-2 text-xs text-soft">{t(HOW[mode])}</p>}</div>}<p className="mt-auto pt-6 text-xs text-soft">{t("Consultation")}: {doc.consultation_minutes} {t("min")}{doc.fee_bdt != null && ` • ৳${Number(doc.fee_bdt).toLocaleString()}`}</p>{!move && <button type="button" onClick={() => setStep(0)} className="mt-3 w-fit text-xs font-bold text-link">{t("Change doctor")}</button>}</>}</Card>
      {step === 1 ? <><Card><H2>{t("Choose a date")}</H2><div className="mt-4 flex items-center justify-between"><b className="text-[15px] text-link">{monthText}</b><span className="flex gap-2"><Btn kind="soft" className="!px-4" aria-label="Previous month" disabled={shown <= thisMonth} onClick={() => go(-1)}>‹</Btn><Btn kind="soft" className="!px-4" aria-label="Next month" disabled={shown >= thisMonth + 2} onClick={() => go(1)}>›</Btn></span></div>
        {!slots ? <Skeleton rows={5} /> : <div className="mt-4 grid grid-cols-7 gap-y-2 text-center text-sm">{["M", "T", "W", "T", "F", "S", "S"].map((d, i) => <span key={i} aria-hidden className="pb-2 text-xs font-bold text-soft">{d}</span>)}{Array.from({ length: lead }, (_, i) => <span key={`b${i}`} />)}
          {Array.from({ length: count }, (_, i) => { const d = iso(month[0], month[1], i + 1), free = byDay[d]?.length; return <button type="button" key={d} disabled={!free} aria-pressed={d === day} aria-label={`${i + 1} ${monthText}`} onClick={() => { setDay(d); setSlot(""); }} className={`mx-auto h-10 w-full max-w-11 rounded-lg disabled:opacity-35 ${d === day ? "grad-text font-bold text-white" : free ? "font-bold hover:bg-mint" : ""}`}>{i + 1}</button>; })}</div>}</Card>
        <Card className="flex flex-col"><H2>{t("Available times")}</H2>{!day ? <p className="my-4 text-sm text-soft">{t("Pick a date to see free times.")}</p> : <div className="mb-6 mt-4 grid max-h-80 grid-cols-2 gap-3 overflow-y-auto p-1">{byDay[day]?.map((s) => <button type="button" key={s} aria-pressed={s === slot} onClick={() => setSlot(s)} className={`min-h-11 rounded-xl text-xs font-bold ${s === slot ? "grad text-white" : "border-[1.5px] border-brand bg-card text-link hover:bg-mint"}`}>{fmt(s, "time")}</button>)}</div>}{zone !== clinicTz && <p className="mt-3 text-xs text-warn">{t("Time zone")}: {zone}</p>}<Btn className="mt-auto w-full" disabled={!slot} onClick={() => setStep(2)}>{t("Continue")}</Btn></Card></>
      : <Card className="lg:col-span-2"><H2>{t("Confirm")}</H2><p className="mt-5 text-2xl font-bold">{slot && fmt(slot)}</p><p className="mt-1 text-sm text-soft">{zone}</p>
        <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">{[["Doctor", doc?.full_name], ...(patientBooking ? [["Patient", me!.profile?.full_name ?? me!.full_name], ["Mobile number", me!.profile?.phone ?? "—"]] : []), ["Consultation fee", doc ? fee(doc) : "—"], ["Payment", t("Pay at the clinic. No online payment is taken.")]].map(([l, v]) => <div key={l}><dt className="text-soft">{t(l!)}</dt><dd className="font-bold">{v}</dd></div>)}</dl>
        <p className="mt-4 rounded-xl bg-mint px-4 py-3 text-xs">{t("Cancellation: you can move or cancel a confirmed visit from the Appointments page. A cancellation can be undone for 10 minutes if the time is still free.")}</p>{!move && <p className="mt-3 text-sm"><b>{t(MODES[mode])}</b>{mode !== "clinic" && <span className="text-soft"> • {t(HOW[mode])}</span>}</p>}
        {ready && !me && <div className="mt-5 max-w-md"><Note>{t("Please sign in to finish booking. Your choice will be kept.")}</Note></div>}
        {me && me.role !== "patient" && !patient && !move && <div className="mt-5 max-w-md"><Note tone="warn">Open the patient first and choose Book from their page. <Link className="font-bold underline" href="/app/patients">Patients</Link></Note></div>}
        <div className="mt-6 flex flex-wrap gap-3">{ready && !me ? <LinkBtn href={`/login?next=${encodeURIComponent(back)}`}>{t("Sign in")}</LinkBtn> : <Btn disabled={busy || !me || (me.role !== "patient" && !patient && !move)} onClick={confirm}>{t(move ? "Confirm new time" : "Confirm appointment")}</Btn>}<Btn kind="outline" onClick={() => setStep(1)}>{t("Back")}</Btn></div></Card>}
    </div>}</Frame>;
}
