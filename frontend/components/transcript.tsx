"use client";
import { useState } from "react";
import { useApp, useLoad, type Row } from "@/lib/app";
import { Btn, Err } from "@/components/ui";
export function Transcript({ id }: { id: string }) {
  const { api, fmt } = useApp(); const { data, error, reload } = useLoad(`/conversations/${id}`, 5000); const [text, setText] = useState(""); const [err, setErr] = useState("");
  return <div><Err text={error || err} /><div role="log" className="max-h-96 space-y-3 overflow-y-auto rounded-2xl bg-page p-4">{data?.messages.map((m: Row) => <div key={m.id} className={m.role === "staff" ? "flex justify-end" : ""}><div className="max-w-[85%]"><p className="text-xs text-soft">{m.role === "user" ? "Patient" : m.role === "staff" ? "Clinic" : "AI assistant"} • {fmt(m.created_at)}</p><p className={`mt-1 whitespace-pre-line rounded-xl px-4 py-2.5 text-sm ${m.role === "staff" ? "grad-text text-white" : m.role === "user" ? "border border-line bg-card font-bold" : "border border-line bg-card text-soft"}`}>{m.text}</p></div></div>)}</div>
    <form className="mt-3 flex gap-2" onSubmit={async (e) => { e.preventDefault(); setErr(""); try { await api(`/conversations/${id}/reply`, { method: "POST", body: { text } }); setText(""); reload(); } catch (x) { setErr((x as Error).message); } }}><input aria-label="Reply to the patient" placeholder="Reply to the patient in this chat" required maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} className="min-h-11 min-w-0 flex-1 rounded-xl border border-line px-4 text-sm" /><Btn type="submit">Reply</Btn></form></div>;
}
