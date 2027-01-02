"use client";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { Cross, Icon, type IconName } from "@/components/icons";
import { Sidebar } from "@/components/sidebar";
import { COUNTRIES, useApp, useLoad, type Row } from "@/lib/app";

const cx = (...c: (string | false | undefined)[]) => c.filter(Boolean).join(" ");
export const Card = ({ children, className = "" }: { children: ReactNode; className?: string }) => <section className={cx("min-w-0 rounded-2xl border border-line bg-card p-5 shadow-card", className)}>{children}</section>;
export const H2 = ({ children }: { children: ReactNode }) => <h2 className="min-w-0 text-base font-bold [overflow-wrap:anywhere]">{children}</h2>;

const btn = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-5 text-sm font-bold transition";
const kinds = { primary: "grad text-white hover:brightness-110", outline: "border-[1.5px] border-brand bg-card text-link hover:bg-mint", danger: "bg-red-700 text-white hover:bg-red-800", soft: "bg-leaf text-ok hover:brightness-95" };
export function Btn({ kind = "primary", className = "", ...p }: ComponentProps<"button"> & { kind?: keyof typeof kinds }) { return <button type="button" {...p} className={cx(btn, kinds[kind], className)} />; }
export function LinkBtn({ kind = "primary", className = "", ...p }: ComponentProps<typeof Link> & { kind?: keyof typeof kinds }) { return <Link {...p} className={cx(btn, kinds[kind], className as string)} />; }

const tones = { ok: "bg-okbg text-ok", info: "bg-leaf text-link", warn: "bg-warnbg text-warn", bad: "bg-badbg text-bad" };
export const Pill = ({ tone = "info", children }: { tone?: keyof typeof tones; children: ReactNode }) => <span className={cx("inline-block whitespace-nowrap rounded-full px-4 py-1.5 text-[11px] font-bold", tones[tone])}>{children}</span>;
export const Note = ({ tone = "info", children }: { tone?: keyof typeof tones; children: ReactNode }) => <p role={tone === "bad" ? "alert" : "status"} className={cx("rounded-xl px-4 py-3 text-sm", tone === "warn" && "border border-warnline", tones[tone])}>{children}</p>;
export const Err = ({ text }: { text?: string }) => { const { t } = useApp(); if (!text) return null;
  const [, message, code] = text.match(/^(.*?)(?: \[([^\]]+)\])?$/s)!;
  return <Note tone="bad">{t(message === "PROFILE_REQUIRED" ? "Complete your patient profile first." : message)}{code && <span className="ml-2 text-xs">({code})</span>}</Note>; };
export const Empty = ({ children }: { children: ReactNode }) => <p className="py-6 text-sm text-soft">{children}</p>;
export const Loading = () => { const { t } = useApp(); return <p className="py-6 text-sm text-soft">{t("Loading...")}</p>; };

/** Grey bars in the shape of what is coming, so that nobody reads "00" or "nothing" while data is still loading. */
export const Skeleton = ({ rows = 3, className = "" }: { rows?: number; className?: string }) => { const { t } = useApp(); return <div role="status" aria-label={t("Loading...")} className={cx("animate-pulse space-y-3 py-3", className)}>{Array.from({ length: rows }, (_, i) => <div key={i} className="h-10 rounded-xl bg-leaf" />)}</div>; };

export const initials = (n: string) => n.replace(/^Dr\.?\s*/i, "").split(/\s+/).map((w) => [...w.replace(/\./g, "")][0] ?? "").join("").slice(0, 2).toUpperCase() || "?";
export const Avatar = ({ name, className = "size-11 text-xs" }: { name: string; className?: string }) => <span aria-hidden className={cx("grid shrink-0 place-items-center rounded-full bg-leaf font-bold text-ok", className)}>{initials(name)}</span>;

