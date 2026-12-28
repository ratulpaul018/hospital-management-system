"use client";
import { useState } from "react";
import { useApp, type Row } from "@/lib/app";
import { Btn, Empty, Err, LinkBtn, Loading } from "@/components/ui";

export function TaskItems({ tasks, error, reload }: { tasks: Row[] | null; error: string; reload: () => void }) {
  const { t, api, fmt } = useApp(); const [busy, setBusy] = useState(""); const [err, setErr] = useState("");
  async function resolve(id: string) { setBusy(id); setErr(""); try { await api(`/tasks/${id}/done`, { method: "POST" }); reload(); } catch (e) { setErr((e as Error).message); } setBusy(""); }
  return <><Err text={error || err} />{!tasks ? !error && <Loading /> : !tasks.length ? <Empty>{t("All done.")}</Empty> : <ul className="divide-y divide-line">{tasks.map((x) => <li key={x.id} className="py-3 text-sm">
    <p className="break-words">{x.title}</p><p className="mt-1 text-xs text-soft">{fmt(x.created_at)}{x.patient && ` • ${x.patient}`}</p>
    <p className="mt-2 flex flex-wrap gap-2">{x.conversation_id && <LinkBtn kind="soft" href={`/app/chats?id=${x.conversation_id}`}>{t("Open chat")}</LinkBtn>}{x.patient_id && <LinkBtn kind="soft" href={`/app/patients/${x.patient_id}`}>{t("Patient")}</LinkBtn>}<Btn kind="outline" disabled={busy === x.id} onClick={() => resolve(x.id)}>{t("Done")}</Btn></p></li>)}</ul>}</>;
}
