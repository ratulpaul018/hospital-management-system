"use client";
import { useState } from "react";
import { useApp, type Row } from "@/lib/app";
import { drName } from "@/lib/doctor";
import { Btn, Err } from "@/components/ui";

/** Check-in and no-show with a confirmation first and an Undo afterwards. */
export function useVisitActions(reload: () => void) {
  const { api, t } = useApp();
  const [done, setDone] = useState<{ id: string; name: string; status: "checked_in" | "no_show" } | null>(null);
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  async function run(f: () => Promise<unknown>) { setErr(""); setBusy(true); try { await f(); } catch (e) { setErr((e as Error).message); } reload(); setBusy(false); }
  const set = (a: Row, status: "checked_in" | "no_show") => {
    if (!confirm(`${t(status === "checked_in" ? "Check in this patient?" : "Mark this patient as a no-show?")}\n${a.patient}`)) return;
    run(async () => { await api(`/appointments/${a.id}/status`, { method: "POST", body: { status } }); setDone({ id: a.id, name: a.patient, status }); });
  };
  const undo = () => done && run(async () => { await api(`/appointments/${done.id}/undo`, { method: "POST", body: { from: done.status } }); setDone(null); });
  const complete = (a: Row) => confirm(`${t("Complete this visit?")}\n${a.patient}`) && run(async () => { await api(`/appointments/${a.id}/status`, { method: "POST", body: { status: "completed" } }); setDone(null); });
  /** For the doctor, after check-in. */
  const finish = (a: Row) => ["checked_in", "in_consultation"].includes(a.status) && <Btn kind="soft" disabled={busy} onClick={() => complete(a)}>{t("Complete visit")}</Btn>;
  const buttons = (a: Row) => a.status === "confirmed" && <>
    <Btn kind="outline" disabled={busy} onClick={() => set(a, "checked_in")}>{t("Check in")}</Btn>
    {Date.parse(a.starts_at) < Date.now() && <Btn kind="soft" disabled={busy} onClick={() => set(a, "no_show")}>{t("No-show")}</Btn>}</>;
  const bar = <><Err text={err} />{done && <div role="status" className="my-2 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-okbg px-4 py-2 text-sm text-ok">
    <span>{done.name}: <b>{t(done.status === "checked_in" ? "Checked in" : "No-show")}</b></span><Btn kind="outline" disabled={busy} onClick={undo}>{t("Undo")}</Btn></div>}</>;
  return { buttons, finish, bar };
}

/** One list per doctor, in serial order, so that the #1 of one doctor is never mixed with another's. */
export function byDoctor(list: Row[]): [string, string, Row[]][] {
  const groups = new Map<string, Row[]>();
  for (const a of list) groups.set(a.doctor_id, [...(groups.get(a.doctor_id) ?? []), a]);
  return [...groups].map(([id, rows]): [string, string, Row[]] => [id, drName(rows[0].doctor), rows.sort((a, b) => a.serial_no - b.serial_no)]).sort((a, b) => a[1].localeCompare(b[1]));
}