/** A grey bar that holds the place of a number that is still loading. */
export const NumSkeleton = ({ className = "h-8 w-12" }: { className?: string }) => <span role="status" aria-label="Loading" className={cx("inline-block animate-pulse rounded-lg bg-line align-middle", className)} />;

/** One number at the top of a dashboard. "main" is the gradient one. */
export function Stat({ label, value, hint, icon, main, hot, href }: { label: string; value: ReactNode; hint?: string; icon: IconName; main?: boolean; hot?: boolean; href?: string }) {
  const box = cx("block min-w-0 rounded-2xl p-4 shadow-card", main ? "grad-text text-white" : "border border-line bg-card", href && "transition hover:brightness-95");
  const body = <><div className="flex items-center gap-3.5"><span className={cx("grid size-11 shrink-0 place-items-center rounded-full", main ? "bg-white text-[#0f5f57]" : "bg-leaf text-link")}><Icon name={icon} /></span><span className="text-[15px] font-bold">{label}</span></div>
    <div className="mt-1.5 flex flex-wrap items-end justify-between gap-2"><span className="text-3xl font-bold">{value}</span>{hint && <span className={cx("text-xs", main ? "text-white" : hot ? "font-bold text-warn" : "text-ok")}>{hint}</span>}</div></>;
  return href ? <Link href={href} className={box}>{body}</Link> : <div className={box}>{body}</div>;
}
/** Numbered circles on a line. The first "done" circles are dark. */
export function Steps({ items, done, className = "" }: { items: string[]; done: number; className?: string }) {
  const { t } = useApp();
  return <ol className={cx("isolate flex", className)}>{items.map((s, i) => <li key={s} className={cx("relative flex-1 text-center text-[11px] text-soft", i > 0 && "before:absolute before:right-1/2 before:top-[11px] before:h-[3px] before:w-full before:bg-teal")}><span className={cx("relative z-10 mx-auto mb-2 grid size-6 place-items-center rounded-full border-[3px] border-mint text-[10px] font-bold", i < done ? "bg-[#0f766e] text-white" : "bg-emerald text-[#064e3b]")}>{i + 1}</span>{t(s)}</li>)}</ol>;
}
export function Ring({ part, total, label, className = "size-28" }: { part: number; total: number; label: string; className?: string }) {
  const len = 2 * Math.PI * 42, on = total ? Math.min(1, part / total) * len : 0;
  return <svg viewBox="0 0 100 100" role="img" aria-label={label} className={cx("shrink-0", className)}><circle cx="50" cy="50" r="42" fill="none" stroke="var(--leaf)" strokeWidth="10" />{on > 0 && <circle cx="50" cy="50" r="42" fill="none" stroke="#1f8f6c" strokeWidth="10" strokeLinecap={on < len ? "round" : "butt"} strokeDasharray={`${on} ${len}`} transform="rotate(-90 50 50)" />}<text x="50" y="55.5" textAnchor="middle" fontSize="16" fontWeight="bold" fill="var(--ink)">{label}</text></svg>;
}
/** This week, with today highlighted and a dot on days that have something. */
export function WeekStrip({ marks = [] }: { marks?: string[] }) {
  const { lang, zone } = useApp(); const day = (x: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(x);
  const today = day(new Date()), noon = Date.parse(`${today}T12:00:00Z`), first = noon - ((new Date(noon).getUTCDay() + 6) % 7) * 864e5, busy = new Set(marks.map((m) => day(new Date(m))));
  const part = (d: Date, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(lang === "bn" ? "bn-BD" : "en-GB", { ...o, timeZone: "UTC" }).format(d);
  return <ol className="mt-3 grid grid-cols-7 rounded-xl bg-mint p-1 text-center">{Array.from({ length: 7 }, (_, i) => { const d = new Date(first + i * 864e5), key = d.toISOString().slice(0, 10), on = key === today; return <li key={key} aria-current={on ? "date" : undefined} className={cx("rounded-lg py-1.5", on && "grad-text text-white")}><b className="block text-sm">{part(d, { day: "numeric" })}</b><span className={cx("text-[10px]", !on && "text-soft")}>{part(d, { weekday: "short" })}</span><span aria-hidden className={cx("mx-auto mt-0.5 block size-1 rounded-full", busy.has(key) && (on ? "bg-white" : "bg-brand"))} /></li>; })}</ol>;
}
export function Agenda({ items }: { items: { when: string; title: string; sub?: string; href?: string }[] }) {
  return <ul className="mt-3">{items.map((x, i) => { const body = <><b className="block truncate">{x.title}</b>{x.sub && <span className="mt-1 block truncate text-[11px] text-soft">{x.sub}</span>}</>, box = "relative block min-w-0 flex-1 overflow-hidden rounded-lg border border-line bg-card py-2 pl-4 pr-2 text-xs before:absolute before:inset-y-0 before:left-0 before:w-1.5 before:bg-linear-to-b before:from-[#123c46] before:to-[#2bb185]";
    return <li key={i} className="flex items-center gap-2 border-t border-line py-1.5 first:border-0"><span className="w-14 shrink-0 text-[11px] text-soft">{x.when}</span>{x.href ? <Link href={x.href} className={cx(box, "hover:bg-mint")}>{body}</Link> : <span className={box}>{body}</span>}</li>; })}</ul>;
}
export const two = (n: number) => String(n).padStart(2, "0");

const field = "mt-1.5 block min-h-11 w-full rounded-xl border border-line px-3.5 py-2 text-sm font-normal text-ink";
export const Label = ({ label, children, className = "" }: { label: string; children: ReactNode; className?: string }) => <label className={cx("block text-xs font-bold text-ink", className)}>{label}{children}</label>;
export const Input = (p: ComponentProps<"input">) => <input {...p} className={cx(field, p.className)} />;
export const Select = (p: ComponentProps<"select">) => <select {...p} className={cx(field, p.className)} />;
export const Area = (p: ComponentProps<"textarea">) => <textarea rows={3} {...p} className={cx(field, p.className)} />;
export const Check = ({ children, ...p }: ComponentProps<"input">) => <label className="flex items-start gap-3 text-sm"><input type="checkbox" {...p} className="mt-0.5 size-4 shrink-0" /><span>{children}</span></label>;

export function Table({ head, children }: { head: string[]; children: ReactNode }) {
  const { t } = useApp();
  return <div className="-mx-2 overflow-x-auto"><table className="w-full text-left text-sm [&_td]:border-t [&_td]:border-line [&_td]:px-2 [&_td]:py-3 [&_td]:align-top"><thead><tr>{head.map((h, i) => <th key={i} className="px-2 pb-2 text-xs font-bold text-soft">{t(h)}</th>)}</tr></thead><tbody>{children}</tbody></table></div>;
}

export const STATUS: Record<string, [string, keyof typeof tones]> = { confirmed: ["Upcoming", "info"], checked_in: ["Checked in", "ok"], in_consultation: ["In consultation", "ok"], completed: ["Completed", "info"], cancelled: ["Cancelled", "bad"], no_show: ["No-show", "warn"], late: ["Late / Overdue", "warn"] };
export const Status = ({ s }: { s: string }) => { const { t } = useApp(); return <Pill tone={STATUS[s]?.[1]}>{t(STATUS[s]?.[0] ?? s)}</Pill>; };

const pill = "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border-[1.5px] border-brand bg-card px-4 text-xs font-bold text-ink hover:bg-mint";
const gradPill = "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl grad px-4 text-xs font-bold text-white hover:brightness-110";
export function PillMenu({ label, value, options, onPick, text, icon, solid }: { label: string; value: string; options: [string, string][]; onPick: (v: string) => void; text?: string; icon?: IconName; solid?: boolean }) {
  return <label className={cx(solid ? gradPill : pill, "relative focus-within:outline-3 focus-within:outline-teal")}>{icon && <Icon name={icon} className="size-5 text-link" />}<span aria-hidden>{text ?? `${label}: ${options.find((o) => o[0] === value)?.[1].split(" (")[0] ?? value}`}</span><Icon name="down" className={cx("size-4", !solid && "text-link")} />
    <select aria-label={label} value={value} onChange={(e) => onPick(e.target.value)} className="absolute inset-0 size-full opacity-0">{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>;
}
export const LanguagePill = () => { const { t, lang, setLang } = useApp(); return <PillMenu label={t("Language")} icon="globe" text={lang === "bn" ? "বাংলা" : "EN"} value={lang} options={[["en", "English"], ["bn", "বাংলা"]]} onPick={(v) => setLang(v as "en" | "bn")} />; };
export const CountryPill = () => { const { t, country, setCountry } = useApp(); return <PillMenu label={t("Country")} icon="pin" text={country} value={country} options={Object.entries(COUNTRIES).map(([k, v]) => [k, v.name])} onPick={setCountry} />; };
export const DarkPill = () => { const { t, dark, setDark } = useApp(); return <button type="button" className={gradPill} aria-pressed={dark} onClick={() => setDark(!dark)}>{t(dark ? "Light mode" : "Dark mode")}</button>; };
export const VoicePill = ({ on, onClick }: { on: boolean; onClick: () => void }) => { const { t } = useApp(); return <button type="button" aria-pressed={on} onClick={onClick} className={on ? gradPill : pill}>{t("Voice")}</button>; };
export function ZonePill() {
  const { t, zone, setZone, config } = useApp();
  const clinic = config?.timezone ?? "Asia/Dhaka", local = config ? Intl.DateTimeFormat().resolvedOptions().timeZone : clinic;
  const zones = [...new Set([clinic, local, "Asia/Kolkata", "Asia/Dubai", "Europe/London", "America/New_York"])];
  return <PillMenu solid label={t("Time zone")} value={zone} options={zones.map((z) => [z, z.split("/").at(-1)!.replace("_", " ") + (z === clinic ? " (clinic)" : "")])} onPick={setZone} />;
}
/** The bell with its unread number, and the list it opens. */
function Notifications({ wide, children }: { wide?: boolean; children: ReactNode }) {
  const { t, lang } = useApp();
  const { data, reload } = useLoad<Row[]>("/me/notifications", 60000);
  const { api } = useApp();
  const [open, setOpen] = useState(false);
  // What was just marked here shows as read at once; the server's answer follows.
  const [marked, setMarked] = useState<string[]>([]), [said, setSaid] = useState<"" | "ok" | "bad">("");
  useEffect(() => { if (said !== "ok") return; const i = setTimeout(() => setSaid(""), 3000); return () => clearTimeout(i); }, [said]);
  useEffect(() => { window.addEventListener("hms:changed", reload); return () => window.removeEventListener("hms:changed", reload); }, [reload]);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { const f = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setOpen(false); }; document.addEventListener("mousedown", f); document.addEventListener("keydown", f); return () => { document.removeEventListener("mousedown", f); document.removeEventListener("keydown", f); }; }, []);
  const list = data?.map((n) => (marked.includes(n.key) ? { ...n, read: true } : n));
  const count = list?.filter((n) => !n.read).reduce((sum, n) => sum + (n.count ?? 1), 0) ?? 0;
  const mark = async (keys: string[]) => {
    if (!keys.length) return;
    setSaid(""); setMarked((old) => [...old, ...keys]);
    try { for (let i = 0; i < keys.length; i += 50) await api("/me/notifications/read", { method: "POST", body: { keys: keys.slice(i, i + 50) } }); setSaid("ok"); }
    catch { setMarked((old) => old.filter((k) => !keys.includes(k))); setSaid("bad"); }
    dispatchEvent(new Event("notes-read")); reload();
  };
  return <div ref={box} className="relative flex flex-wrap items-center gap-2">
    <button type="button" aria-label={count ? `${t("Notifications")}: ${count}` : t("Notifications")} aria-expanded={open} onClick={() => setOpen(!open)} className="relative mr-1 grid size-10 place-items-center rounded-full bg-mint text-link hover:bg-leaf"><Icon name="bell" className="size-6" />{count > 0 && <span aria-hidden className="absolute -right-1.5 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">{count}</span>}</button>
    {children}{wide && <DarkPill />}
    {open && <div className="absolute left-0 top-full z-40 mt-2 max-h-[70vh] w-72 max-w-[85vw] overflow-y-auto rounded-2xl border border-line bg-card p-3 shadow-xl">{said && <p role={said === "bad" ? "alert" : "status"} className={cx("mb-1 rounded-lg px-2 py-1.5 text-xs font-bold", tones[said])}>{t(said === "ok" ? "Marked as read." : "This could not be saved. Please try again.")}</p>}{!list?.length ? <p className="p-2 text-sm text-soft">{t("Nothing needs your attention.")}</p>
      : <>{count > 0 && <button type="button" className="mb-1 w-full rounded-lg p-2 text-right text-xs font-bold text-link hover:bg-mint" onClick={() => mark(list.filter((n) => !n.read).map((n) => n.key))}>{t("Mark all as read")}</button>}{list.map((n) => <Link key={n.key} href={n.href} onClick={() => { setOpen(false); if (!n.read) mark([n.key]); }} className={cx("flex gap-3 rounded-lg p-2 text-sm hover:bg-mint", n.read ? "text-soft" : "font-bold")}><span aria-hidden className={cx("mt-1.5 size-2.5 shrink-0 rounded-full", n.read ? "bg-line" : n.urgent ? "bg-amber-600" : "bg-teal")} />{lang === "bn" ? n.text_bn : n.text}</Link>)}</>}</div>}</div>;
}

/** Opens the search the person already has: patients for staff, doctors for everyone else. */
function TopSearch() {
  const { t, me } = useApp(); const router = useRouter(), path = usePathname();
  const target = !me || me.role === "patient" ? "/doctors" : "/app/patients", label = t(target === "/doctors" ? "Search doctors by name or specialty" : "Search by name or phone");
  if (me?.role === "auditor" || path === "/reset-password") return null;
  return <form role="search" className="flex min-w-44 flex-1 items-center gap-3 sm:max-w-56" onSubmit={(e) => { e.preventDefault(); const q = String(new FormData(e.currentTarget).get("q")).trim(); if (q) { e.currentTarget.reset(); router.push(`${target}?q=${encodeURIComponent(q)}`); } }}><Icon name="search" className="size-6 text-soft" /><input name="q" type="search" aria-label={label} title={label} placeholder={t("Search here...")} className="min-h-10 w-full min-w-0 rounded-lg px-1 text-sm" /></form>;
}
function ReadQ({ set }: { set: (q: string) => void }) { const q = useSearchParams().get("q"); useEffect(() => { if (q !== null) set(q); }, [q, set]); return null; }
/** Passes a search typed in the top bar to the page's own search box. */
export const UrlQuery = ({ set }: { set: (q: string) => void }) => <Suspense fallback={null}><ReadQ set={set} /></Suspense>;

/** The white bar with search, emergency number and options, then the page title: the header used on every screen in the design. */
export function PageHead({ title, sub, pills, workspace, today }: { title: string; sub: string; pills?: ReactNode; workspace?: boolean; today?: boolean }) {
  const { t, me, config, emergency, lang } = useApp();
  return <header className="noprint mb-5">
    <div className="-mx-4 mb-5 flex flex-wrap items-center gap-x-5 gap-y-3 bg-card px-4 py-3 sm:-mx-6 sm:px-6 lg:min-h-20"><TopSearch />
      <a href={`tel:${emergency}`} className="inline-flex min-h-8 items-center gap-1.5 rounded-full border-[1.5px] border-red-300 bg-badbg px-4 text-xs font-bold text-bad hover:brightness-95"><Icon name="siren" />{t("Emergency")} {emergency}</a>
      <div className="flex flex-wrap items-center gap-2 sm:ml-auto">{me ? <Notifications wide={workspace}>{pills}</Notifications> : pills}
        <Link href={me ? "/app/settings" : "/login"} aria-label={t(me ? "Settings" : "Sign in")} title={t(me ? "Settings" : "Sign in")} className="ml-1 rounded-full sm:ml-3"><Avatar name={me?.full_name || me?.email || "Health Care"} /></Link></div></div>
    <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><h1 className="text-2xl font-bold [overflow-wrap:anywhere] sm:text-[28px]">{t(title)}</h1><p className="mt-1.5 text-sm text-soft">{t(sub)}</p></div>
      <div className="flex flex-col gap-2 sm:items-end">{config?.demo && <p className="text-xs font-bold text-warn">{t("Demo data only. Not for real patients.")}</p>}
        {today && <p className="flex items-center gap-2.5 rounded-xl border border-line bg-card px-4 py-2.5 text-sm shadow-card"><Icon name="calendar" className="size-5 text-link" />{new Intl.DateTimeFormat(lang === "bn" ? "bn-BD" : "en-GB", { weekday: "short", day: "numeric", month: "long", timeZone: config?.timezone }).format(new Date())}</p>}</div></div></header>;
}
function SiteFooter() {
  const { t } = useApp();
  return <footer className="noprint mt-8 flex flex-wrap justify-center gap-x-6 gap-y-1 text-xs text-soft">{[["Privacy policy", "/privacy"], ["Terms of use", "/terms"], ["Contact us", "/contact"]].map(([l, h]) => <Link key={h} href={h} className="py-1 underline hover:text-link">{t(l)}</Link>)}</footer>;
}
/** The frame of every screen: green menu on the left, page on the right. */
export const Wrap = ({ children }: { children: ReactNode }) => <div className="min-h-screen lg:flex"><Sidebar /><main className="min-w-0 flex-1 px-4 pb-10 sm:px-6">{children}<SiteFooter /></main></div>;
export function PublicNav({ active = "" }: { active?: string }) {
  const { t, me, config } = useApp(); const [open, setOpen] = useState(false);
  const links = [["Home", "/"], ["Doctors & hospitals", "/doctors"], ["Services", "/#services"], ["FAQ", "/faq"], ["About", "/about"], ["Contact", "/contact"], ["Feedback", "/feedback"]];
  return <nav aria-label="Main" className="mb-5 rounded-2xl border border-line bg-card px-5 py-2 shadow-card">
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
      <Link href="/" className="flex items-center gap-2 text-sm font-bold max-sm:hidden"><Cross className="size-5 text-link" />{config?.clinic?.name ?? "HealthCare AI"}</Link>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="min-h-10 rounded-xl border border-line px-4 text-xs font-bold md:hidden">{t("Pages")}</button>
      <div className="flex items-center gap-4"><Link href={me ? "/app" : "/login"} className="text-sm font-bold text-link">{t(me ? "Dashboard" : "Sign in")}</Link><LinkBtn href="/book">{t("Book appointment")}</LinkBtn></div></div>
    <div className={cx("mt-1 flex-col text-sm md:flex md:flex-row md:flex-wrap md:justify-center md:gap-x-7 md:border-t md:border-line md:pt-1 xl:gap-x-10", open ? "flex" : "hidden")}>{links.map(([l, h]) => <Link key={l} href={h} onClick={() => setOpen(false)} aria-current={active === l ? "page" : undefined} className={cx("py-1.5 hover:text-link", active === l ? "font-bold text-link" : "text-soft")}>{t(l)}</Link>)}</div></nav>;
}
