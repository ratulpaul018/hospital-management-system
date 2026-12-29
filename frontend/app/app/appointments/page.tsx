"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useApp, useLoad, type Row } from "@/lib/app";
import { DAYS, isClosed, weekdayOf } from "@/lib/labels";
import { AppHead } from "@/components/pills";
import { useCancel } from "@/components/cancel-dialog";
import { JoinCall, ModePill, VisitRow } from "@/components/visit-row";
import { byDoctor, useVisitActions } from "@/components/visit-actions";
import { Avatar, Btn, Card, Empty, Err, H2, Input, Label, LinkBtn, Note, Pill, Select, Skeleton, Status } from "@/components/ui";

export default function Appointments() {
  const { t, lang, me, api, fmt, config } = useApp(); const patient = me!.role === "patient", router = useRouter();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: config?.timezone }).format(new Date());
  const [day, setDay] = useState(today); const [doctor, setDoctor] = useState(""); const [find, setFind] = useState("");
  const { data: doctors } = useLoad<Row[]>(patient ? null : "/public/doctors");
  const { data, error, reload } = useLoad<Row[]>(patient ? "/appointments" : `/appointments?start=${day}&end=${day}`, 60000); const [err, setErr] = useState(""); const { buttons, finish, bar } = useVisitActions(reload);
  const act = async (path: string, body: unknown) => { setErr(""); try { await api(path, { method: "POST", body }); reload(); } catch (e) { setErr((e as Error).message); } };
  const cancelling = useCancel(reload);
  const change = (a: Row) => a.status === "confirmed" && Date.parse(a.starts_at) > Date.now() && <><LinkBtn kind="outline" href={`/app/book?doctor=${a.doctor_id}&move=${a.id}`}>{t("Move")}</LinkBtn><Btn kind="soft" onClick={() => cancelling.ask(a)}>{t("Cancel")}</Btn></>;
  const start = async (a: Row) => { setErr(""); try { await api(`/appointments/${a.id}/status`, { method: "POST", body: { status: "checked_in" } }); router.push(`/app/visit/${a.id}`); } catch (e) { setErr((e as Error).message); } };
  const call = (a: Row) => me!.role === "doctor" && a.mode !== "clinic" && <><JoinCall a={a} />{a.status === "confirmed" && Date.parse(a.starts_at) < Date.now() + 9e5 && <Btn kind="outline" onClick={() => start(a)}>{t("Start visit")}</Btn>}</>;
  if (!patient) {
    const desk = me!.role !== "doctor", digits = find.replace(/\D/g, "").replace(/^(88)?0/, ""), text = find.trim().toLowerCase();
    const shown = (data ?? []).filter((a) => (!doctor || a.doctor_id === doctor) && (!text || a.patient.toLowerCase().includes(text) || (!!digits && (a.phone ?? "").replace(/\D/g, "").includes(digits))));
    const shift = (n: number) => setDay(new Date(Date.parse(`${day}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10));
    return <><AppHead title="Appointments" sub="Daily schedule with check-in status" /><Card><div className="flex flex-wrap items-end gap-3"><Label label={t("Date")}><Input type="date" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} /></Label>
      <Btn kind="soft" onClick={() => shift(-1)}>‹ {t("Prev")}</Btn><Btn kind="outline" onClick={() => setDay(today)}>{t("Today")}</Btn><Btn kind="soft" onClick={() => shift(1)}>{t("Next")} ›</Btn>
      {desk && <><Label label={t("Doctor")}><Select value={doctor} onChange={(e) => setDoctor(e.target.value)}><option value="">{t("All doctors")}</option>{doctors?.map((d) => <option key={d.id} value={d.id}>{d.full_name}</option>)}</Select></Label><Label className="min-w-44 flex-1" label={t("Search by name or phone")}><Input type="search" value={find} onChange={(e) => setFind(e.target.value)} /></Label><LinkBtn href="/app/patients?for=appointment">{t("New appointment")}</LinkBtn></>}</div>
      <div className="mt-4"><Err text={error || err} />{bar}{cancelling.dialog}</div>{!data ? !error && <Skeleton /> : !shown.length ? <>{isClosed(config, day) && <div className="mt-4"><Note tone="warn">{t("The clinic is closed on this day")} ({t(DAYS[weekdayOf(day)])}).</Note></div>}<Empty>{t(data.length ? "No appointments match." : "No appointments on this day.")}</Empty></> : byDoctor(shown).map(([id, name, rows]) => <section key={id} className="mt-4"><h3 className="border-b border-line pb-2 text-sm font-bold text-link">{name}</h3><ul className="divide-y divide-line">{rows.map((a) => <VisitRow key={a.id} a={a}>{call(a)}{buttons(a)}{change(a)}{!desk && ["checked_in", "in_consultation", "completed"].includes(a.status) && <><LinkBtn kind="outline" href={`/app/visit/${a.id}`}>{t("Open visit")}</LinkBtn>{finish(a)}</>}</VisitRow>)}</ul></section>)}</Card></>;
  }
  const up = (data ?? []).filter((a) => ["confirmed", "checked_in", "in_consultation"].includes(a.status) && Date.parse(a.ends_at) > Date.now()).reverse(), past = (data ?? []).filter((a) => !up.includes(a));
  const row = (a: Row) => <li key={a.id} className="flex flex-wrap items-center gap-4 py-4"><Avatar name={a.doctor} /><span className="min-w-0 flex-1"><b className="text-sm">{a.doctor}</b><span className="block text-xs text-soft">{lang === "bn" ? a.specialty_bn : a.specialty} • {fmt(a.starts_at)} • #{a.serial_no}</span></span><ModePill mode={a.mode} />{a.status === "confirmed" && Date.parse(a.ends_at) <= Date.now() ? <Pill>{t("Time passed")}</Pill> : <Status s={a.status} />}<JoinCall a={a} />{change(a)}{a.status === "completed" && !a.reviewed && <span role="group" aria-label={t("Rate this visit")} className="text-xl">{[1, 2, 3, 4, 5].map((n) => <button type="button" key={n} aria-label={`${n} / 5`} title={`${n} / 5`} onClick={() => act(`/appointments/${a.id}/review`, { rating: n })} className="px-0.5 text-amber-600 hover:scale-125">☆</button>)}</span>}</li>;
  return <><AppHead title="Appointments" sub="Upcoming visits, reminders and shared reports" /><Err text={error || err} />{cancelling.dialog}<Card><div className="flex flex-wrap items-center justify-between gap-3"><H2>{t("Upcoming visits")}</H2><LinkBtn href="/book">{t("Book appointment")}</LinkBtn></div>{!data ? !error && <Skeleton /> : up.length ? <ul className="divide-y divide-line">{up.map(row)}</ul> : <Empty>{t("You have no upcoming visits.")}</Empty>}</Card><Card className="mt-5"><H2>{t("Past visits")}</H2>{!data ? !error && <Skeleton /> : past.length ? <ul className="divide-y divide-line">{past.map(row)}</ul> : <Empty>{t("No past visits yet.")}</Empty>}</Card></>;
}
