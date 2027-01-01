"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { useApp, useLoad, type Row } from "@/lib/app";
import { ROLE } from "@/lib/labels";
import { drName } from "@/lib/doctor";
import { AppHead } from "@/components/pills";
import { hours, money, OpenHours, Tel } from "@/components/places";
import { Avatar, Btn, Card, Empty, Err, H2, Input, Label, LinkBtn, Loading, Pill, Skeleton, Stat, Status, Table } from "@/components/ui";

/** One hospital on one page. The server lets in administrators, and a manager for their own hospital only. */
export default function HospitalPage() {
  const { id } = useParams<{ id: string }>(); const { t, lang, me, fmt } = useApp(); const allowed = me!.role === "admin" || me!.is_manager;
  const { data: h, error } = useLoad(allowed ? `/manage/hospitals/${id}` : null, 60000);
  const { data: doctors, error: de } = useLoad<Row[]>(allowed ? `/manage/hospitals/${id}/doctors` : null);
  const [picked, setPicked] = useState(""); const today: string = h?.today ?? "", day = picked || today;
  const { data: visits, error: ve } = useLoad<Row[]>(h ? `/manage/hospitals/${id}/appointments?day=${day}` : null, 60000);
  const shift = (n: number) => setPicked(new Date(Date.parse(`${day}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10));
  const back = <Link href="/app/hospitals" className="mb-4 inline-flex min-h-10 items-center text-sm font-bold text-link hover:underline">← {t("All hospitals")}</Link>;
  if (!allowed) return <Card><Empty>{t("Your role does not allow this action.")}</Empty></Card>;
  if (!h) return <><AppHead title="Hospital" sub="Doctors, staff and appointments of one hospital" />{back}<Card>{error ? <Err text={error} /> : <Skeleton rows={6} />}</Card></>;
  return <><AppHead title={h.name} sub={`${h.area}, ${h.city}, ${h.country}`} />{back}<div className="space-y-5"><Err text={error || de || ve} />
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"><Stat main icon="calendar" label={t("Visits today")} value={h.visits_today} hint={h.waiting_today ? `${h.waiting_today} ${t("not checked in yet")}` : undefined} /><Stat icon="calendar" label={t("Next 7 days")} value={h.visits_week} /><Stat icon="user" label={t("Active doctors")} value={h.doctors} /><Stat icon="users" label={t("Staff")} value={h.staff.length} /></div>
    <div className="grid gap-5 lg:grid-cols-2">
      <Card><div className="flex flex-wrap items-start justify-between gap-3"><H2>{t("About this hospital")}</H2><span className="flex flex-wrap gap-2"><Pill tone={h.verified_at ? "ok" : "warn"}>{t(h.verified_at ? "Verified" : "Not verified yet")}</Pill>{!h.is_active && <Pill tone="warn">{t("Hidden")}</Pill>}</span></div>
        <div className="mt-3 space-y-1.5 break-words text-sm"><OpenHours h={h} />{h.address && <p>{t("Address")}: {h.address}</p>}<Tel label={t("Phone")} number={h.phone} /><p className="text-xs text-soft">{t(h.online_booking ? "Patients can book online" : "This hospital takes appointments by phone.")} • {h.timezone}</p></div>
        <LinkBtn kind="outline" className="mt-4" href={`/app/hospitals?hospital=${h.id}`}>{t("Edit hospital and doctors")}</LinkBtn></Card>
      <Card><H2>{t("Staff")} ({h.staff.length})</H2>{!h.staff.length ? <Empty>{t("No staff work here yet.")}</Empty> : <ul className="mt-2 max-h-72 divide-y divide-line overflow-y-auto">{h.staff.map((s: Row) => <li key={s.id} className="flex items-center gap-3 py-3"><Avatar name={s.name} className="size-9 text-xs" /><span className="min-w-0 flex-1 break-words text-sm font-bold">{s.name}<span className="block text-xs font-normal text-soft">{t(ROLE[s.role])}{s.is_manager && ` • ${t("Manager")}`}</span></span>{!s.is_active && <Pill tone="bad">{t("Disabled")}</Pill>}</li>)}</ul>}</Card></div>
    <Card><H2>{t("Doctors")}{doctors && ` (${doctors.length})`}</H2><div className="mt-3">{!doctors ? !de && <Skeleton rows={4} /> : !doctors.length ? <Empty>{t("No doctors sit here yet.")}</Empty> : <Table head={["Name", "Consultation fee", "Weekly shifts", "Status"]}>{doctors.map((d) => <tr key={d.id}><td className="min-w-40 break-words font-bold">{drName(d.full_name)}<span className="block text-xs font-normal text-soft">{d.specialty}</span></td><td className="whitespace-nowrap">{money(d.fee, h.currency, t("Not set"))}</td><td className="min-w-48 text-xs">{d.schedule.length ? hours(d.schedule, lang) : t("No shifts yet")}</td><td><span className="flex flex-wrap gap-1.5">{!(d.is_active && d.doctor_active) && <Pill tone="warn">{t("Not sitting here now")}</Pill>}<Pill tone={d.licence_checked_at ? "ok" : "warn"}>{t(d.licence_checked_at ? "Licence checked" : "Licence not checked")}</Pill></span></td></tr>)}</Table>}</div></Card>
    <Card><div className="flex flex-wrap items-end gap-3"><div className="min-w-40 flex-1 self-center"><H2>{t("Appointments")}{visits && ` (${visits.length})`}</H2></div><Label label={t("Date")}><Input type="date" value={day} onChange={(e) => e.target.value && setPicked(e.target.value)} /></Label><Btn kind="soft" onClick={() => shift(-1)}>‹ {t("Prev")}</Btn><Btn kind="outline" onClick={() => setPicked("")}>{t("Today")}</Btn><Btn kind="soft" onClick={() => shift(1)}>{t("Next")} ›</Btn></div>
      <div className="mt-3">{!visits ? !ve && <Loading /> : !visits.length ? <Empty>{t("No appointments on this day.")}</Empty> : <Table head={["Time", "Patient", "Doctor", "Status"]}>{visits.map((a) => <tr key={a.id}><td className="whitespace-nowrap">{fmt(a.starts_at, "time", h.timezone)} <span className="text-xs text-soft">#{a.serial_no}</span></td><td className="min-w-32 break-words"><Link className="font-bold hover:underline" href={`/app/patients/${a.patient_id}`}>{a.patient}</Link></td><td className="min-w-32 break-words">{drName(a.doctor)}</td><td><Status s={a.status} /></td></tr>)}</Table>}</div></Card></div></>;
}
