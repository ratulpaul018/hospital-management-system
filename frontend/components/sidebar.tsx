"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { useApp, type Role } from "@/lib/app";
import { Cross, Icon, type IconName } from "@/components/icons";

const DASHBOARD: Record<Role, string> = { patient: "Patient Dashboard", doctor: "Doctor Dashboard", nurse: "Staff Dashboard", receptionist: "Staff Dashboard", admin: "Admin Dashboard", auditor: "Auditor Dashboard" };
const ICONS: Record<string, IconName> = { Overview: "overview", Patients: "user", Doctors: "user", Appointments: "calendar", "AI Assistant": "spark", Messages: "message", Reports: "report", "Intake form": "form", "My care": "heart", Settings: "settings", Escalations: "alert", "Live chats": "message", Knowledge: "book", Users: "users", Website: "report", "Clinic setup": "clinic", Hospitals: "clinic", Automation: "bolt", "Audit log": "shield", Tasks: "form", "Follow-ups": "heart" };
const NAV: Record<Role | "visitor", [string, string][]> = {
  visitor: [["Overview", "/"], ["Doctors", "/doctors"], ["Appointments", "/book"], ["AI Assistant", "/assistant"], ["Messages", "/app/messages"], ["Reports", "/app/records"], ["Settings", "/app/settings"]],
  patient: [["Overview", "/app"], ["My care", "/app/care"], ["Appointments", "/app/appointments"], ["AI Assistant", "/app/assistant"], ["Messages", "/app/messages"], ["Reports", "/app/records"], ["Intake form", "/app/intake"], ["Settings", "/app/settings"]],
  doctor: [["Overview", "/app"], ["Patients", "/app/patients"], ["Appointments", "/app/appointments"], ["Escalations", "/app/escalations"], ["Follow-ups", "/app/follow-ups"], ["Messages", "/app/messages"], ["Knowledge", "/app/knowledge"], ["Settings", "/app/settings"]],
  nurse: [["Overview", "/app"], ["Patients", "/app/patients"], ["Appointments", "/app/appointments"], ["Escalations", "/app/escalations"], ["Live chats", "/app/chats"], ["Tasks", "/app/tasks"], ["Messages", "/app/messages"], ["Knowledge", "/app/knowledge"], ["Settings", "/app/settings"]],
  receptionist: [["Overview", "/app"], ["Patients", "/app/patients"], ["Appointments", "/app/appointments"], ["Live chats", "/app/chats"], ["Tasks", "/app/tasks"], ["Messages", "/app/messages"], ["Knowledge", "/app/knowledge"], ["Settings", "/app/settings"]],
  admin: [["Overview", "/app"], ["Patients", "/app/patients"], ["Appointments", "/app/appointments"], ["Messages", "/app/messages"], ["Users", "/app/users"], ["Hospitals", "/app/hospitals"], ["Clinic setup", "/app/setup"], ["Knowledge", "/app/knowledge"], ["Website", "/app/site"], ["Automation", "/app/automation"], ["Audit log", "/app/audit"], ["Settings", "/app/settings"]],
  auditor: [["Automation", "/app/automation"], ["Audit log", "/app/audit"], ["Knowledge", "/app/knowledge"], ["Settings", "/app/settings"]],
};

/** The green menu on the left of every screen. On phones it is a bar at the top that opens. */
export function Sidebar() {
  const { t, me, config, signOut } = useApp(); const [leaving, setLeaving] = useState(false);
  const path = usePathname(), router = useRouter(); const [open, setOpen] = useState(false);
  // Inside the workspace the menu waits for the account, so a signed-in person never sees the visitor menu flash by.
  const links = me?.access_request?.status === "pending" ? NAV.patient.slice(0, 1) : me ? (me.is_manager && me.role !== "admin" ? [...NAV[me.role].slice(0, 1), ["Hospitals", "/app/hospitals"] as [string, string], ...NAV[me.role].slice(1)] : NAV[me.role]) : path.startsWith("/app") ? [] : NAV.visitor;
  const active = (h: string) => h === "/" || h === "/app" ? path === h : path.startsWith(h) || (h === "/app/appointments" && path === "/app/book");
  const leave = async () => { setLeaving(true); try { await signOut(); router.replace("/login"); } finally { setLeaving(false); } };
  return <aside className="noprint grad-side flex flex-col text-white lg:sticky lg:top-0 lg:h-screen lg:w-60 lg:shrink-0 lg:overflow-y-auto lg:rounded-r-3xl">
    <div className="flex items-center justify-between gap-3 px-4 py-3 lg:px-6 lg:pb-0 lg:pt-7">
      <Link href="/" className="flex min-w-0 items-center gap-2.5"><span className="grid size-9 shrink-0 place-items-center rounded-xl bg-linear-to-br from-[#1d7466] to-emerald"><Cross /></span><span className="min-w-0 font-bold leading-tight">HealthCare AI<span className="mt-0.5 block text-[11px] font-normal text-[#c9e8e0]">{t("Hospital Management")}</span></span></Link>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="min-h-10 rounded-xl border border-white/40 px-4 text-xs font-bold lg:hidden">{t("Menu")}</button></div>
    <div className={`${open ? "flex" : "hidden"} flex-1 flex-col pb-5 lg:flex`}>
      <p className="mt-3 px-6 pb-2 text-[11px] font-bold uppercase text-[#c9e8e0] lg:mt-10 lg:px-7">{t("Menu")}</p>
      <nav aria-label="Workspace" className="flex-1">{links.map(([l, h]) => { const on = active(h); return <Link key={h} href={h} onClick={() => setOpen(false)} aria-current={on ? "page" : undefined} className={`relative mb-1 flex min-h-12 items-center gap-4 px-6 text-sm lg:px-8 ${on ? "bg-white/12 font-bold after:absolute after:inset-y-0 after:right-0 after:w-1.5 after:rounded-l after:bg-emerald" : "text-[#eafaf5] hover:bg-white/8"}`}><Icon name={ICONS[l]} />{t(l)}</Link>; })}</nav>
      <div className="mt-6 px-6 text-xs text-[#d8f0ea] lg:px-7">{me && <>{(me.hospital ?? config?.clinic?.name) && <p className="mb-2 [overflow-wrap:anywhere]" title={t("Hospital")}>{me.hospital ?? config?.clinic?.name}</p>}<p className="font-bold text-white">{t(DASHBOARD[me.role])}</p><p className="truncate" title={me.email}>{me.email}</p><button type="button" onClick={leave} disabled={leaving} aria-live="polite" className="mt-3 min-h-10 w-full rounded-xl border border-white/40 font-bold hover:bg-white/10">{t(leaving ? "Signing out..." : "Sign out")}</button></>}
        <p className="mt-5 flex items-center gap-2.5"><span aria-hidden className="size-2.5 rounded-full bg-emerald" />{t("Secure workspace")}</p></div></div></aside>;
}
