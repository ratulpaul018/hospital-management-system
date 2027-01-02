"use client";
/** The frame of the public information pages, and the form that sends a message to the administrators. */
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { Area, Btn, Card, Err, H2, Input, Label, LanguagePill, Note, PageHead, PublicNav, Select, Wrap } from "@/components/ui";
import { useApp } from "@/lib/app";

export function InfoPage({ title, sub, active, children }: { title: string; sub: string; active?: string; children: ReactNode }) {
  return <Wrap><PageHead title={title} sub={sub} pills={<LanguagePill />} /><PublicNav active={active} />{children}</Wrap>;
}

const KINDS = { contact: "A question", correction: "Correct or remove a directory entry", data_request: "A request about my data" };
export type Kind = keyof typeof KINDS | "feedback";

export function MessageForm({ kind: first, about = "" }: { kind: Kind; about?: string }) {
  const { t, api, me } = useApp();
  const empty = { name: "", email: "", rating: "", text: "" };
  const [f, setF] = useState(empty); const [kind, setKind] = useState<Kind>(first);
  const [err, setErr] = useState(""); const [sent, setSent] = useState(false); const [busy, setBusy] = useState(false);
  const feedback = first === "feedback";
  const set = (k: keyof typeof empty) => ({ value: f[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => { setSent(false); setF({ ...f, [k]: e.target.value }); } });
  async function send(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr("");
    try { await api("/public/messages", { method: "POST", body: { kind, name: f.name, email: f.email, rating: f.rating ? +f.rating : null, about, text: f.text } }); setF(empty); setSent(true); }
    catch (x) { setErr((x as Error).message); }
    setBusy(false);
  }
  return <Card className="max-w-2xl"><H2>{t(feedback ? "Your feedback" : "Send a message")}</H2>
    {about && <p className="mt-2 text-sm"><b>{about}</b></p>}
    <form onSubmit={send} className="mt-4 grid gap-4 sm:grid-cols-2">
      {!feedback && <Label className="sm:col-span-2" label={t("What is it about?")}><Select value={kind} onChange={(e) => setKind(e.target.value as Kind)}>{Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{t(v)}</option>)}</Select></Label>}
      {!me && <><Label label={t(feedback ? "Your name (optional)" : "Your name")}><Input maxLength={120} autoComplete="name" required={!feedback} {...set("name")} /></Label>
        <Label label={t(feedback ? "Email (optional)" : "Email")}><Input type="email" maxLength={200} autoComplete="email" required={!feedback} {...set("email")} /></Label></>}
      {feedback && <Label label={t("Rating (optional)")}><Select {...set("rating")}><option value="" />{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{"★".repeat(n)}</option>)}</Select></Label>}
      <Label className="sm:col-span-2" label={t("Message")}><Area required minLength={3} maxLength={2000} {...set("text")} /></Label>
      <div className="space-y-3 sm:col-span-2"><p className="text-xs text-soft">{t("Please do not write medical details here.")} <Link className="font-bold text-link underline" href="/privacy">{t("Privacy policy")}</Link></p>
        <Err text={err} />{sent && <Note tone="ok">{t("Thank you. Your message has been sent.")}</Note>}<Btn type="submit" disabled={busy}>{t(busy ? "Sending..." : "Send")}</Btn></div>
    </form></Card>;
}
