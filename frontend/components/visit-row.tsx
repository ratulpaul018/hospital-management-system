"use client";
import Link from "next/link";
import { useState } from "react";
import { useApp, type Row } from "@/lib/app";
import { drName } from "@/lib/doctor";
import { Icon } from "@/components/icons";
import { Avatar, Status } from "@/components/ui";

export const MODES = { clinic: "At the clinic", phone: "Phone call", video: "Video call" } as const;
export function ModePill({ mode }: { mode?: string }) {
  const { t } = useApp();
  return mode === "phone" || mode === "video" ? <span className="inline-flex items-center gap-1.5 rounded-full bg-mint px-3 py-1.5 text-[11px] font-bold text-link"><Icon name={mode} className="size-4" />{t(MODES[mode])}</span> : null;
}
/** The Meet link, for the doctor and the patient, from 15 minutes before the visit until an hour after it. */
export function JoinCall({ a }: { a: Row }) {
  const { t } = useApp(), now = Date.now();
  if (a.mode !== "video" || !["confirmed", "checked_in", "in_consultation"].includes(a.status) || now > Date.parse(a.ends_at) + 36e5) return null;
  if (now < Date.parse(a.starts_at) - 9e5) return <span className="text-xs text-soft">{t("The link opens 15 minutes before.")}</span>;
  return a.call_link ? <a href={a.call_link} target="_blank" rel="noreferrer" className="grad inline-flex min-h-11 items-center gap-2 rounded-xl px-5 text-sm font-bold text-white hover:brightness-110"><Icon name="video" />{t("Join video call")}</a> : <span className="text-xs font-bold text-warn">{t("The link is not ready yet. The clinic will contact you if it is delayed.")}</span>;
}

export function VisitRow({ a, dated, children }: { a: Row; dated?: boolean; children?: React.ReactNode }) {
  const { fmt, t } = useApp(), [open, setOpen] = useState(false);
  const late = a.status === "confirmed" && Date.parse(a.starts_at) < Date.now();
  return <li className="flex flex-wrap items-center gap-4 py-3"><Avatar name={a.patient} /><span className="min-w-0 flex-1 basis-40"><Link href={`/app/patients/${a.patient_id}`} title={a.patient} className="block truncate text-sm font-bold hover:underline">{a.patient}</Link><span className="block text-xs text-soft">#{a.serial_no} • {fmt(a.starts_at, dated ? "full" : "time")} • {t(a.visit_type)}{a.phone && <> • <a className="font-bold text-link" href={`tel:${a.phone}`}>{a.phone}</a></>}</span>{a.reason && <span className="mt-0.5 block text-xs"><b>{t("Reason")}:</b> {a.reason}</span>}</span><ModePill mode={a.mode} /><Status s={late ? "late" : a.status} />{children}<button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="min-h-10 px-1 text-xs font-bold text-link underline">{t(open ? "Hide details" : "Details")}</button>
    {open && <dl className="grid w-full gap-3 rounded-xl bg-page p-4 text-xs sm:grid-cols-4">{[["Doctor", drName(a.doctor)], ["Time", `${fmt(a.starts_at)} - ${fmt(a.ends_at, "time")}`], ["Serial number", `#${a.serial_no}`], ["Visit type", t(a.visit_type)], ["How", t(MODES[(a.mode ?? "clinic") as keyof typeof MODES])], ["Booked by", t(a.source === "front_desk" ? "Front desk" : a.source === "assistant" ? "AI assistant" : "Patient, on the website")], ["Phone", a.phone || "—"], ["Identity", t(a.verified ? "Verified" : "Not verified")]].map(([k, v]) => <div key={k}><dt className="font-bold text-soft">{t(k)}</dt><dd className="mt-0.5">{v}</dd></div>)}</dl>}</li>;
}
