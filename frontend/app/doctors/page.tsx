"use client";
import { useState } from "react";
import { useApp, useLoad, type Row } from "@/lib/app";
import { DirectoryTabs } from "@/components/directory-tabs";
import { Place, Tel } from "@/components/places";
import { Avatar, Card, Empty, Err, Input, Label, LanguagePill, LinkBtn, Loading, PageHead, PublicNav, Select, UrlQuery, Wrap } from "@/components/ui";

export default function Doctors() {
  const { t, lang } = useApp();
  const { data: places } = useLoad("/public/places");
  const { data: specs } = useLoad<Row[]>("/public/specialties");
  const [q, setQ] = useState(""); const [country, setCountry] = useState(""); const [area, setArea] = useState(""); const [hospital, setHospital] = useState(""); const [specialty, setSpecialty] = useState("");
  const query = new URLSearchParams(Object.entries({ country, area, hospital, specialty }).filter(([, v]) => v)).toString();
  const { data, error } = useLoad<Row[]>(`/public/doctors${query ? `?${query}` : ""}`);
  // The name box filters what is already loaded, so typing never waits for the server.
  const text = q.trim().toLowerCase();
  const list = data?.filter((d) => !text || `${d.full_name} ${d.full_name_bn ?? ""} ${d.specialty} ${d.specialty_bn} ${d.title} ${d.places.map((p: Row) => p.hospital).join(" ")}`.toLowerCase().includes(text));
  const areas: Row[] = places?.areas.filter((a: Row) => !country || a.country_code === country) ?? [];
  const hospitals: Row[] = places?.hospitals.filter((h: Row) => (!country || h.country_code === country) && (!area || h.area_id === +area)) ?? [];
  const pick = (label: string, value: string, set: (v: string) => void, all: string, options: [string | number, string][]) =>
    <Label label={t(label)}><Select value={value} onChange={(e) => set(e.target.value)}><option value="">{t(all)}</option>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Label>;
  return <Wrap>
    <PageHead title="Find a doctor" sub="Choose a country, area, hospital and type of doctor" pills={<LanguagePill />} /><PublicNav active="Doctors & hospitals" />
    <DirectoryTabs on="book" />
    <UrlQuery set={setQ} />
    <Card className="mb-5"><div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
      {pick("Country", country, (v) => { setCountry(v); setArea(""); setHospital(""); }, "All countries", places?.countries.map((c: Row) => [c.code, c.name]) ?? [])}
      {pick("Area", area, (v) => { setArea(v); setHospital(""); }, "All areas", areas.map((a) => [a.id, `${a.name}, ${a.city}`]))}
      {pick("Hospital", hospital, setHospital, "All hospitals", hospitals.map((h) => [h.id, h.name]))}
      {pick("Type of doctor", specialty, setSpecialty, "All types", specs?.map((s) => [s.id, lang === "bn" ? s.name_bn : s.name]) ?? [])}
      <Label label={t("Name")}><Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Doctor or hospital name")} /></Label>
    </div></Card>
    <Err text={error} />{!data && !error && <Loading />}{list && !list.length && <Card><Empty>{t("No doctors match your search.")}</Empty></Card>}
    <div className="grid items-start gap-5 md:grid-cols-2 xl:grid-cols-3">{list?.map((d) => <Card key={d.id}>
      <div className="flex items-center gap-4"><Avatar name={d.full_name} className="size-14 text-sm" /><div className="min-w-0"><h2 className="font-bold">{d.full_name}</h2><p className="text-xs text-soft">{lang === "bn" ? d.specialty_bn : d.title}</p>
        <p className="text-xs text-soft">{d.qualifications}</p>{d.reviews > 0 && <p className="text-xs font-bold text-warn">★ {d.rating} ({d.reviews})</p>}</div></div>
      <Tel label={t("Doctor's number")} number={d.phone} />
      <ul className="mt-3">{d.places.map((p: Row) => <Place key={p.hospital_id} doctor={d} p={p} />)}</ul>
      <LinkBtn kind="outline" href={`/doctors/${d.id}`} className="w-full">{t("View profile")}</LinkBtn></Card>)}</div></Wrap>;
}
