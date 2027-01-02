"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useApp, useLoad, type Row } from "@/lib/app";
import { DAYS } from "@/lib/labels";
import { AppHead } from "@/components/pills";
import { PROFILE, ProfileFields, profileOf, ShiftEditor, TimeOff, timeOffDone } from "@/components/doctor-forms";
import { hours, money } from "@/components/places";
import { Btn, Card, Check, Empty, Err, H2, Input, Label, Loading, Note, Pill, Select, Table } from "@/components/ui";

const HOSPITAL = { name: "", area_id: "" as string | number, address: "", phone: "", timezone: "", closed_days: [] as number[], opens: "" as string | null, closes: "" as string | null, online_booking: true, is_active: true };
const PLACE = { fee: "" as string | number | null, reception_phone: "", is_active: true, schedule: [] };
const placeOf = (d: Row) => ({ fee: d.fee === "" || d.fee == null ? null : Number(d.fee), reception_phone: d.reception_phone, is_active: d.is_active, schedule: d.schedule.map((s: Row) => ({ weekday: s.weekday, start_time: s.start_time.slice(0, 5), end_time: s.end_time.slice(0, 5) })) });

export default function Hospitals() {
  const { t, me } = useApp();
  if (me!.role !== "admin" && !me!.is_manager) return <Card><Empty>{t("Your role does not allow this action.")}</Empty></Card>;
  return <Manage />;
}
function Manage() {
  const { t, lang, me, api, config } = useApp(); const admin = me!.role === "admin";
  const { data: list, error, reload } = useLoad<Row[]>("/manage/hospitals");
  const { data: places, reload: rp } = useLoad("/manage/places");
  const { data: specs } = useLoad<Row[]>("/public/specialties");
  const [picked, setPicked] = useState(""); const [form, setForm] = useState<Row | null>(null); const [area, setArea] = useState({ country_code: "BD", city: "", name: "" });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(""); const [msg, setMsg] = useState("");
  useEffect(() => { setPicked(new URLSearchParams(location.search).get("hospital") ?? ""); }, []);
  const id = picked || (!admin ? list?.[0]?.id : "") || "", here = list?.find((h) => h.id === id);
  const run = async (f: () => Promise<string>) => { setErr(""); setMsg(""); setBusy(true); try { setMsg(await f()); reload(); rp(); } catch (e) { setErr((e as Error).message); scrollTo({ top: 0, behavior: "smooth" }); } setBusy(false); };
  const areaName = (a: Row) => `${a.name}, ${a.city} (${a.country_code})`;

  return <><AppHead title="Hospitals" sub={admin ? "Add and verify hospitals, open countries and manage who sits where" : "Your hospital, its doctors, their fees, phone numbers and weekly shifts"} /><div className="space-y-5">
    <Err text={err || error} />{msg && <Note tone="ok">{t(msg)}</Note>}
    <Card><div className="flex items-center justify-between gap-3"><H2>{t(admin ? "Hospitals" : "Your hospital")}</H2>{admin && <Btn aria-expanded={!!form && !form.id} onClick={() => setForm(form ? null : { ...HOSPITAL, closed_days: config?.hours?.closed_days ?? [] })}>{t(form ? "Close form" : "Add hospital")}</Btn>}</div>
      {form && <form className="mt-4 grid gap-4 rounded-2xl bg-page p-5 sm:grid-cols-2 lg:grid-cols-3" onSubmit={(e) => { e.preventDefault(); run(async () => {
        const body = { name: form.name, area_id: Number(form.area_id), address: form.address, phone: form.phone, timezone: form.timezone || undefined, closed_days: form.closed_days, opens: form.opens?.slice(0, 5) || null, closes: form.closes?.slice(0, 5) || null, online_booking: form.online_booking, is_active: form.is_active };
        await api(form.id ? `/manage/hospitals/${form.id}` : "/admin/hospitals", { method: form.id ? "PUT" : "POST", body }); setForm(null); return "Hospital saved."; }); }}>
        <Label label={`${t("Name")} *`}><Input required minLength={2} maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Label>
        <Label label={`${t("Area")} *`}><Select required value={form.area_id} onChange={(e) => setForm({ ...form, area_id: e.target.value })}><option value="">{t("Choose an area")}</option>{places?.areas.map((a: Row) => <option key={a.id} value={a.id}>{areaName(a)}</option>)}</Select></Label>
        <Label label={t("Address")}><Input maxLength={300} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></Label>
        <Label label={t("Phone")}><Input type="tel" maxLength={40} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Label>
        <Label label={t("Time zone (empty = the country's)")}><Input placeholder="Asia/Dhaka" maxLength={60} value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })} /></Label>
        <Label label={t("Opens at (empty = the clinic's usual hours)")}><Input type="time" value={form.opens?.slice(0, 5) ?? ""} required={!!form.closes} onChange={(e) => setForm({ ...form, opens: e.target.value })} /></Label>
        <Label label={t("Closes at")}><Input type="time" value={form.closes?.slice(0, 5) ?? ""} required={!!form.opens} onChange={(e) => setForm({ ...form, closes: e.target.value })} /></Label>
        <fieldset className="sm:col-span-full"><legend className="mb-3 text-xs font-bold">{t("Closed every week on")}</legend><div className="flex flex-wrap gap-x-6 gap-y-3">{DAYS.map((n, i) => <Check key={n} checked={form.closed_days.includes(i)} onChange={(e) => setForm({ ...form, closed_days: e.target.checked ? [...form.closed_days, i] : form.closed_days.filter((x: number) => x !== i) })}>{t(n)}</Check>)}</div></fieldset>
        <Check checked={form.online_booking} onChange={(e) => setForm({ ...form, online_booking: e.target.checked })}>{t("Patients can book online")}</Check>
        <Check checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })}>{t("Shown on the website")}</Check>
        <div className="flex flex-wrap gap-3 sm:col-span-full"><Btn type="submit" disabled={busy}>{t("Save hospital")}</Btn><Btn kind="outline" onClick={() => setForm(null)}>{t("Cancel")}</Btn></div>
        {!admin && <p className="text-xs text-soft sm:col-span-full">{t("If you change the name or area, an administrator has to verify the hospital again. It is hidden until then.")}</p>}</form>}
      <div className="mt-4">{!list ? !error && <Loading /> : !list.length ? <Empty>{t("No hospitals yet.")}</Empty> : <Table head={["Name", "Area", "Status", "Doctors", "Staff", ""]}>{list.map((h) => <tr key={h.id} className={h.id === id ? "bg-mint" : ""}>
        <td className="min-w-40 font-bold [overflow-wrap:anywhere]"><Link href={`/app/hospitals/${h.id}`} className="text-link hover:underline">{h.name}</Link><span className="block text-xs font-normal text-soft">{h.phone}</span></td><td>{h.area}, {h.city}<span className="block text-xs text-soft">{h.country}</span></td>
        <td><Pill tone={h.verified_at ? "ok" : "warn"}>{t(h.verified_at ? "Verified" : "Not verified yet")}</Pill>{!h.is_active && <Pill tone="warn">{t("Hidden")}</Pill>}</td><td>{h.doctors}</td><td>{h.staff}</td>
        <td><span className="flex flex-wrap gap-2"><Btn kind="outline" onClick={() => { setForm({ ...HOSPITAL, ...h }); setMsg(""); }}>{t("Edit")}</Btn><Btn kind="soft" onClick={() => { setPicked(h.id); setMsg(""); }}>{t("Doctors")}</Btn>
          {admin && <Btn kind="soft" disabled={busy} onClick={() => confirm(h.verified_at ? `Remove verification of ${h.name}? It is taken off the website.` : `Verify ${h.name}? Patients will see it and its checked doctors.`) && run(async () => { await api(`/admin/hospitals/${h.id}/verify`, { method: "POST", body: { verified: !h.verified_at } }); return h.verified_at ? "Verification removed." : "Hospital verified."; })}>{t(h.verified_at ? "Remove verification" : "Verify")}</Btn>}</span></td></tr>)}</Table>}</div></Card>

    {here && <HospitalDoctors key={here.id} h={here} specs={specs ?? []} countries={places?.countries ?? []} changed={reload} lang={lang} />}

    {admin && <Card><H2>{t("Countries and areas")}</H2><p className="mt-2 text-xs text-soft">{t("A hospital can be verified only in an open country. Open a country after its legal and privacy check.")}</p>
      <form className="mt-4 flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); run(async () => { await api("/admin/areas", { method: "POST", body: area }); setArea({ ...area, name: "" }); return "Area saved."; }); }}>
        <Label label={t("Country")}><Select value={area.country_code} onChange={(e) => setArea({ ...area, country_code: e.target.value })}>{places?.countries.map((c: Row) => <option key={c.code} value={c.code}>{c.name}</option>)}</Select></Label>
        <Label label={`${t("City")} *`}><Input required minLength={2} maxLength={80} value={area.city} onChange={(e) => setArea({ ...area, city: e.target.value })} /></Label>
        <Label label={`${t("Area")} *`}><Input required minLength={2} maxLength={80} value={area.name} onChange={(e) => setArea({ ...area, name: e.target.value })} /></Label><Btn type="submit" disabled={busy}>{t("Add area")}</Btn></form>
      <ul className="mt-4 divide-y divide-line">{places?.countries.map((c: Row) => <li key={c.code} className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm"><span><b>{c.name}</b> <span className="text-xs text-soft">{c.currency} • {t("Emergency number")} {c.emergency_number}</span></span>
        <span className="flex items-center gap-3"><Pill tone={c.is_open ? "ok" : "warn"}>{t(c.is_open ? "Open" : "Closed")}</Pill><Btn kind="soft" disabled={busy} onClick={() => confirm(c.is_open ? `Close ${c.name}?` : `Open ${c.name}? Only do this after its legal and privacy check.`) && run(async () => { await api(`/admin/countries/${c.code}`, { method: "POST", body: { is_open: !c.is_open } }); return "Saved."; })}>{t(c.is_open ? "Close" : "Open")}</Btn></span></li>)}</ul></Card>}
  </div></>;
}

