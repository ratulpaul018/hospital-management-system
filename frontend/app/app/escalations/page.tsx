"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { useApp, useLoad, type Row } from "@/lib/app";
import { AppHead } from "@/components/pills";
import { Transcript } from "@/components/transcript";
import { Area, Btn, Card, Empty, Err, Label, Loading, Pill } from "@/components/ui";
function Case({ e, reload, now }: { e: Row; reload: () => void; now: number }) {
  const { t, api, fmt } = useApp(); const [text, setText] = useState(""); const [err, setErr] = useState(""); const [chat, setChat] = useState(false); const [busy, setBusy] = useState(false); const mins = Math.round((Date.parse(e.sla_due_at) - now) / 60000);
  const late = e.status !== "resolved" && (mins < 0 || (e.status === "open" && e.level > 1));
  const span = (m: number) => m < 120 ? `${m} ${t("min")}` : m < 2880 ? `${Math.floor(m / 60)} ${t("hours")}` : `${Math.floor(m / 1440)} ${t("days")}`;
  const run = async (f: () => Promise<unknown>) => { setErr(""); setBusy(true); try { await f(); } catch (x) { setErr((x as Error).message); } setBusy(false); reload(); };
  return <Card className={e.status === "open" ? (e.urgency === "emergency" ? "!border-2 !border-red-600" : "!border-2 !border-amber-500") : ""}><div className="flex flex-wrap items-center justify-between gap-3"><p className="flex flex-wrap items-center gap-3 font-bold">{t("Case")} #{e.ref}<Pill tone={e.urgency === "emergency" ? "bad" : "warn"}>{t(e.urgency === "emergency" ? "Emergency" : "Urgent")}</Pill>{late && <Pill tone="bad">{t("Overdue")}</Pill>}{e.status === "acknowledged" && <Pill tone="ok">{t(e.mine ? "Taken by you" : "Taken")}</Pill>}</p>
      {e.status !== "resolved" && <b className={`text-sm ${mins < 0 ? "text-bad" : ""}`}>{mins < 0 ? `${t(e.status === "open" ? "Waiting too long by" : "Not resolved, late by")} ${span(-mins)}` : e.status === "open" ? `${t(e.level > 1 ? "Next alert in" : "Respond within")} ${mins} ${t("min")}` : ""}</b>}</div>
    <p className="mt-3 text-sm">{e.patient_id ? <>{t("Patient")}: <Link className="font-bold text-link underline" href={`/app/patients/${e.patient_id}`}>{e.patient}</Link> • {e.phone ? <a href={`tel:${e.phone}`} className="font-bold text-link">{e.phone}</a> : t("No phone number")}</> : t("Website visitor, not signed in. There is no phone number, so reply in the chat.")} <span className="text-soft">• {fmt(e.created_at)}</span></p><p className="mt-1 text-xs text-soft">{t("Detected by")} {t(e.detected_by === "model" ? "language model" : "safety rules")}: {e.matched.map((m: string) => m.replaceAll("_", " ")).join(", ")}{e.level > 1 && ` • ${t("Alerts sent")}: ${e.level}`}</p>
    <blockquote className="mt-3 space-y-1.5 rounded-xl bg-page p-4 text-sm">{e.messages.map((m: string, i: number) => <p key={i}>“{m}”</p>)}</blockquote><div className="mt-4 space-y-4"><Err text={err} />{e.status === "open" && <Btn kind="danger" disabled={busy} onClick={() => run(() => api(`/escalations/${e.id}/acknowledge`, { method: "POST" }))}>{t("I am taking this case")}</Btn>}{e.status !== "open" && e.acknowledged_name && <p className="text-sm text-soft">{t("Taken by")} {e.acknowledged_name}, {fmt(e.acknowledged_at)}</p>}
      {e.status === "acknowledged" && <form onSubmit={(x) => { x.preventDefault(); run(() => api(`/escalations/${e.id}/resolve`, { method: "POST", body: { text } })); }}><Label label={`${t("What was done?")} *`}><Area required value={text} onChange={(x) => setText(x.target.value)} /></Label><div className="mt-3 flex flex-wrap gap-3"><Btn type="submit" disabled={busy}>{t("Resolve case")}</Btn>{e.mine && <Btn kind="outline" disabled={busy} onClick={() => confirm(t("Hand this case back? Every doctor and nurse is alerted again.")) && run(() => api(`/escalations/${e.id}/release`, { method: "POST" }))}>{t("Hand back")}</Btn>}</div></form>}{e.resolution && <p className="rounded-xl bg-okbg p-4 text-sm"><b>{t("What was done?")}</b> {e.resolution}</p>}
      {e.conversation_id && (e.status === "open" ? <p className="text-xs text-soft">{t("Take the case to open the chat and reply.")}</p> : <><Btn kind="soft" className="block" onClick={() => setChat(!chat)}>{t(chat ? "Hide chat" : "Open chat")}</Btn>{chat && <Transcript id={e.conversation_id} />}</>)}</div></Card>;
}
/** The administrator's and front desk's list: metadata only. */
function Summary({ e }: { e: Row }) {
  const { t, fmt } = useApp();
  return <Card><p className="flex flex-wrap items-center gap-3 font-bold">{t("Case")} #{e.ref}<Pill tone={e.urgency === "emergency" ? "bad" : "warn"}>{t(e.urgency === "emergency" ? "Emergency" : "Urgent")}</Pill><Pill tone={e.status === "open" ? "warn" : "ok"}>{t(e.status === "open" ? "Open" : e.status === "resolved" ? "Resolved" : "Taken")}</Pill></p>
    <p className="mt-3 text-sm text-soft">{fmt(e.created_at)}{e.hospital && ` • ${e.hospital}`}</p></Card>;
}
export default function Escalations() { return <Suspense fallback={null}><List /></Suspense>; }
function List() {
  const { t, me } = useApp(); const brief = me!.role === "admin" || me!.role === "receptionist"; const ref = useSearchParams().get("case"); const [tab, setTab] = useState("active"); const { data, error, reload } = useLoad<Row[]>(`/escalations${brief ? "/summary" : ""}?status=${tab}`, 10000); const [now, setNow] = useState(() => Date.now()); useEffect(() => { const i = setInterval(() => setNow(Date.now()), 15000); return () => clearInterval(i); }, []);
  const [shown, setShown] = useState("");
  // Opened from a notification: scroll to that case, looking among the resolved ones if it is no longer active.
  useEffect(() => {
    if (!ref || !data || shown === ref) return;
    const box = document.getElementById(`case-${ref}`);
    if (box) { box.scrollIntoView({ block: "center" }); setShown(ref); } else if (tab === "active") setTab("resolved");
  }, [ref, data, shown, tab]);
  return <><AppHead title="Clinical escalations" sub="Every case is owned by a clinician. The AI cannot close or downgrade a case." /><div className="mb-5 flex gap-3">{["active", "resolved"].map((x) => <Btn key={x} kind={tab === x ? "primary" : "outline"} aria-pressed={tab === x} onClick={() => setTab(x)}>{t(x === "active" ? "Active" : "Resolved")}</Btn>)}</div><Err text={error} />{!data ? !error && <Loading /> : !data.length ? <Card><Empty>{t("No cases here.")}</Empty></Card> : <div className="space-y-5">{data.map((e) => <div key={e.id} id={`case-${e.ref}`} className={String(e.ref) === ref ? "rounded-2xl ring-4 ring-teal" : ""}>{brief ? <Summary e={e} /> : <Case e={e} reload={reload} now={now} />}</div>)}</div>}</>;
}
