"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useApp, useLoad, type Row } from "@/lib/app";
import { Btn, Card, Check, Err, H2, Loading, Note } from "@/components/ui";

/** For an administrator: two records that may be one person, side by side. Nothing happens until they confirm twice. */
export function MergePatients({ id, other, close, onMerged }: { id: string; other: string; close: () => void; onMerged: () => void }) {
  const { api, fmt } = useApp(), router = useRouter(); const { data, error } = useLoad<Row[]>(`/patients/${id}/compare/${other}`);
  const [keep, setKeep] = useState(""); const [sure, setSure] = useState(false); const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const LINES: [string, (p: Row) => React.ReactNode][] = [["Name", (p) => <b>{p.full_name}</b>], ["Date of birth", (p) => p.date_of_birth && fmt(p.date_of_birth, "date")], ["Sex", (p) => p.sex], ["Phone", (p) => p.phone], ["Email", (p) => p.email], ["Address", (p) => p.address],
    ["Registered", (p) => `${fmt(p.created_at, "date")}${p.hospital ? `, ${p.hospital}` : ""}`], ["Sign-in", (p) => (p.has_login ? "Has an account" : "No account")], ["Identity", (p) => (p.verified ? "Verified" : "Not verified")],
    ["Visits", (p) => p.visits], ["Messages", (p) => p.messages], ["Documents", (p) => p.documents], ["Prescriptions", (p) => p.prescriptions]];
  async function merge() {
    const kept = data!.find((p) => p.id === keep)!, gone = data!.find((p) => p.id !== keep)!;
    if (!confirm(`Merge these two records?\n\nKept: ${kept.full_name} (${kept.id.slice(0, 8).toUpperCase()})\nMerged into it: ${gone.full_name} (${gone.id.slice(0, 8).toUpperCase()})\n\nVisits, messages, documents and medical records move to the kept record. This page cannot undo it.`)) return;
    setBusy(true); setErr("");
    try { await api(`/patients/${kept.id}/merge`, { method: "POST", body: { other_id: gone.id, confirm: true } }); if (kept.id === id) onMerged(); else router.push(`/app/patients/${kept.id}?merged=1`); } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }
  const different = data && data[0].date_of_birth && data[1].date_of_birth && data[0].date_of_birth !== data[1].date_of_birth;
  return <Card className="my-5"><div className="flex items-center justify-between gap-3"><H2>Compare and merge</H2><Btn kind="soft" onClick={close}>Close</Btn></div><Err text={error} />{!data ? !error && <Loading /> : <>
    <p className="mt-2 text-xs text-soft">Choose the record to keep. The other one is not deleted: it is hidden from the lists and its visits, messages, documents and records move to the kept one.</p>
    <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[30rem] text-left text-sm [&_td]:border-t [&_td]:border-line [&_td]:p-2 [&_td]:align-top"><thead><tr><th className="p-2"><span className="sr-only">Detail</span></th>{data.map((p) => <th key={p.id} className={`p-2 ${keep === p.id ? "rounded-t-xl bg-mint" : ""}`}><label className="flex items-center gap-2"><input type="radio" name="keep" checked={keep === p.id} onChange={() => { setKeep(p.id); setSure(false); }} />Keep {p.id.slice(0, 8).toUpperCase()}</label></th>)}</tr></thead>
      <tbody>{LINES.map(([label, value]) => <tr key={label}><td className="text-xs font-bold text-soft">{label}</td>{data.map((p) => <td key={p.id} className={`break-words ${keep === p.id ? "bg-mint" : ""}`}>{value(p) ?? "—"}</td>)}</tr>)}</tbody></table></div>
    <div className="mt-4 space-y-4">{different && <Note tone="warn">The dates of birth are different. These may be two people, such as family members who share a phone.</Note>}
      <Check checked={sure} disabled={!keep} onChange={(e) => setSure(e.target.checked)}>I have checked that both records belong to the same person</Check><Err text={err} /><Btn kind="danger" disabled={!keep || !sure || busy} onClick={merge}>{busy ? "Merging..." : "Merge records"}</Btn></div></>}</Card>;
}
