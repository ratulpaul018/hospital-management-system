"use client";
import Link from "next/link";
import { useState } from "react";
import { useApp, useLoad, type Row } from "@/lib/app";
import { AppHead } from "@/components/pills";
import { Btn, Card, Empty, Err, Loading, Pill } from "@/components/ui";
export default function FollowUps() {
  const { t, api, fmt } = useApp(); const { data, error, reload } = useLoad<Row[]>("/clinical/follow-ups"); const [err, setErr] = useState(""); const [busy, setBusy] = useState("");
  const done = async (id: string) => { setErr(""); setBusy(id); try { await api(`/clinical/follow-ups/${id}/done`, { method: "POST" }); reload(); } catch (e) { setErr((e as Error).message); } setBusy(""); };
  const today = new Date().toISOString().slice(0, 10);
  return <><AppHead title="Follow-ups" sub="Patients you asked to see again. Add one from the visit page." /><Err text={error || err} />
    <Card>{!data ? !error && <Loading /> : !data.length ? <Empty>{t("No follow-ups are waiting.")}</Empty> : <ul className="divide-y divide-line">{data.map((f) => <li key={f.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"><span className="min-w-0"><Link className="font-bold text-link underline" href={`/app/patients/${f.patient_id}`}>{f.patient}</Link> • {fmt(f.due_date, "date")} {f.due_date < today && <Pill tone="warn">{t("Overdue")}</Pill>}{f.note && <span className="mt-1 block text-soft">{f.note}</span>}</span><Btn kind="outline" disabled={busy === f.id} onClick={() => done(f.id)}>{t("Mark done")}</Btn></li>)}</ul>}</Card></>;
}
