"use client";
import Link from "next/link";
import { useState } from "react";
import { clock, useApp, useLoad, type Row } from "@/lib/app";
import { AppHead } from "@/components/pills";
import { OwnMedicines } from "@/components/own-medicines";
import { ModePill } from "@/components/visit-row";
import { Area, Btn, Card, Check, Empty, Err, H2, Label, LinkBtn, Loading, Note, Pill } from "@/components/ui";

const FEEL = [["better", "Better"], ["same", "The same"], ["worse", "Worse"]] as const;
/** One question about how the patient is, a day after the visit. */
function CheckIn({ k, reload }: { k: Row; reload: () => void }) {
  const { t, api, fmt, emergency } = useApp(); const [answer, setAnswer] = useState<string>(k.answer ?? ""); const [note, setNote] = useState(""); const [open, setOpen] = useState(!k.answer); const [msg, setMsg] = useState<Row>(null); const [err, setErr] = useState("");
  async function send(e: React.FormEvent) { e.preventDefault(); setErr(""); try { setMsg(await api(`/me/check-ins/${k.id}`, { method: "POST", body: { answer, note } })); setNote(""); setOpen(false); reload(); } catch (x) { setErr((x as Error).message); } }
  return <Card><H2>{t("How are you after your visit?")}</H2><p className="mt-1 text-sm text-soft">{k.doctor} • {fmt(k.starts_at, "date")}</p>
    {msg && <div className="mt-4"><Note tone={msg.warning ? "bad" : "ok"}>{msg.warning ? <b>{msg.warning}</b> : <>{t("Thank you. Your answer is saved.")} {msg.case_ref && <>{t("A doctor or nurse will look at it. Case number:")} #{msg.case_ref}</>}</>}</Note></div>}
    {open ? <form onSubmit={send} className="mt-4 space-y-4"><div role="group" aria-label={t("How are you after your visit?")} className="flex flex-wrap gap-2">{FEEL.map(([v, l]) => <button type="button" key={v} aria-pressed={answer === v} onClick={() => setAnswer(v)} className={`min-h-11 flex-1 rounded-xl px-4 text-sm font-bold ${answer === v ? "grad text-white" : "border-[1.5px] border-brand bg-card text-link hover:bg-mint"}`}>{t(l)}</button>)}</div>
      <Label label={t("Anything you want to add? (optional)")}><Area rows={2} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} /></Label><Err text={err} /><Btn type="submit" disabled={!answer}>{t("Send")}</Btn></form>
    : <p className="mt-4 flex flex-wrap items-center gap-3 text-sm"><Pill>{t(FEEL.find(([v]) => v === answer)?.[1] ?? "")}</Pill><button type="button" className="font-bold text-link underline" onClick={() => setOpen(true)}>{t("Something changed")}</button></p>}
    <p className="mt-4 text-xs text-soft">{t("In an emergency do not wait for a reply. Call")} {emergency}.</p></Card>;
}

export default function Care() {
  const { t, lang, me, api, fmt } = useApp(); const { data: d, error, reload } = useLoad(me?.patient_id ? "/me/care" : null, 60000); const [err, setErr] = useState("");
  const act = async (path: string, method: string, body: unknown) => { setErr(""); try { await api(path, { method, body }); } catch (e) { setErr((e as Error).message); } reload(); };
  const head = <AppHead title="My care" sub="Medicines, check-ins and next steps after your visit" />;
  if (!me?.patient_id) return <>{head}<Card><p className="mb-4 text-sm">{t("Complete your patient profile first.")}</p><LinkBtn href="/app/settings">{t("Settings")}</LinkBtn></Card></>;
  if (!d) return <>{head}{error ? <Err text={error} /> : <Loading />}</>;
  const live = (m: Row) => Date.parse(m.ends_at) > Date.now(), today = d.medicines.flatMap((m: Row) => m.today.map((x: Row) => ({ ...x, m }))).sort((a: Row, b: Row) => a.due_at.localeCompare(b.due_at));
  return <>{head}<div className="space-y-5"><Err text={error || err} />{d.check_ins.map((k: Row) => <CheckIn key={k.id} k={k} reload={reload} />)}
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_320px]"><div className="space-y-5">
      <Card><H2>{t("Today's medicines")}</H2>{!d.verified && <div className="my-4"><p className="mb-3 text-sm">{t("Confirm your identity to see the medicines your doctor prescribed.")}</p><LinkBtn href="/app/settings">{t("Verify identity")}</LinkBtn></div>}{!today.length ? <Empty>{t("No medicine reminders for today.")}</Empty> : <ul className="mt-2 divide-y divide-line">{today.map((x: Row) => <li key={x.m.id + x.due_at} className="flex flex-wrap items-center gap-4 py-3 text-sm"><b className="w-20 shrink-0">{fmt(x.due_at, "time")}</b><span className="min-w-40 flex-1"><b>{x.m.medicine}</b><span className="block text-xs text-soft">{x.m.dose}{x.m.instructions && ` • ${x.m.instructions}`}</span></span><Check checked={!!x.taken_at} disabled={!x.taken_at && Date.parse(x.due_at) > Date.now() + 72e5} onChange={(e) => act(`/me/medicines/${x.m.id}/taken`, "POST", { due_at: x.due_at, taken: e.target.checked })}>{t("Taken")}</Check></li>)}</ul>}</Card>
      <OwnMedicines list={d.medicines.filter((m: Row) => m.own && live(m))} reload={reload} />
      {d.medicines.some((m: Row) => !m.own && live(m)) && <Card><H2>{t("Reminder settings")}</H2>{!d.messaging && <div className="mt-3"><Note tone="warn">{t("You get no reminder emails, because messages are off in Settings.")} <Link className="font-bold underline" href="/app/settings">{t("Settings")}</Link></Note></div>}<ul className="mt-2 divide-y divide-line">{d.medicines.filter((m: Row) => !m.own && live(m)).map((m: Row) => <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"><span><b>{m.medicine}</b><span className="block text-xs text-soft">{m.times.map((x: string) => clock(x, lang)).join(", ")} • {t("until")} {fmt(m.ends_at, "date")} • {m.doctor}</span></span><Check checked={m.is_on} onChange={(e) => act(`/me/medicines/${m.id}`, "PUT", { is_on: e.target.checked })}>{t("Remind me")}</Check></li>)}</ul></Card>}
      {d.medicines.some((m: Row) => !m.own) && <p className="text-xs text-soft">{t("Your doctor chose these medicines and times. Do not change or stop a medicine without asking your doctor.")}</p>}</div>
    <div className="space-y-5"><Card><H2>{t("Next visit")}</H2>{d.next_visit ? <div className="my-3 space-y-2 text-sm"><p><b>{d.next_visit.doctor}</b><span className="block text-soft">{fmt(d.next_visit.starts_at)}</span></p><ModePill mode={d.next_visit.mode} /></div> : <Empty>{t("You have no upcoming visits.")}</Empty>}
        {d.follow_ups.map((f: Row) => <p key={f.id} className="mb-3 text-sm">{t("Follow-up")}: <Link className="font-bold text-link underline" href={`/book?doctor=${f.doctor_id}`}>{f.doctor}, {fmt(f.due_date, "date")}</Link></p>)}<LinkBtn kind={d.next_visit ? "outline" : "primary"} href={d.next_visit ? "/app/appointments" : "/book"}>{t(d.next_visit ? "View details" : "Book an appointment")}</LinkBtn></Card>
      <Card><H2>{t("Questions")}</H2><p className="my-3 text-sm text-soft">{d.questions.unread ? `${t("New answers")}: ${d.questions.unread}` : d.questions.waiting ? `${t("Waiting for an answer")}: ${d.questions.waiting}` : t("Ask your doctor, the clinic staff or the administration.")}</p><LinkBtn href="/app/messages">{t(d.questions.unread ? "Open" : "Ask a question")}</LinkBtn></Card>
      <Card><H2>{t("Recent reports")}</H2>{d.reports.length ? <ul className="my-3 space-y-2 text-sm">{d.reports.map((r: Row) => <li key={r.id}><b>{r.title}</b>{!r.viewed_at && <> <Pill tone="ok">{t("New")}</Pill></>}<span className="block text-xs text-soft">{fmt(r.created_at, "date")}</span></li>)}</ul> : <Empty>{t("No reports have been shared yet.")}</Empty>}<LinkBtn kind="outline" href="/app/records">{t("Reports")}</LinkBtn></Card></div></div></div></>;
}
