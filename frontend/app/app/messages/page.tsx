"use client";
import { useEffect, useRef, useState } from "react";
import { useApp, useLoad, type Row } from "@/lib/app";
import { AppHead } from "@/components/pills";
import { Btn, Card, Empty, Err, LinkBtn, Note, Pill } from "@/components/ui";

const SIDES: Record<string, [string, string]> = { doctor: ["", "Doctor"], staff: ["Clinic staff", "Nurses and front desk"], admin: ["Administration", "Bills, certificates and complaints"] };
const keyOf = (c: Row) => c.doctor_id ?? c.side;
export default function Messages() {
  const { t, me, api, fmt, emergency } = useApp(); const patient = me!.role === "patient"; const [pid, setPid] = useState(me!.patient_id ?? ""); const [to, setTo] = useState(""); const [text, setText] = useState(""); const [err, setErr] = useState(""); const [warn, setWarn] = useState("");
  const { data: threads, reload: rt } = useLoad<Row[]>(patient ? null : "/messages", 20000); const { data: contacts, error: ce, reload: rc } = useLoad<Row[]>(patient && pid ? "/me/contacts" : null, 20000);
  const who = contacts?.find((c) => keyOf(c) === to), query = who ? `?side=${who.side}${who.doctor_id ? `&doctor_id=${who.doctor_id}` : ""}` : "", path = pid && (!patient || who) ? `/messages/${pid}${query}` : null;
  const { data, error, reload } = useLoad<Row[]>(path, 10000); const end = useRef<HTMLDivElement>(null);
  useEffect(() => { const p = new URLSearchParams(location.search); if (patient) setTo(p.get("to") ?? ""); else setPid(p.get("patient") ?? ""); }, [patient]);
  useEffect(() => { if (!to && contacts?.length) setTo(keyOf([...contacts].sort((a, b) => b.unread - a.unread || String(b.last_at ?? "").localeCompare(String(a.last_at ?? "")))[0])); }, [to, contacts]);
  const n = data?.length; useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [n]);
  const pick = (f: () => void) => { f(); setWarn(""); setErr(""); };
  async function run(f: () => Promise<Row>) { setErr(""); try { setWarn((await f()).warning ?? ""); reload(); rt(); rc(); return true; } catch (x) { setErr((x as Error).message); return false; } }
  async function send(e: React.FormEvent) { e.preventDefault(); if (await run(() => api(`/messages/${pid}`, { method: "POST", body: { text, side: who?.side, doctor_id: who?.doctor_id } }))) setText(""); }
  const row = (key: string, on: boolean, title: string, sub: string, count: number, click: () => void) => <button type="button" key={key} aria-pressed={on} onClick={() => pick(click)} className={`flex w-full items-center justify-between gap-2 rounded-xl p-3 text-left text-sm ${on ? "bg-mint font-bold" : "hover:bg-page"}`}><span>{title}<span className="block text-xs font-normal text-soft">{sub}</span></span>{count > 0 && <Pill>{count}</Pill>}</button>;
  const open = !patient && data?.some((m) => m.from_patient && !m.answered_at);
  return <><AppHead title="Messages" sub={patient ? "Choose who you want to ask. Only they can read it." : "Questions from patients to you or your team"} />{patient && !pid ? <Card><p className="mb-4 text-sm">{t("Complete your patient profile first.")}</p><LinkBtn href="/app/settings">{t("Settings")}</LinkBtn></Card> : <div className="grid gap-5 lg:grid-cols-[260px_1fr]">
    <Card className="!p-3">{patient ? <><Err text={ce} />{contacts?.map((c) => row(keyOf(c), keyOf(c) === to, c.name ?? t(SIDES[c.side][0]), t(SIDES[c.side][1]), c.unread, () => setTo(keyOf(c))))}</> : !threads?.length ? <Empty>{t("No messages yet.")}</Empty> : threads.map((x) => row(x.patient_id, pid === x.patient_id, x.full_name, `${fmt(x.last_at)}${x.waiting ? ` • ${x.waiting} waiting` : ""}`, x.unread, () => setPid(x.patient_id)))}</Card>
    <Card>{!path ? <Empty>{t("Choose a conversation.")}</Empty> : <><div role="log" className="h-[48vh] min-h-64 space-y-3 overflow-y-auto pr-1">{data && !data.length && <Empty>{t("No messages yet.")}</Empty>}{data?.map((m) => { const mine = m.from_patient === patient; return <div key={m.id} className={mine ? "flex justify-end" : ""}><div className="max-w-[80%]"><p className={`mb-1 text-xs text-soft ${mine ? "text-right" : ""}`}>{m.sender} • {fmt(m.created_at)}</p><div className={`whitespace-pre-line rounded-2xl px-4 py-3 text-sm ${mine ? "grad-text text-white" : "border border-line bg-mint"}`}>{m.body}</div></div></div>; })}<div ref={end} /></div>
      <div className="mt-3 space-y-3">{warn && <Note tone="bad"><b>{warn}</b></Note>}<Err text={error || err} />{who && !who.available ? <Note tone="warn">{t("Nobody can answer here at the moment. Please choose someone else.")}</Note> : <form onSubmit={send} className="flex flex-wrap gap-2"><input aria-label={t("Write a message...")} placeholder={t("Write a message...")} required maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} className="min-h-11 min-w-40 flex-1 rounded-xl border border-line px-4 text-sm" /><Btn type="submit">{t("Send")}</Btn>{open && <Btn kind="soft" onClick={() => run(() => api(`/messages/${pid}/answered`, { method: "POST" }))}>No answer needed</Btn>}</form>}{patient && <p className="text-xs text-soft">{t("For emergencies do not use messages. Call")} {emergency}.</p>}</div></>}</Card></div>}</>;
}
