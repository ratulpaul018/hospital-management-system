"use client";
import { useState } from "react";
import { useApp, useLoad, type Row } from "@/lib/app";
import { AppHead } from "@/components/pills";
import { VisitRow } from "@/components/visit-row";
import { Avatar, Btn, Card, Empty, Err, H2, Input, Label, LinkBtn, Loading, Status } from "@/components/ui";

export default function Appointments() {
  const { t, lang, me, api, fmt, config } = useApp(); const patient = me!.role === "patient";
  const [day, setDay] = useState(() => new Intl.DateTimeFormat("en-CA", { timeZone: config?.timezone }).format(new Date()));
  const { data, error, reload } = useLoad<Row[]>(patient ? "/appointments" : `/appointments?start=${day}&end=${day}`); const [err, setErr] = useState("");
  const act = async (path: string, body: unknown) => { setErr(""); try { await api(path, { method: "POST", body }); reload(); } catch (e) { setErr((e as Error).message); } };
  const cancel = (id: string) => { if (confirm(t("Cancel this appointment?"))) act(`/appointments/${id}/status`, { status: "cancelled" }); };
  const change = (a: Row) => a.status === "confirmed" && Date.parse(a.starts_at) > Date.now() && <><LinkBtn kind="outline" href={`/book?doctor=${a.doctor_id}&move=${a.id}`}>{t("Move")}</LinkBtn><Btn kind="soft" onClick={() => cancel(a.id)}>{t("Cancel")}</Btn></>;
  if (!patient) return <><AppHead title="Appointments" sub="Daily schedule with check-in status" /><Card><div className="flex flex-wrap items-end justify-between gap-3"><Label label="Date"><Input type="date" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} /></Label>{me!.role !== "doctor" && <LinkBtn href="/app/patients">New appointment</LinkBtn>}</div><div className="mt-4"><Err text={error || err} /></div>{!data ? <Loading /> : !data.length ? <Empty>No appointments on this day.</Empty> : <ul className="divide-y divide-line">{data.map((a) => <VisitRow key={a.id} a={a}><span className="text-xs text-soft">{a.doctor}</span>{change(a)}{me!.role === "doctor" && ["checked_in", "in_consultation", "completed"].includes(a.status) && <LinkBtn kind="outline" href={`/app/visit/${a.id}`}>Open visit</LinkBtn>}</VisitRow>)}</ul>}</Card></>;
  const up = (data ?? []).filter((a) => a.status === "confirmed" && Date.parse(a.starts_at) > Date.now()).reverse(), past = (data ?? []).filter((a) => !up.includes(a));
  const row = (a: Row) => <li key={a.id} className="flex flex-wrap items-center gap-4 py-4"><Avatar name={a.doctor} /><span className="min-w-0 flex-1"><b className="text-sm">{a.doctor}</b><span className="block text-xs text-soft">{lang === "bn" ? a.specialty_bn : a.specialty} • {fmt(a.starts_at)} • #{a.serial_no}</span></span><Status s={a.status} />{change(a)}{a.status === "completed" && !a.reviewed && <span role="group" aria-label={t("Rate this visit")} className="text-xl">{[1, 2, 3, 4, 5].map((n) => <button type="button" key={n} aria-label={`${n} / 5`} title={`${n} / 5`} onClick={() => act(`/appointments/${a.id}/review`, { rating: n })} className="px-0.5 text-amber-600 hover:scale-125">☆</button>)}</span>}</li>;
  return <><AppHead title="Appointments" sub="Upcoming visits, reminders and shared reports" /><Err text={error || err} /><Card><div className="flex flex-wrap items-center justify-between gap-3"><H2>{t("UPCOMING VISITS")}</H2><LinkBtn href="/book">{t("Book appointment")}</LinkBtn></div>{!data ? <Loading /> : up.length ? <ul className="divide-y divide-line">{up.map(row)}</ul> : <Empty>{t("You have no upcoming visits.")}</Empty>}</Card>{!!past.length && <Card className="mt-5"><H2>{t("Past visits")}</H2><ul className="divide-y divide-line">{past.map(row)}</ul></Card>}</>;
}
