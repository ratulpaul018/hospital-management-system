"use client";
import Link from "next/link";
import { useApp, type Row } from "@/lib/app";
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

export function VisitRow({ a, children }: { a: Row; children?: React.ReactNode }) {
  const { fmt, t } = useApp();
  const late = a.status === "confirmed" && Date.parse(a.starts_at) < Date.now();
  return <li className="flex flex-wrap items-center gap-4 py-3"><Avatar name={a.patient} /><span className="min-w-0 flex-1 basis-40"><Link href={`/app/patients/${a.patient_id}`} title={a.patient} className="block truncate text-sm font-bold hover:underline">{a.patient}</Link><span className="block text-xs text-soft">#{a.serial_no} • {fmt(a.starts_at, "time")} • {t(a.visit_type)}</span></span><ModePill mode={a.mode} /><Status s={late ? "late" : a.status} />{children}</li>;
}
