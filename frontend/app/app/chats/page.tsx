"use client";
import { useEffect, useState } from "react";
import { useApp, useLoad, type Row } from "@/lib/app";
import { AppHead } from "@/components/pills";
import { Transcript } from "@/components/transcript";
import { Card, Empty, Err, Loading } from "@/components/ui";
export default function Chats() {
  const { fmt, t } = useApp(); const { data, error, reload } = useLoad<Row[]>("/conversations", 10000); const [id, setId] = useState(""); useEffect(() => setId(new URLSearchParams(location.search).get("id") ?? ""), []);
  return <><AppHead title="Live chats" sub="People who asked the AI assistant for a person" /><Err text={error} /><div className="grid gap-5 lg:grid-cols-[260px_1fr]"><Card className="!p-3">{!data ? !error && <Loading /> : !data.length ? <Empty>{t("Nobody is waiting.")}</Empty> : data.map((c) => <button type="button" key={c.id} onClick={() => setId(c.id)} className={`block w-full rounded-xl p-3 text-left text-sm ${id === c.id ? "bg-mint font-bold" : "hover:bg-page"}`}>{c.full_name ?? t("Website visitor")}<span className="block text-xs font-normal text-soft">{c.phone ? `${c.phone} • ` : ""}{fmt(c.updated_at)}</span></button>)}</Card><Card>{id ? <Transcript key={id} id={id} onClosed={() => { setId(""); history.replaceState(null, "", "/app/chats"); reload(); }} /> : <Empty>{t("Choose a chat.")}</Empty>}</Card></div></>;
}
