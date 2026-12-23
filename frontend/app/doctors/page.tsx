"use client";
import { useState } from "react";
import { useApp, useLoad, type Row } from "@/lib/app";
import { Avatar, Card, CountryPill, Empty, Err, LanguagePill, LinkBtn, Loading, PageHead, PublicNav, Wrap } from "@/components/ui";

export default function Doctors() {
  const { t, lang, fmt } = useApp();
  const { data, error } = useLoad<Row[]>("/public/doctors");
  const { data: specs } = useLoad<Row[]>("/public/specialties");
  const [q, setQ] = useState(""); const [on, setOn] = useState<number[]>([]); const [week, setWeek] = useState(false);
  const list = data?.filter((d) => (!on.length || on.includes(d.specialty_id)) && (!week || (d.next_available && Date.parse(d.next_available) < Date.now() + 7 * 864e5))
    && `${d.full_name} ${d.specialty} ${d.specialty_bn} ${d.title}`.toLowerCase().includes(q.toLowerCase()));
  return <Wrap>
    <PageHead title="Find the right care team" sub="Search by name or specialty, and filter by availability" pills={<><CountryPill /><LanguagePill /></>} /><PublicNav active="Doctors" />
    <input type="search" aria-label={t("Search doctors by name or specialty")} placeholder={t("Search doctors by name or specialty")} value={q} onChange={(e) => setQ(e.target.value)} className="mb-5 min-h-14 w-full rounded-2xl border border-line px-6 text-sm" />
    <div className="grid items-start gap-5 md:grid-cols-[230px_1fr]">
      <Card><fieldset><legend className="font-bold">{t("Filter doctors")}</legend><div className="mt-4 grid grid-cols-2 gap-4 md:grid-cols-1">{specs?.map((s) => <label key={s.id} className="flex items-center gap-3 text-sm"><input type="checkbox" className="size-4 accent-blue-600" checked={on.includes(s.id)} onChange={() => setOn(on.includes(s.id) ? on.filter((x) => x !== s.id) : [...on, s.id])} />{lang === "bn" ? s.name_bn : s.name}</label>)}</div></fieldset>
        <p className="mt-8 text-sm font-bold">{t("Availability")}</p><button type="button" aria-pressed={week} onClick={() => setWeek(!week)} className={`mt-3 rounded-full px-5 py-2 text-xs font-bold ${week ? "bg-brand text-white" : "bg-mint text-ok"}`}>{t("THIS WEEK")}</button></Card>
      <div><Err text={error} />{!data && !error && <Loading />}{list && !list.length && <Empty>{t("No doctors match your search.")}</Empty>}
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">{list?.map((d) => <Card key={d.id} className="flex flex-col"><div className="mx-auto mb-5 mt-3"><Avatar name={d.full_name} /></div><h2 className="text-sm font-bold">{d.full_name}</h2><p className="mt-2 text-xs text-soft">{lang === "bn" ? d.specialty_bn : d.title}</p>
          <p className="mt-3 border-b border-line pb-4 text-xs font-bold text-ok">{d.reviews ? `${d.rating} • ${d.reviews} ${t("reviews")}` : t("No reviews yet")}</p><p className="mt-5 text-xs text-soft">{t("Next available")}</p><p className="mb-8 mt-2 text-sm font-bold">{d.next_available ? fmt(d.next_available) : t("No free times in the next 3 weeks")}</p>
          <LinkBtn href={`/doctors/${d.id}`} className="mt-auto w-full">{t("View profile")}</LinkBtn></Card>)}</div></div>
    </div></Wrap>;
}