/** The doctors who sit at one hospital. */
function HospitalDoctors({ h, specs, countries, changed, lang }: { h: Row; specs: Row[]; countries: Row[]; changed: () => void; lang: "en" | "bn" }) {
  const { t, me, api } = useApp(); const base = `/manage/hospitals/${h.id}/doctors`;
  const { data, error, reload } = useLoad<Row[]>(base);
  // add = a new doctor; place = fee and shifts (also for a doctor already on the system); profile = name, licence and the rest
  const [form, setForm] = useState<{ kind: "add" | "place" | "profile"; d: Row } | null>(null); const [off, setOff] = useState<Row | null>(null); const [q, setQ] = useState("");
  const { data: found } = useLoad<Row[]>(q.trim().length >= 3 ? `/manage/doctor-search?q=${encodeURIComponent(q.trim())}` : null);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(""); const [msg, setMsg] = useState("");
  const run = async (f: () => Promise<string>) => { setErr(""); setMsg(""); setBusy(true); try { setMsg(await f()); setForm(null); setOff(null); setQ(""); reload(); changed(); } catch (e) { setErr((e as Error).message); } setBusy(false); };
  const set = (d: Row) => setForm({ kind: form!.kind, d });
  const save = () => run(async () => {
    const { kind, d } = form!;
    if (kind === "add") await api(base, { method: "POST", body: { ...profileOf(d), ...placeOf(d) } });
    else if (kind === "profile") await api(`${base}/${d.id}/profile`, { method: "PUT", body: profileOf(d) });
    else await api(`${base}/${d.id}`, { method: "PUT", body: placeOf(d) });
    return "Doctor saved.";
  });
  const mine = me!.role === "admin" || me!.hospital_id === h.id;

  return <Card><div className="flex flex-wrap items-center justify-between gap-3"><H2>{t("Doctors at")} {h.name}</H2><Btn onClick={() => setForm(form?.kind === "add" ? null : { kind: "add", d: { ...PROFILE, ...PLACE, specialty_id: specs[0]?.id ?? 1, licence_country: h.country_code } })}>{t(form?.kind === "add" ? "Close form" : "Add a new doctor")}</Btn></div>
    <div className="mt-3 space-y-2"><Err text={err || error} />{msg && <Note tone="ok">{t(msg)}</Note>}</div>
    <Label className="mt-3 max-w-md" label={t("Already on the system? Search by name or licence number")}><Input type="search" value={q} onChange={(e) => setQ(e.target.value)} /></Label>
    {found && q.trim().length >= 3 && <ul className="mt-2 max-w-xl divide-y divide-line">{found.filter((f) => !data?.some((d) => d.id === f.id)).map((f) => <li key={f.id} className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm"><span><b>{f.full_name}</b><span className="block text-xs text-soft">{f.specialty}{f.hospitals ? ` • ${f.hospitals}` : ""}</span></span><Btn kind="soft" onClick={() => setForm({ kind: "place", d: { ...PLACE, id: f.id, full_name: f.full_name } })}>{t("Add to this hospital")}</Btn></li>)}{!found.length && <li className="py-2 text-sm text-soft">{t("No doctors match your search.")}</li>}</ul>}
    {form && <form className="mt-4 grid gap-4 rounded-2xl bg-page p-5 sm:grid-cols-2 lg:grid-cols-3" onSubmit={(e) => { e.preventDefault(); save(); }}>
      {form.kind !== "add" && <p className="text-sm font-bold sm:col-span-full">{form.d.full_name}</p>}
      {form.kind !== "place" && <ProfileFields d={form.d} set={set} specs={specs} countries={countries} />}
      {form.kind !== "profile" && <><Label label={`${t("Consultation fee")} (${h.currency})`}><Input type="number" min={0} value={form.d.fee ?? ""} onChange={(e) => set({ ...form.d, fee: e.target.value })} /></Label>
        <Label label={t("Reception phone for this doctor")}><Input type="tel" maxLength={40} value={form.d.reception_phone} onChange={(e) => set({ ...form.d, reception_phone: e.target.value })} /></Label>
        <div className="self-end pb-3"><Check checked={form.d.is_active} onChange={(e) => set({ ...form.d, is_active: e.target.checked })}>{t("Sits at this hospital")}</Check></div>
        <ShiftEditor value={form.d.schedule} set={(schedule) => set({ ...form.d, schedule })} closed={h.closed_days} /></>}
      <div className="flex flex-wrap gap-3 sm:col-span-full"><Btn type="submit" disabled={busy}>{t("Save doctor")}</Btn><Btn kind="outline" onClick={() => setForm(null)}>{t("Cancel")}</Btn></div></form>}
    <div className="mt-4">{!data ? !error && <Loading /> : !data.length ? <Empty>{t("No doctors yet.")}</Empty> : <Table head={["Name", "Fee", "Reception phone", "Shifts", ""]}>{data.map((d) => <tr key={d.id}>
      <td className="font-bold">{d.full_name}<span className="block text-xs font-normal text-soft">{d.specialty}</span>{!d.licence_checked_at && <Pill tone="warn">{t("Licence not checked, so not public")}</Pill>}{!d.is_active && <Pill tone="warn">{t("Not sitting here")}</Pill>}</td>
      <td>{money(d.fee, h.currency, t("Not set"))}</td><td>{d.reception_phone || "—"}</td><td className="text-xs">{d.schedule.length ? hours(d.schedule, lang) : <Pill tone="warn">{t("None, cannot be booked")}</Pill>}</td>
      <td><span className="flex flex-wrap gap-2"><Btn kind="outline" onClick={() => setForm({ kind: "place", d: { ...d } })}>{t("Fee and shifts")}</Btn>{d.editable && <Btn kind="soft" onClick={() => setForm({ kind: "profile", d: { ...d } })}>{t("Profile")}</Btn>}{mine && <Btn kind="soft" onClick={() => setOff(d)}>{t("Time off")}</Btn>}</span></td></tr>)}</Table>}</div>
    {off && <TimeOff name={off.full_name} busy={busy} cancel={() => setOff(null)} save={(body) => run(async () => { const r = await api<Row>(`${base}/${off.id}/time-off`, { method: "POST", body }); return timeOffDone(r.appointments_to_move); })} />}
  </Card>;
}
