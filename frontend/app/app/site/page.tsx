"use client";
/** Administrators: messages from the website, and the entries of the public directory. */
import { useState } from "react";
import { AppHead } from "@/components/pills";
import { Btn, Card, Check, Empty, Err, H2, Input, Label, Loading, Note, Pill, Select } from "@/components/ui";
import { useApp, useLoad, type Row } from "@/lib/app";

const KIND: Record<string, string> = { feedback: "Feedback", contact: "Question", correction: "Correction", data_request: "Data request" };
const HOSPITAL = { name: "", city: "", address: "", phone: "", website: "", source_name: "", source_url: "", is_active: true };
const DOCTOR = { hospital_id: "", name: "", specialty: "", qualifications: "", chamber_times: "", phone: "", permission_by: "", permission_on: "", is_active: true };
const LABELS: Record<string, string> = { name: "Name", city: "City", address: "Address", phone: "Appointment number", website: "Website", source_name: "Where this came from", source_url: "Source link",
  specialty: "Specialty", qualifications: "Qualifications", chamber_times: "Chamber times", permission_by: "Who gave written permission", permission_on: "Permission date" };
const NEEDED = ["name", "city", "specialty", "permission_by", "permission_on", "source_name"];

function Editor({ kind, entry, hospitals, done }: { kind: "hospitals" | "doctors"; entry: Row; hospitals: Row[]; done: () => void }) {
  const { t, api } = useApp(); const blank: Row = kind === "hospitals" ? HOSPITAL : DOCTOR;
  const [f, setF] = useState<Row>(() => Object.fromEntries(Object.entries(blank).map(([k, v]) => [k, k === "permission_on" ? String(entry[k] ?? "").slice(0, 10) : entry[k] ?? v])));
  const [err, setErr] = useState("");
  async function save(e: React.FormEvent) {
    e.preventDefault(); setErr("");
    try { await api(`/admin/directory/${kind}${entry.id ? `/${entry.id}` : ""}`, { method: entry.id ? "PUT" : "POST", body: f }); done(); } catch (x) { setErr((x as Error).message); }
  }
  return <form onSubmit={save} className="mt-4 grid gap-4 rounded-2xl bg-page p-4 sm:grid-cols-2">
    {kind === "doctors" && <Label label={t("Hospital")}><Select required value={f.hospital_id} onChange={(e) => setF({ ...f, hospital_id: e.target.value })}><option value="" />{hospitals.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</Select></Label>}
    {Object.keys(blank).filter((k) => k in LABELS).map((k) => <Label key={k} label={t(LABELS[k])}><Input type={k === "permission_on" ? "date" : "text"} required={NEEDED.includes(k) || (k === "phone" && kind === "hospitals")} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></Label>)}
    <Check checked={f.is_active} onChange={(e) => setF({ ...f, is_active: e.target.checked })}>{t("Shown on the website")}</Check>
    <div className="space-y-3 sm:col-span-2"><Err text={err} /><div className="flex gap-3"><Btn type="submit">{t("Save")}</Btn><Btn kind="outline" onClick={done}>{t("Close")}</Btn></div></div></form>;
}

function Directory() {
  const { t } = useApp(); const { data, reload, error } = useLoad<Row>("/admin/directory");
  const [edit, setEdit] = useState<{ kind: "hospitals" | "doctors"; entry: Row } | null>(null);
  const done = () => { setEdit(null); reload(); };
  const list = (kind: "hospitals" | "doctors", rows: Row[]) => <ul className="mt-2 divide-y divide-line">{rows.map((x) => <li key={x.id} className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm">
    <span><b>{x.name}</b><span className="block text-xs text-soft">{kind === "hospitals" ? x.city : `${x.specialty} • ${data!.hospitals.find((h: Row) => h.id === x.hospital_id)?.name ?? ""}`}</span></span>
    <span className="flex items-center gap-2">{!x.is_active && <Pill tone="warn">{t("Hidden")}</Pill>}<Btn kind="outline" onClick={() => setEdit({ kind, entry: x })}>{t("Edit")}</Btn></span></li>)}</ul>;
  return <Card><H2>{t("Hospital directory")}</H2><div className="mt-3"><Note tone="warn">{t("Add a doctor only after the doctor or the hospital has agreed in writing. Never add a personal phone number.")}</Note></div><Err text={error} />{!data && !error && <Loading />}
    {data && <><div className="mt-4 flex flex-wrap gap-3"><Btn onClick={() => setEdit({ kind: "doctors", entry: {} })}>{t("Add a doctor")}</Btn><Btn kind="outline" onClick={() => setEdit({ kind: "hospitals", entry: {} })}>{t("Add a hospital")}</Btn></div>
      {edit && <Editor key={`${edit.kind}:${edit.entry.id ?? "new"}`} kind={edit.kind} entry={edit.entry} hospitals={data.hospitals} done={done} />}
      <h3 className="mt-5 text-sm font-bold">{t("Doctors")} ({data.doctors.length})</h3>{list("doctors", data.doctors)}
      <h3 className="mt-5 text-sm font-bold">{t("Hospitals")} ({data.hospitals.length})</h3>{list("hospitals", data.hospitals)}</>}</Card>;
}

function Messages() {
  const { t, api, fmt } = useApp(); const { data, reload, error } = useLoad<Row[]>("/admin/site-messages");
  const [err, setErr] = useState("");
  return <Card><H2>{t("Messages from the website")}</H2><Err text={error || err} />{!data && !error && <Loading />}{data && !data.length && <Empty>{t("No messages yet.")}</Empty>}
    <ul className="mt-2 divide-y divide-line">{data?.map((m) => <li key={m.id} className="py-3 text-sm">
      <div className="flex flex-wrap items-center gap-2"><Pill tone={m.status === "new" ? "warn" : "info"}>{t(KIND[m.kind])}</Pill><b>{m.name || t("No name")}</b>{m.email && <a className="text-link underline" href={`mailto:${m.email}`}>{m.email}</a>}{m.rating && <span className="text-warn">{"★".repeat(m.rating)}</span>}<span className="text-xs text-soft">{fmt(m.created_at, "short")}</span></div>
      {m.about && <p className="mt-1 text-xs font-bold">{m.about}</p>}<p className="mt-1 whitespace-pre-line [overflow-wrap:anywhere]">{m.text}</p>
      {m.status === "new" && <Btn kind="soft" className="mt-2" onClick={async () => { setErr(""); try { await api(`/admin/site-messages/${m.id}/done`, { method: "POST" }); reload(); } catch (x) { setErr((x as Error).message); } }}>{t("Mark as done")}</Btn>}</li>)}</ul></Card>;
}

export default function Site() {
  const { me } = useApp();
  if (me?.role !== "admin") return null;
  return <><AppHead title="Website" sub="Messages and the hospital directory" /><div className="space-y-5"><Messages /><Directory /></div></>;
}
