"use client";
import { useParams } from "next/navigation";
import { useApp, useLoad, type Row } from "@/lib/app";
import { Place, Tel } from "@/components/places";
import { Avatar, Card, Err, H2, LanguagePill, Loading, PageHead, PublicNav, Wrap } from "@/components/ui";

export default function Doctor() {
  const { id } = useParams<{ id: string }>(); const { t, lang, fmt } = useApp();
  const { data: d, error } = useLoad(`/public/doctors/${id}`);
  return <Wrap><PageHead title={d?.full_name ?? "Doctors"} sub={(lang === "bn" ? d?.specialty_bn : d?.title) ?? ""} pills={<LanguagePill />} /><PublicNav active="Doctors" /><Err text={error} />{!d && !error && <Loading />}
    {d && <div className="grid items-start gap-5 md:grid-cols-3"><Card className="md:col-span-2"><div className="flex items-center gap-4"><Avatar name={d.full_name} className="size-20 text-sm" /><div><p className="font-bold">{d.full_name}</p><p className="text-sm text-soft">{d.qualifications}</p>
        <p className="mt-1 text-xs font-bold text-ok">✓ {t("Licence checked")} {fmt(d.licence_checked_at, "date")}</p></div></div>
      {d.bio && <p className="mt-5 text-sm leading-6">{d.bio}</p>}
      <dl className="mt-6 grid gap-4 text-sm sm:grid-cols-3"><div><dt className="text-soft">{t("Consultation")}</dt><dd className="font-bold">{d.consultation_minutes} {t("min")}</dd></div>{d.reviews > 0 && <div><dt className="text-soft">{t("Rating")}</dt><dd className="font-bold">★ {d.rating} ({d.reviews})</dd></div>}</dl>
      <Tel label={t("Doctor's number")} number={d.phone} /></Card>
      <Card><H2>{t("Where this doctor sits")}</H2><ul className="mt-2">{d.places.map((p: Row) => <Place key={p.hospital_id} doctor={d} p={p} />)}</ul></Card></div>}</Wrap>;
}
