"use client";
/** Parts shared by Clinic setup (administrators) and Hospitals (administrators and hospital managers). */
import { useState } from "react";
import { useApp, type Row } from "@/lib/app";
import { DAYS } from "@/lib/labels";
import { Area, Btn, Check, Input, Label, Select } from "@/components/ui";

export type Shift = { weekday: number; start_time: string; end_time: string };
export const PROFILE = { full_name: "", title: "", specialty_id: 1, qualifications: "", bio: "", consultation_minutes: 20, phone: "", show_phone: false, licence_number: "", licence_country: "" as string | null };
/** Only the fields the server takes. An empty country is sent as "none". */
export const profileOf = (d: Row) => ({ ...Object.fromEntries(Object.keys(PROFILE).map((k) => [k, d[k]])), licence_country: d.licence_country || null });

export function ProfileFields({ d, set, specs, countries }: { d: Row; set: (d: Row) => void; specs: Row[]; countries: Row[] }) {
  const { t } = useApp(); const up = (k: string, v: unknown) => set({ ...d, [k]: v });
  return <><Label label={`${t("Full name")} *`}><Input required minLength={3} value={d.full_name} onChange={(e) => up("full_name", e.target.value)} /></Label><Label label={`${t("Title")} *`}><Input required minLength={2} placeholder="Dermatologist" value={d.title} onChange={(e) => up("title", e.target.value)} /></Label>
    <Label label={t("Type of doctor")}><Select value={d.specialty_id} onChange={(e) => up("specialty_id", +e.target.value)}>{specs.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select></Label><Label label={t("Qualifications")}><Input maxLength={300} value={d.qualifications} onChange={(e) => up("qualifications", e.target.value)} /></Label>
    <Label label={`${t("Minutes per visit")} *`}><Input required type="number" min={5} max={180} value={d.consultation_minutes} onChange={(e) => up("consultation_minutes", +e.target.value)} /></Label><Label label={t("Licence number")}><Input maxLength={60} value={d.licence_number} onChange={(e) => up("licence_number", e.target.value)} /></Label>
    <Label label={t("Country of the licence")}><Select value={d.licence_country ?? ""} onChange={(e) => up("licence_country", e.target.value)}><option value="">—</option>{countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</Select></Label><Label label={t("Doctor's number")}><Input type="tel" maxLength={40} value={d.phone} onChange={(e) => up("phone", e.target.value)} /></Label>
    <div className="self-end pb-3"><Check checked={d.show_phone} onChange={(e) => up("show_phone", e.target.checked)}>{t("Show this number to patients")}</Check></div>
    <Label className="sm:col-span-full" label={t("About")}><Area rows={2} maxLength={2000} value={d.bio} onChange={(e) => up("bio", e.target.value)} /></Label></>;
}

export function ShiftEditor({ value, set, closed }: { value: Shift[]; set: (v: Shift[]) => void; closed: number[] }) {
  const { t } = useApp(); const shut = (k: number) => closed.includes(k);
  const nextOpen = (k: number) => [0, 1, 2, 3, 4, 5, 6].map((n) => (k + n) % 7).find((n) => !shut(n)) ?? 0;
  return <fieldset className="space-y-2 sm:col-span-full"><legend className="mb-2 text-xs font-bold text-soft">{t("Weekly schedule")}</legend>
    {value.map((x, i) => { const up = (k: string, v: string | number) => set(value.map((y, j) => (i === j ? { ...y, [k]: v } : y)));
      return <div key={i} className="flex flex-wrap items-center gap-2"><Select aria-label={t("Day")} className="!mt-0 !w-40" value={x.weekday} onChange={(e) => up("weekday", +e.target.value)}>{DAYS.map((n, k) => <option key={n} value={k} disabled={shut(k)}>{t(n)}{shut(k) ? ` (${t("closed")})` : ""}</option>)}</Select>
        <Input aria-label={t("From")} type="time" required className="!mt-0 !w-32" value={x.start_time.slice(0, 5)} onChange={(e) => up("start_time", e.target.value)} /><Input aria-label={t("To")} type="time" required className="!mt-0 !w-32" value={x.end_time.slice(0, 5)} onChange={(e) => up("end_time", e.target.value)} />
        <button type="button" className="text-xs font-bold text-bad" onClick={() => set(value.filter((_, j) => j !== i))}>{t("Remove")}</button></div>; })}
    <Btn kind="soft" onClick={() => { const l = value.at(-1); set([...value, { weekday: nextOpen(l ? l.weekday + 1 : 5), start_time: l?.start_time ?? "09:00", end_time: l?.end_time ?? "13:00" }]); }}>{t("Add shift")}</Btn></fieldset>;
}

export function TimeOff({ name, busy, save, cancel }: { name: string; busy: boolean; save: (body: { starts_at: string; ends_at: string }) => void; cancel: () => void }) {
  const { t } = useApp(); const [off, setOff] = useState({ from: "", to: "" });
  return <form className="mt-4 flex flex-wrap items-end gap-3 rounded-2xl bg-page p-5" onSubmit={(e) => { e.preventDefault(); save({ starts_at: new Date(off.from).toISOString(), ends_at: new Date(off.to).toISOString() }); }}><p className="w-full text-sm font-bold">{t("Time off for")} {name}</p><Label label={t("From")}><Input type="datetime-local" required value={off.from} onChange={(e) => setOff({ ...off, from: e.target.value })} /></Label><Label label={t("To")}><Input type="datetime-local" required min={off.from} value={off.to} onChange={(e) => setOff({ ...off, to: e.target.value })} /></Label><Btn type="submit" disabled={busy}>{t("Add time off")}</Btn><Btn kind="outline" onClick={cancel}>{t("Cancel")}</Btn></form>;
}
export const timeOffDone = (n: number) => `Time off added. ${n} existing appointment(s) must be moved. The patients are asked to choose a new time, and the front desk has a task.`;
