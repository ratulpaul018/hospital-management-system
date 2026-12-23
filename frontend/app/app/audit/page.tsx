"use client";
import { useState } from "react";
import { useApp, useLoad, type Row } from "@/lib/app";
import { AppHead } from "@/components/pills";
import { Btn, Card, Err, Loading, Table } from "@/components/ui";
export default function Audit() {
  const { fmt } = useApp(); const [q, setQ] = useState(""); const [before, setBefore] = useState(0); const { data, error } = useLoad<Row[]>(`/admin/audit?action=${encodeURIComponent(q)}&before=${before}`);
  return <><AppHead title="Audit log" sub="Who did what and when. Entries cannot be changed or deleted." /><Card><input type="search" aria-label="Filter by action" placeholder="Filter by action, for example record or prescription" value={q} onChange={(e) => { setQ(e.target.value); setBefore(0); }} className="min-h-11 w-full rounded-xl border border-line px-4 text-sm" /><div className="mt-5"><Err text={error} />{!data ? !error && <Loading /> : <Table head={["Time", "Who", "Action", "Item", "Details"]}>{data.map((l) => <tr key={l.id}><td className="whitespace-nowrap">{fmt(l.at)}</td><td>{l.actor || l.actor_role}<span className="block text-xs text-soft">{l.actor_role}{l.ip && ` • ${l.ip}`}</span></td><td className="font-bold">{l.action}</td><td className="text-xs">{l.entity}<span className="block text-soft">{l.entity_id?.slice(0, 8)}</span></td><td className="max-w-60 break-words text-xs text-soft">{Object.entries(l.meta).map(([k, v]) => `${k}: ${v}`).join(", ").slice(0, 120)}</td></tr>)}</Table>}</div><div className="mt-4 flex gap-3">{before > 0 && <Btn kind="outline" onClick={() => setBefore(0)}>Newest</Btn>}{data?.length === 100 && <Btn kind="outline" onClick={() => setBefore(data.at(-1).id)}>Older</Btn>}</div></Card></>;
}
