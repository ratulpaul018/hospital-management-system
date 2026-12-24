"use client";
import Link from "next/link";
import { useApp, type Row } from "@/lib/app";
import { Avatar, Status } from "@/components/ui";

export function VisitRow({ a, children }: { a: Row; children?: React.ReactNode }) {
  const { fmt, t } = useApp();
  return <li className="flex flex-wrap items-center gap-4 py-3"><Avatar name={a.patient} /><span className="min-w-40 flex-1"><Link href={`/app/patients/${a.patient_id}`} className="text-sm font-bold hover:underline">{a.patient}</Link><span className="block text-xs text-soft">#{a.serial_no} • {fmt(a.starts_at, "time")} • {t(a.visit_type)}</span></span><Status s={a.status} />{children}</li>;
}
