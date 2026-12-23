"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useApp, type Role } from "@/lib/app";
import { Btn, Err, Loading, Wrap } from "@/components/ui";
import { Mfa } from "@/components/mfa";

const NAV: Record<Role, [string, string][]> = {
  patient: [["Overview", "/app"], ["Appointments", "/app/appointments"], ["AI Assistant", "/app/assistant"], ["Messages", "/app/messages"], ["Reports", "/app/records"], ["Intake form", "/app/intake"], ["Settings", "/app/settings"]],
  doctor: [["Overview", "/app"], ["Patients", "/app/patients"], ["Appointments", "/app/appointments"], ["Escalations", "/app/escalations"], ["AI Assistant", "/app/assistant"], ["Messages", "/app/messages"], ["Knowledge", "/app/knowledge"], ["Settings", "/app/settings"]],
  nurse: [["Overview", "/app"], ["Patients", "/app/patients"], ["Appointments", "/app/appointments"], ["Escalations", "/app/escalations"], ["Live chats", "/app/chats"], ["Messages", "/app/messages"], ["Knowledge", "/app/knowledge"], ["Settings", "/app/settings"]],
  receptionist: [["Overview", "/app"], ["Patients", "/app/patients"], ["Appointments", "/app/appointments"], ["Live chats", "/app/chats"], ["Messages", "/app/messages"], ["Knowledge", "/app/knowledge"], ["Settings", "/app/settings"]],
  admin: [["Overview", "/app"], ["Patients", "/app/patients"], ["Appointments", "/app/appointments"], ["Users", "/app/users"], ["Clinic setup", "/app/setup"], ["Knowledge", "/app/knowledge"], ["Automation", "/app/automation"], ["Audit log", "/app/audit"], ["Settings", "/app/settings"]],
  auditor: [["Automation", "/app/automation"], ["Audit log", "/app/audit"], ["Knowledge", "/app/knowledge"], ["Settings", "/app/settings"]],
};

export default function Shell({ children }: { children: React.ReactNode }) {
  const { t, me, ready, mfaNeeded, loadError, supabase } = useApp();
  const path = usePathname(), router = useRouter(); const [open, setOpen] = useState(false);
  useEffect(() => { if (ready && !me && !mfaNeeded && !loadError) router.replace(`/login?next=${encodeURIComponent(path)}`); if (me?.role === "auditor" && path === "/app") router.replace("/app/audit"); }, [ready, me, mfaNeeded, loadError, path, router]);
  if (mfaNeeded) return <Wrap><div className="mx-auto mt-10 max-w-lg"><Mfa required /></div></Wrap>;
  if (!me) return <Wrap>{loadError ? <Err text={loadError} /> : <Loading />}</Wrap>;
  return <div className="mx-auto max-w-[1360px] gap-7 px-4 py-6 sm:px-6 lg:flex">
    <aside className="noprint mb-5 lg:mb-0 lg:w-56 lg:shrink-0"><div className="rounded-3xl bg-navy p-4 text-white lg:sticky lg:top-6 lg:flex lg:min-h-[calc(100vh-3rem)] lg:flex-col dark:border dark:border-line">
      <div className="flex items-center justify-between"><p className="flex items-center gap-3 p-1"><span aria-hidden className="grid size-8 place-items-center rounded-full bg-teal font-bold">+</span><span className="text-sm font-bold">HealthCare<span className="block text-xs font-normal text-slate-300">{t("AI Platform")}</span></span></p><button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="min-h-10 rounded-lg border border-slate-500 px-4 text-xs font-bold lg:hidden">{t("Menu")}</button></div>
      <nav aria-label="Workspace" className={`mt-5 flex-1 space-y-1.5 ${open ? "" : "hidden"} lg:block`}>{NAV[me.role].map(([l, h]) => { const on = h === "/app" ? path === h : path.startsWith(h); return <Link key={h} href={h} onClick={() => setOpen(false)} aria-current={on ? "page" : undefined} className={`block rounded-xl px-5 py-3 text-sm ${on ? "bg-brand font-bold" : "text-slate-200 hover:bg-white/10"}`}>{t(l)}</Link>; })}</nav>
      <div className={`mt-6 px-1 text-xs text-slate-300 ${open ? "" : "hidden"} lg:block`}><p className="truncate" title={me.email}>{me.email}</p><Btn kind="dark" className="mt-3 w-full !border !border-slate-500" onClick={async () => { sessionStorage.removeItem("chat"); await supabase?.auth.signOut(); router.replace("/login"); }}>{t("Sign out")}</Btn><p className="mt-4">● {t("Secure workspace")}</p></div></div></aside>
    <main className="min-w-0 flex-1">{children}</main></div>;
}
