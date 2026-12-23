"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { COUNTRIES, useApp, useLoad, type Row } from "@/lib/app";

const cx = (...c: (string | false | undefined)[]) => c.filter(Boolean).join(" ");
export const Card = ({ children, className = "" }: { children: ReactNode; className?: string }) => <section className={cx("min-w-0 rounded-2xl border border-line bg-card p-5 sm:p-6", className)}>{children}</section>;
export const H2 = ({ children }: { children: ReactNode }) => <h2 className="text-base font-bold">{children}</h2>;

const btn = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-5 text-sm font-bold transition";
const kinds = { primary: "bg-brand text-white hover:bg-blue-700", dark: "bg-navy text-white hover:bg-slate-700 dark:border dark:border-line", outline: "border border-brand bg-card text-ink hover:bg-mint", danger: "bg-red-700 text-white hover:bg-red-800", soft: "bg-mint text-link hover:brightness-95" };
export function Btn({ kind = "primary", className = "", ...p }: ComponentProps<"button"> & { kind?: keyof typeof kinds }) { return <button type="button" {...p} className={cx(btn, kinds[kind], className)} />; }
export function LinkBtn({ kind = "primary", className = "", ...p }: ComponentProps<typeof Link> & { kind?: keyof typeof kinds }) { return <Link {...p} className={cx(btn, kinds[kind], className as string)} />; }

const tones = { ok: "bg-okbg text-ok", info: "bg-mint text-link", warn: "bg-warnbg text-warn", bad: "bg-badbg text-bad" };
export const Pill = ({ tone = "info", children }: { tone?: keyof typeof tones; children: ReactNode }) => <span className={cx("inline-block whitespace-nowrap rounded-full px-4 py-1.5 text-xs font-bold", tones[tone])}>{children}</span>;
export const Note = ({ tone = "info", children }: { tone?: keyof typeof tones; children: ReactNode }) => <p role={tone === "bad" ? "alert" : "status"} className={cx("rounded-xl px-4 py-3 text-sm", tones[tone])}>{children}</p>;
export const Err = ({ text }: { text?: string }) => { const { t } = useApp(); return text ? <Note tone="bad">{t(text === "PROFILE_REQUIRED" ? "Complete your patient profile first." : text)}</Note> : null; };
export const Empty = ({ children }: { children: ReactNode }) => <p className="py-6 text-sm text-soft">{children}</p>;
export const Loading = () => { const { t } = useApp(); return <p className="py-6 text-sm text-soft">{t("Loading...")}</p>; };

export const initials = (n: string) => n.replace(/^Dr\.?\s*/i, "").split(/\s+/).map((w) => [...w.replace(/\./g, "")][0] ?? "").join("").slice(0, 2).toUpperCase() || "?";
export const Avatar = ({ name }: { name: string }) => <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-full bg-mint text-xs font-bold">{initials(name)}</span>;

export function Stat({ label, value, hint, teal, hot }: { label: string; value: ReactNode; hint?: string; teal?: boolean; hot?: boolean }) {
  return <div className="min-w-0 rounded-2xl border border-line bg-card p-5"><div className="flex items-center gap-3"><span className={cx("h-4 w-2 rounded", teal ? "bg-teal" : "bg-brand")} /><span className="text-xs font-bold text-soft">{label}</span></div>
    <div className="mt-2 flex flex-wrap items-end justify-between gap-2"><span className="text-3xl font-bold">{value}</span>{hint && <span className={cx("text-xs", hot ? "font-bold text-ok" : "text-soft")}>{hint}</span>}</div></div>;
}
export const two = (n: number) => String(n).padStart(2, "0");

const field = "mt-1.5 block min-h-11 w-full rounded-xl border border-line px-3.5 py-2 text-sm font-normal text-ink";
export const Label = ({ label, children, className = "" }: { label: string; children: ReactNode; className?: string }) => <label className={cx("block text-xs font-bold text-soft", className)}>{label}{children}</label>;
export const Input = (p: ComponentProps<"input">) => <input {...p} className={cx(field, p.className)} />;
export const Select = (p: ComponentProps<"select">) => <select {...p} className={cx(field, p.className)} />;
export const Area = (p: ComponentProps<"textarea">) => <textarea rows={3} {...p} className={cx(field, p.className)} />;
export const Check = ({ children, ...p }: ComponentProps<"input">) => <label className="flex items-start gap-3 text-sm"><input type="checkbox" {...p} className="mt-0.5 size-4 shrink-0 accent-blue-600" /><span>{children}</span></label>;

export function Table({ head, children }: { head: string[]; children: ReactNode }) {
  const { t } = useApp();
  return <div className="-mx-2 overflow-x-auto"><table className="w-full text-left text-sm [&_td]:border-t [&_td]:border-line [&_td]:px-2 [&_td]:py-3 [&_td]:align-top"><thead><tr>{head.map((h, i) => <th key={i} className="px-2 pb-2 text-xs font-bold text-soft">{t(h)}</th>)}</tr></thead><tbody>{children}</tbody></table></div>;
}

export const STATUS: Record<string, [string, keyof typeof tones]> = { confirmed: ["Upcoming", "info"], checked_in: ["Checked in", "ok"], in_consultation: ["In consultation", "ok"], completed: ["Completed", "info"], cancelled: ["Cancelled", "bad"], no_show: ["No-show", "warn"] };
export const Status = ({ s }: { s: string }) => { const { t } = useApp(); return <Pill tone={STATUS[s]?.[1]}>{t(STATUS[s]?.[0] ?? s)}</Pill>; };

