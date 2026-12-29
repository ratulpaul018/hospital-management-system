"use client";
import { useState } from "react";
import { clock, useApp, useLoad, type Row } from "@/lib/app";
import { Icon } from "@/components/icons";
import { Avatar, Card, CountryPill, Empty, Err, LanguagePill, LinkBtn, Loading, PageHead, PublicNav, UrlQuery, Wrap } from "@/components/ui";

const chip = "rounded-full bg-leaf px-4 py-1.5 text-[11px] font-bold text-ok hover:brightness-95";
export default function Doctors() {
  const { t, lang, fmt } = useApp();
  const { data, error } = useLoad<Row[]>("/public/doctors");
  const { data: specs } = useLoad<Row[]>("/public/specialties");
  const [q, setQ] = useState(""); const [on, setOn] = useState<number[]>([]); const [week, setWeek] = useState(false);
  const list = data?.filter((d) => (!on.length || on.includes(d.specialty_id)) && (!week || (d.next_available && Date.parse(d.next_available) < Date.now() + 7 * 864e5))
    && `${d.full_name} ${d.specialty} ${d.specialty_bn} ${d.title}`.toLowerCase().includes(q.toLowerCase()));
  return <Wrap>
    <PageHead title="Find the right care team" sub="Search by name or specialty, and filter by availability" pills={<><CountryPill /><LanguagePill /></>} /><PublicNav active="Doctors" />
    <UrlQuery set={setQ} />
    <div className="mb-5 flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-card px-5 py-2.5 shadow-card"><Icon name="search" className="size-6 text-link" /><input type="search" aria-label={t("Search doctors by name or specialty")} placeholder={t("Search doctors by name or specialty")} value={q} onChange={(e) => setQ(e.target.value)} className="min-h-11 min-w-0 flex-1 rounded-lg px-1 text-sm" />
      {specs?.filter((s) => on.includes(s.id)).map((s) => <button type="button" key={s.id} onClick={() => setOn(on.filter((x) => x !== s.id))} className={chip}>{lang === "bn" ? s.name_bn : s.name} <span aria-hidden>×</span></button>)}{week && <button type="button" onClick={() => setWeek(false)} className={chip}>{t("THIS WEEK")} <span aria-hidden>×</span></button>}</div>
    <div className="grid items-start gap-5 md:grid-cols-[230px_1fr] xl:grid-cols-[270px_1fr]">
      <Card><fieldset><legend className="font-bold">{t("Filter doctors")}</legend><div className="mt-5 grid grid-cols-2 gap-5 md:grid-cols-1 md:gap-7">{specs?.map((s) => <label key={s.id} className="flex items-center gap-3 text-sm"><input type="checkbox" className="size-[18px]" checked={on.includes(s.id)} onChange={() => setOn(on.includes(s.id) ? on.filter((x) => x !== s.id) : [...on, s.id])} />{lang === "bn" ? s.name_bn : s.name}</label>)}</div></fieldset>
        <p className="mt-10 text-sm font-bold">{t("Availability")}</p><button type="button" aria-pressed={week} onClick={() => setWeek(!week)} className={`mt-3 rounded-full px-7 py-2 text-[11px] font-bold ${week ? "grad text-white" : "bg-leaf text-ok"}`}>{t("THIS WEEK")}</button></Card>
      <div><Err text={error} />{!data && !error && <Loading />}{list && !list.length && <Card><Empty>{t("No doctors match your search.")}</Empty></Card>}
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">{list?.map((d) => <Card key={d.id} className="flex flex-col overflow-hidden !p-0"><div className="h-20 rounded-b-xl bg-linear-to-r from-mint to-leaf" /><div className="mx-auto -mt-10 rounded-full border-[6px] border-card"><Avatar name={d.full_name} className="size-[72px] text-xs" /></div>
          <div className="flex flex-1 flex-col p-5 pt-3"><div className="border-b border-line pb-5 text-center"><h2 className="font-bold">{d.full_name}</h2><p className="mt-1.5 text-xs text-soft">{lang === "bn" ? d.specialty_bn : d.title}</p><p className="mt-3 text-xs font-bold text-ok">{d.reviews ? `${d.rating} • ${d.reviews} ${t("reviews")}` : t("No reviews yet")}</p></div>
            <p className="mt-4 text-xs text-soft">{t("Consultation fee")}: <b className="text-ink">{d.fee_bdt != null ? `৳${Number(d.fee_bdt).toLocaleString()}` : t("Ask the front desk")}</b></p>
            {!!d.schedule?.length && <p className="mt-1 text-xs text-soft">{d.schedule.map((s: Row) => `${new Intl.DateTimeFormat(lang === "bn" ? "bn-BD" : "en-GB", { weekday: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2024, 0, 1 + s.weekday)))} ${clock(s.start_time, lang)}–${clock(s.end_time, lang)}`).join(", ")}</p>}
            <p className="mt-4 text-xs text-soft">{t("Next available")}</p><p className="mb-10 mt-2 text-[15px] font-bold">{d.next_available ? fmt(d.next_available) : t("No free times in the next 3 weeks")}</p>
            <LinkBtn href={`/doctors/${d.id}`} className="mt-auto w-full">{t("View profile")}</LinkBtn></div></Card>)}</div></div>
    </div></Wrap>;
}
