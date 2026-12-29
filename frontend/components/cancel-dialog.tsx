"use client";
import { useEffect, useRef, useState } from "react";
import { useApp, type Row } from "@/lib/app";
import { Btn, Err, Label, Note, Select } from "@/components/ui";

const REASONS = [["schedule", "I cannot come at that time"], ["feeling_better", "I feel better"], ["other_doctor", "I am seeing another doctor"], ["booked_by_mistake", "Booked by mistake"], ["other", "Other"]];

/** Cancelling with a proper dialog, an optional reason and a way to undo. Render `dialog` once on the page. */
export function useCancel(reload: () => void) {
  const { t, api, fmt } = useApp();
  const [target, setTarget] = useState<Row>(null); const [undo, setUndo] = useState<Row>(null); const [reason, setReason] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (target && !box.current?.open) box.current?.showModal(); if (!target) box.current?.close(); }, [target]);
  useEffect(() => { if (!undo) return; const timer = setTimeout(() => setUndo(null), 10 * 60_000); return () => clearTimeout(timer); }, [undo]);
  async function run(path: string, body: unknown, after: () => void) {
    setBusy(true); setErr("");
    try { await api(path, { method: "POST", body }); after(); reload(); } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }
  const ask = (a: Row) => { setErr(""); setReason(""); setTarget(a); };
  const dialog = <>
    {undo && <div className="mb-4"><Note tone="ok">{t("Appointment cancelled")}: {undo.doctor}, {fmt(undo.starts_at)} <button type="button" disabled={busy} className="ml-3 font-bold underline" onClick={() => run(`/appointments/${undo.id}/restore`, undefined, () => setUndo(null))}>{t("Undo")}</button></Note></div>}
    {!target && <div className="mb-4"><Err text={err} /></div>}
    <dialog ref={box} onClose={() => setTarget(null)} aria-labelledby="cancel-title" className="m-auto w-[min(28rem,92vw)] rounded-2xl border border-line bg-card p-6 text-ink shadow-xl backdrop:bg-black/50">
      {target && <div className="space-y-4"><h2 id="cancel-title" className="text-lg font-bold">{t("Cancel this appointment?")}</h2><p className="text-sm">{target.doctor}<br /><b>{fmt(target.starts_at)}</b></p>
        <Label label={t("Reason (optional)")}><Select value={reason} onChange={(e) => setReason(e.target.value)}><option value="">{t("Choose a reason")}</option>{REASONS.map(([v, l]) => <option key={v} value={v}>{t(l)}</option>)}</Select></Label>
        <p className="text-xs text-soft">{t("You can undo this for 10 minutes if the time is still free.")}</p><Err text={err} />
        <div className="flex flex-wrap justify-end gap-3"><Btn kind="outline" onClick={() => setTarget(null)}>{t("Keep appointment")}</Btn><Btn kind="danger" disabled={busy} onClick={() => run(`/appointments/${target.id}/status`, { status: "cancelled", reason: reason || undefined }, () => { setUndo(target); setTarget(null); })}>{t("Cancel appointment")}</Btn></div></div>}
    </dialog></>;
  return { ask, dialog };
}
