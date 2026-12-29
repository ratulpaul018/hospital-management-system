"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useApp, useLoad, type Row } from "@/lib/app";
import { AppHead } from "@/components/pills";
import { Btn, Card, Check, Empty, Err, H2, Input, Label, LinkBtn, Loading, Pill, Select, Table, UrlQuery } from "@/components/ui";
const blank = { full_name: "", date_of_birth: "", sex: "", phone: "", email: "", messaging: false, privacy: false };
export default function Patients() {
  const { me, api, fmt } = useApp(); const router = useRouter(); const [q, setQ] = useState(""); const [s, setS] = useState(""); const { data, error } = useLoad<Row[]>(`/patients?q=${encodeURIComponent(s)}`); const [add, setAdd] = useState(false); const [f, setF] = useState(blank); const [err, setErr] = useState("");
  useEffect(() => { const x = setTimeout(() => setS(q), 300); return () => clearTimeout(x); }, [q]); const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const [busy, setBusy] = useState(false); const [dups, setDups] = useState<Row[] | null>(null);
  async function register(allow_duplicate: boolean) {
    if (busy) return; setBusy(true); setErr("");
    try {
      const r = await api<Row>("/patients", { method: "POST", body: { ...f, phone: f.phone.replace(/[\s-]/g, ""), allow_duplicate } });
      if (r.duplicates) { setDups(r.duplicates); setBusy(false); }
      else router.push(`/app/patients/${r.id}?registered=1`); // stays busy until the record opens
    } catch (x) { setDups(null); setErr((x as Error).message); setBusy(false); }
  }
  const save = (e: React.FormEvent) => { e.preventDefault(); register(false); };
  return <><AppHead title="Patients" sub={me!.role === "doctor" ? "Patients who have a visit with you" : "Find a patient or register a new one"} /><UrlQuery set={setQ} /><Card><div className="flex flex-wrap items-center gap-3"><input type="search" aria-label="Search by name or phone" placeholder="Search by name or phone" value={q} onChange={(e) => setQ(e.target.value)} className="min-h-11 min-w-52 flex-1 rounded-xl border border-line px-4 text-sm" />{me!.role !== "doctor" && <Btn onClick={() => setAdd(!add)}>Add patient</Btn>}</div>
    {add && <form onSubmit={save} className="mt-5 grid gap-4 rounded-2xl bg-page p-5 sm:grid-cols-2 lg:grid-cols-3"><Label label="Full name *"><Input required minLength={2} value={f.full_name} onChange={set("full_name")} /></Label><Label label="Date of birth *"><Input required type="date" value={f.date_of_birth} onChange={set("date_of_birth")} /></Label><Label label="Sex *"><Select required value={f.sex} onChange={set("sex")}><option value="" /><option value="female">Female</option><option value="male">Male</option><option value="other">Other</option></Select></Label><Label label="Mobile number *"><Input required type="tel" value={f.phone} onChange={set("phone")} /></Label><Label label="Email"><Input type="email" value={f.email} onChange={set("email")} /></Label><div className="self-end pb-3"><Check checked={f.messaging} onChange={(e) => setF({ ...f, messaging: e.target.checked })}>Patient agrees to receive messages</Check></div><div className="sm:col-span-full"><Check required checked={f.privacy} onChange={(e) => setF({ ...f, privacy: e.target.checked })}>Patient agrees that the clinic stores and uses their information to provide care *</Check></div><div className="space-y-3 sm:col-span-full"><Err text={err} /><Btn type="submit" disabled={busy}>{busy ? "Saving..." : "Register patient"}</Btn></div></form>}
    {dups && <div role="alertdialog" aria-modal="true" aria-label="Possible duplicate patient" className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4"><div className="max-h-full w-full max-w-md overflow-y-auto rounded-2xl bg-card p-5 shadow-xl"><H2>This patient may already be registered</H2><p className="mt-2 text-sm text-soft">Nothing has been saved. Check these records first.</p>
      <ul className="mt-3 divide-y divide-line">{dups.map((d) => <li key={d.id} className="py-3 text-sm"><b className="break-words">{d.full_name}</b><span className="mt-1 block text-xs text-soft">ID {d.id.slice(0, 8).toUpperCase()} • {d.phone || "no phone"}{d.date_of_birth && ` • ${fmt(d.date_of_birth, "date")}`}</span><LinkBtn className="mt-2" href={`/app/patients/${d.id}`}>Open Existing Record</LinkBtn></li>)}</ul>
      <div className="mt-3 flex flex-wrap gap-3"><Btn kind="outline" disabled={busy} onClick={() => register(true)}>{busy ? "Saving..." : "Create Anyway"}</Btn><Btn kind="soft" disabled={busy} onClick={() => setDups(null)}>Back</Btn></div></div></div>}
    <div className="mt-5" aria-busy={q !== s || (!data && !error)}><Err text={error} />{q !== s || !data ? (q !== s || !error) && <Loading /> : !data.length ? <Empty>No patients found.</Empty> : <><H2>{data.length} patient(s)</H2><div className="mt-3"><Table head={["Name", "Date of birth", "Phone", "Last visit", "Identity"]}>{data.map((p) => <tr key={p.id}><td><Link href={`/app/patients/${p.id}`} className="font-bold text-link hover:underline">{p.full_name}</Link>{(p.duplicate || p.possible_duplicate_of) && <span className="ml-2"><Pill tone="warn">Possible duplicate</Pill></span>}</td><td>{p.date_of_birth ? fmt(p.date_of_birth, "date") : "—"}</td><td>{p.phone}</td><td>{p.last_visit ? fmt(p.last_visit, "date") : "—"}</td><td>{p.identity_verified_at ? <Pill tone="ok">Verified</Pill> : <Pill tone="warn">Not verified</Pill>}</td></tr>)}</Table></div></>}</div></Card></>;
}
