"use client";
import Link from "next/link";
import { useState } from "react";
import { DirectoryTabs } from "@/components/directory-tabs";
import { Tel } from "@/components/places";
import { Card, Empty, Err, Input, Label, LanguagePill, Loading, Note, PageHead, PublicNav, Select, UrlQuery, Wrap } from "@/components/ui";
import { useApp, useLoad, type Row } from "@/lib/app";

const report = (about: string) => `/contact?kind=correction&about=${encodeURIComponent(about)}`;

export default function Directory() {
  const { t, fmt } = useApp();
  const [q, setQ] = useState(""); const [city, setCity] = useState(""); const [specialty, setSpecialty] = useState("");
  const query = new URLSearchParams(Object.entries({ q: q.trim(), city, specialty }).filter(([, v]) => v)).toString();
  const { data, error } = useLoad<Row>(`/public/directory${query ? `?${query}` : ""}`);
  const fix = (about: string) => <Link className="text-xs font-bold text-link underline" href={report(about)}>{t("Correct or remove")}</Link>;
  return <Wrap>
    <PageHead title="Hospital directory" sub="Contact details of hospitals and doctors" pills={<LanguagePill />} /><PublicNav active="Doctors & hospitals" />
    <DirectoryTabs on="directory" /><UrlQuery set={setQ} />
    <div className="mb-5"><Note>{t("Information only. These hospitals are not partners of this website. Call them to make an appointment and to confirm times.")}</Note></div>
    <Card className="mb-5"><div className="grid gap-4 sm:grid-cols-3">
      <Label label={t("Name")}><Input type="search" maxLength={80} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Doctor or hospital name")} /></Label>
      <Label label={t("City")}><Select value={city} onChange={(e) => setCity(e.target.value)}><option value="">{t("All cities")}</option>{data?.cities.map((c: string) => <option key={c}>{c}</option>)}</Select></Label>
      {!!data?.specialties.length && <Label label={t("Type of doctor")}><Select value={specialty} onChange={(e) => setSpecialty(e.target.value)}><option value="">{t("All types")}</option>{data.specialties.map((s: string) => <option key={s}>{s}</option>)}</Select></Label>}
    </div></Card>
    <Err text={error} />{!data && !error && <Loading />}{data && !data.hospitals.length && <Card><Empty>{t("Nothing matches your search.")}</Empty></Card>}
    <div className="grid items-start gap-5 md:grid-cols-2">{data?.hospitals.map((h: Row) => <Card key={h.id}>
      <h2 className="font-bold [overflow-wrap:anywhere]">{h.name}</h2><p className="text-xs text-soft">{h.address || h.city}</p>
      <Tel label={t("Appointment number")} number={h.phone} />
      {h.website && <p className="mt-1 text-xs"><a className="font-bold text-link underline" href={h.website} target="_blank" rel="noopener noreferrer">{t("Website")}</a></p>}
      {!!h.doctors.length && <ul className="mt-3">{h.doctors.map((d: Row) => <li key={d.id} className="border-t border-line py-3">
        <p className="text-sm font-bold">{d.name}</p><p className="text-xs text-soft">{d.specialty}{d.qualifications && ` • ${d.qualifications}`}</p>
        {d.chamber_times && <p className="text-xs text-soft">{t("Chamber times")}: {d.chamber_times}</p>}<Tel label={t("Appointment number")} number={d.phone || h.phone} />{fix(`${d.name}, ${h.name}`)}</li>)}</ul>}
      <p className="mt-3 border-t border-line pt-3 text-[11px] text-soft">{t("Source:")} {h.source_url ? <a className="underline" href={h.source_url} target="_blank" rel="noopener noreferrer">{h.source_name}</a> : h.source_name}. {t("Checked on")} {fmt(h.checked_on, "date")}.</p>
      {fix(h.name)}</Card>)}</div>
    {!!data?.hospitals.length && <p className="mt-5 text-[11px] text-soft">Contains public sector information licensed under the <a className="underline" href="https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/" target="_blank" rel="noopener noreferrer">Open Government Licence v3.0</a>.</p>}
  </Wrap>;
}