const pill = "inline-flex min-h-10 items-center justify-center rounded-xl border border-brand bg-card px-4 text-xs font-bold hover:bg-mint";
export function PillMenu({ label, value, options, onPick }: { label: string; value: string; options: [string, string][]; onPick: (v: string) => void }) {
  return <label className={cx(pill, "relative focus-within:outline-3 focus-within:outline-teal")}><span aria-hidden>{label}: {options.find((o) => o[0] === value)?.[1].split(" (")[0] ?? value}</span>
    <select aria-label={label} value={value} onChange={(e) => onPick(e.target.value)} className="absolute inset-0 size-full opacity-0">{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>;
}
export const LanguagePill = () => { const { t, lang, setLang } = useApp(); return <PillMenu label={t("Language")} value={lang} options={[["en", "English"], ["bn", "বাংলা"]]} onPick={(v) => setLang(v as "en" | "bn")} />; };
export const CountryPill = () => { const { t, country, setCountry } = useApp(); return <PillMenu label={t("Country")} value={country} options={Object.entries(COUNTRIES).map(([k, v]) => [k, v.name])} onPick={setCountry} />; };
export const DarkPill = () => { const { t, dark, setDark } = useApp(); return <button type="button" className={pill} aria-pressed={dark} onClick={() => setDark(!dark)}>{t(dark ? "Light mode" : "Dark mode")}</button>; };
export function ZonePill() {
  const { t, zone, setZone, config } = useApp();
  const clinic = config?.timezone ?? "Asia/Dhaka", local = config ? Intl.DateTimeFormat().resolvedOptions().timeZone : clinic;
  const zones = [...new Set([clinic, local, "Asia/Kolkata", "Asia/Dubai", "Europe/London", "America/New_York"])];
  return <PillMenu label={t("Time zone")} value={zone} options={zones.map((z) => [z, z.split("/").at(-1)!.replace("_", " ") + (z === clinic ? " (clinic)" : "")])} onPick={setZone} />;
}
export function NotificationsPill() {
  const { t, lang } = useApp();
  const { data } = useLoad<Row[]>("/me/notifications", 60000);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { const f = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setOpen(false); }; document.addEventListener("mousedown", f); document.addEventListener("keydown", f); return () => { document.removeEventListener("mousedown", f); document.removeEventListener("keydown", f); }; }, []);
  return <div ref={box} className="relative"><button type="button" className={pill} aria-expanded={open} onClick={() => setOpen(!open)}>{t("Notifications")}{!!data?.length && <span className="ml-2 rounded-full bg-brand px-2 py-0.5 text-white">{data.length}</span>}</button>
    {open && <div className="absolute right-0 z-20 mt-2 w-72 max-w-[85vw] rounded-2xl border border-line bg-card p-3 shadow-xl">{!data?.length ? <p className="p-2 text-sm text-soft">{t("Nothing needs your attention.")}</p>
      : data.map((n, i) => <Link key={i} href={n.href} onClick={() => setOpen(false)} className="flex gap-3 rounded-lg p-2 text-sm hover:bg-mint"><span className={cx("mt-1.5 size-2.5 shrink-0 rounded-full", n.urgent ? "bg-brand" : "bg-teal")} />{lang === "bn" ? n.text_bn : n.text}</Link>)}</div>}</div>;
}

/** Brand line, option pills and page title: the header used on every screen in the design. */
export function PageHead({ title, sub, pills }: { title: string; sub: string; pills: ReactNode }) {
  const { t, config } = useApp();
  return <header className="noprint mb-6">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3"><Link href="/" className="text-sm font-bold uppercase">{config?.clinic?.name ?? "HealthCare AI"}<span className="mt-1 block text-[11px] font-bold text-soft">{t("AUTOMATION & PATIENT ENGAGEMENT")}</span></Link><div className="flex flex-wrap gap-2">{pills}</div></div>
    {config?.demo && <p className="mt-3 text-xs font-bold text-warn">{t("Demo data only. Not for real patients.")}</p>}
    <h1 className="mt-4 text-2xl font-bold sm:text-3xl">{t(title)}</h1><p className="mt-1.5 text-sm text-soft">{t(sub)}</p></header>;
}
export const Wrap = ({ children }: { children: ReactNode }) => <div className="mx-auto max-w-[1280px] px-4 py-6 sm:px-6">{children}</div>;
export function PublicNav({ active = "" }: { active?: string }) {
  const { t, me, config } = useApp();
  const links = [["Home", "/"], ["Services", "/#services"], ["Doctors", "/doctors"], ["About", "/#about"]];
  return <nav aria-label="Main" className="mb-7 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-2xl border border-line bg-card px-5 py-3">
    <Link href="/" className="font-bold"><span aria-hidden className="mr-2">✚</span>{config?.clinic?.name ?? "HealthCare AI"}</Link>
    <div className="order-3 flex w-full flex-wrap gap-x-6 gap-y-1 text-sm md:order-none md:w-auto md:gap-x-12">{links.map(([l, h]) => <Link key={l} href={h} className={cx("py-1.5 hover:text-link", active === l ? "font-bold" : "text-soft")}>{t(l)}</Link>)}</div>
    <div className="flex items-center gap-4"><Link href={me ? "/app" : "/login"} className="text-sm font-bold text-link">{t(me ? "Dashboard" : "Sign in")}</Link><LinkBtn href="/book">{t("Book appointment")}</LinkBtn></div></nav>;
}
