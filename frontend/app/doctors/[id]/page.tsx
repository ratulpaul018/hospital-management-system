"use client";
import { useParams } from "next/navigation";
import { useApp, useLoad } from "@/lib/app";
import { Avatar, Card, CountryPill, Err, H2, LanguagePill, LinkBtn, Loading, PageHead, PublicNav, Wrap } from "@/components/ui";

const dayName = (i: number, lang: string) => new Intl.DateTimeFormat(lang === "bn" ? "bn-BD" : "en-GB", { weekday: "long", timeZone: "UTC" }).format(new Date(Date.UTC(2024, 0, 1 + i)));
export default function Doctor() {
  const { id } = useParams<{ id: string }>(); const { t, lang, fmt } = useApp();
  const { data: d, error } = useLoad(`/public/doctors/${id}`);
  return <Wrap><PageHead title={d?.full_name ?? "Doctors"} sub={(lang === "bn" ? d?.specialty_bn : d?.title) ?? ""} pills={<><CountryPill /><LanguagePill /></>} /><PublicNav active="Doctors" /><Err text={error} />{!d && !error && <Loading />}
    {d && <div className="grid gap-5 md:grid-cols-3"><Card className="md:col-span-2"><div className="flex items-center gap-4"><Avatar name={d.full_name} className="size-20 text-sm" /><div><p className="font-bold">{d.full_name}</p><p className="text-sm text-soft">{d.qualifications}</p></div></div><p className="mt-5 text-sm leading-6">{d.bio}</p>
      <dl className="mt-6 grid gap-4 text-sm sm:grid-cols-3"><div><dt className="text-soft">{t("Consultation")}</dt><dd className="font-bold">{d.consultation_minutes} {t("min")}</dd></div><div><dt className="text-soft">{t("Consultation fee")}</dt><dd className="font-bold">{d.fee_bdt != null ? `৳${Number(d.fee_bdt).toLocaleString()}` : t("Ask the front desk")}</dd></div><div><dt className="text-soft">{t("Next available")}</dt><dd className="font-bold">{d.next_available ? fmt(d.next_available) : "—"}</dd></div></dl>
      <LinkBtn href={`/book?doctor=${d.id}`} className="mt-7">{t("Book appointment")}</LinkBtn></Card>
      <Card><H2>{t("Weekly schedule")}</H2><ul className="mt-3 space-y-2 text-sm">{d.schedule.map((s: { weekday: number; start_time: string; end_time: string }, i: number) => <li key={i} className="flex justify-between gap-3"><span>{dayName(s.weekday, lang)}</span><span className="text-soft">{s.start_time.slice(0, 5)}–{s.end_time.slice(0, 5)}</span></li>)}</ul></Card></div>}</Wrap>;
}
