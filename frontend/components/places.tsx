"use client";
/** How a hospital's hours, fee and phone numbers are shown, on the search pages and in booking. */
import { clock, useApp, type Row } from "@/lib/app";
import { LinkBtn } from "@/components/ui";

export const money = (amount: number | string | null | undefined, currency: string, ask: string) =>
  amount == null ? ask : currency === "BDT" ? `৳${Number(amount).toLocaleString()}` : `${currency} ${Number(amount).toLocaleString()}`;

export const weekday = (i: number, lang: string, long = false) =>
  new Intl.DateTimeFormat(lang === "bn" ? "bn-BD" : "en-GB", { weekday: long ? "long" : "short", timeZone: "UTC" }).format(new Date(Date.UTC(2024, 0, 1 + i)));

export const hours = (schedule: Row[], lang: "en" | "bn") => schedule.map((s) => `${weekday(s.weekday, lang)} ${clock(s.start_time, lang)}–${clock(s.end_time, lang)}`).join(", ");

/** "Open 9:00 AM–8:00 PM" and the weekly closed days of a hospital. Without hours of its own, it follows the clinic's. */
export function OpenHours({ h }: { h: Row }) {
  const { t, lang, config } = useApp(), usual = config?.hours, open = h.opens ?? usual?.open, close = h.closes ?? usual?.close, closed: number[] = h.closed_days ?? [];
  return <>{open && close && <p>{t("Opening hours")}: <b>{clock(open, lang)}–{clock(close, lang)}</b></p>}<p>{t("Closed every week on")}: <b>{closed.length ? closed.map((d) => weekday(d, lang, true)).join(", ") : t("No closed days")}</b></p></>;
}

export const Tel = ({ label, number }: { label: string; number?: string | null }) => number
  ? <p className="mt-1 text-xs text-soft">{label}: <a className="font-bold text-link underline" href={`tel:${number.replace(/[^0-9+]/g, "")}`}>{number}</a></p> : null;

/** One hospital where a doctor sits: fee, phone numbers, hours and the next free time. */
export function Place({ doctor, p }: { doctor: Row; p: Row }) {
  const { t, lang, fmt } = useApp();
  return <li className="border-t border-line py-4 first:border-0">
    <p className="text-sm font-bold [overflow-wrap:anywhere]">{p.hospital}</p><p className="text-xs text-soft">{p.area}, {p.city}, {p.country}</p>{p.address && <p className="text-xs text-soft">{p.address}</p>}
    <p className="mt-2 text-xs text-soft">{t("Consultation fee")}: <b className="text-ink">{money(p.fee, p.currency, t("Ask the front desk"))}</b></p>
    <Tel label={t("Reception")} number={p.reception_phone} />
    {!!p.schedule.length && <p className="mt-1 text-xs text-soft">{hours(p.schedule, lang)}</p>}
    <p className="mt-2 text-xs text-soft">{t("Next available")}: <b className="text-ink">{p.next_available ? fmt(p.next_available, "full", p.timezone) : t("No free times in the next 3 weeks")}</b></p>
    {p.online_booking ? <LinkBtn href={`/book?doctor=${doctor.id}&hospital=${p.hospital_id}`} className="mt-3 w-full">{t("Book appointment")}</LinkBtn>
      : <p className="mt-2 text-xs font-bold text-warn">{t("This hospital takes appointments by phone.")}</p>}
  </li>;
}
