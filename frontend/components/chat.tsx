"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useApp, type Row } from "@/lib/app";
import { Icon } from "@/components/icons";
import { Btn, Check, Err, Note, Pill, Steps, VoicePill as Voice } from "@/components/ui";

type Msg = { id: number; role: string; text: string; sources?: Row[]; quick_replies?: { label: string; action: string }[]; links?: { label: string; href: string }[]; escalated?: boolean };
/** panel: the small window behind the floating button, which always offers voice typing. */
export function Chat({ voice, panel = false }: { voice: boolean; panel?: boolean }) {
  const { t, api, lang, me, config, ready, emergency } = useApp();
  const [conv, setConv] = useState<{ id: string; token: string } | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]); const [text, setText] = useState(""); const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const [starting, setStarting] = useState(false); const [consent, setConsent] = useState(false); const [human, setHuman] = useState(false); const [listening, setListening] = useState(false);
  const [spoken, setSpoken] = useState<"bn-BD" | "en-US" | "">(""); const mic = voice || panel, hearing = spoken || (lang === "bn" ? "bn-BD" : "en-US");
  const end = useRef<HTMLDivElement>(null); const rec = useRef<Row>(null);
  const owner = me?.id ?? "visitor", now = useRef(owner); now.current = owner;
  // Another account, or nobody: what is on screen goes at once, before anything else is drawn. The effect below brings back only the new owner's chat.
  const [shown, setShown] = useState(owner);
  if (shown !== owner) { setShown(owner); setConv(null); setMsgs([]); setText(""); setErr(""); setHuman(false); setBusy(false); setConsent(false); }
  useEffect(() => () => { rec.current?.stop?.(); if ("speechSynthesis" in window) speechSynthesis.cancel(); }, [owner]);

  useEffect(() => { if (me?.consents) setConsent(!!me.consents.ai_processing); }, [me]);
  useEffect(() => { // keep the chat across page changes in this tab, but never across accounts
    if (!ready) return; const s = sessionStorage.getItem("chat"); if (!s) return; const c = JSON.parse(s);
    if (c.owner !== owner && c.owner !== "visitor") { sessionStorage.removeItem("chat"); return; }
    let live = true;
    api<Row>(`/assistant/conversations/${c.id}/messages`, { headers: { "X-Conversation-Token": c.token } }).then((r) => { if (!live) return; setConv(c); setMsgs(r.messages); setHuman(r.handled_by === "human"); sessionStorage.setItem("chat", JSON.stringify({ ...c, owner })); }).catch(() => { if (live) sessionStorage.removeItem("chat"); });
    return () => { live = false; };
  }, [ready, owner, api]);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [msgs, busy]);
  const last = msgs.at(-1)?.id ?? 0;
  useEffect(() => { // staff and clinicians can answer in this chat
    if (!conv || busy) return; let live = true; const i = setInterval(async () => { try { const r = await api<Row>(`/assistant/conversations/${conv.id}/messages?after=${last}`, { headers: { "X-Conversation-Token": conv.token } }); if (!live) return; setHuman(r.handled_by === "human"); if (r.messages.length) setMsgs((m) => [...m, ...r.messages.filter((x: Msg) => !m.some((y) => y.id === x.id))]); } catch { /* next try */ } }, 5000); return () => { live = false; clearInterval(i); };
  }, [conv, last, busy, api]);

  function say(s: string) { if (!voice || !("speechSynthesis" in window)) return; const u = new SpeechSynthesisUtterance(s); u.lang = /[\u0980-\u09FF]/.test(s) ? "bn-BD" : "en-US"; speechSynthesis.cancel(); speechSynthesis.speak(u); }
  async function start() { setErr(""); setStarting(true); try { const r = await api<Row>("/assistant/conversations", { method: "POST", body: { language: lang, ai_consent: consent } }); if (now.current !== owner) return; const c = { id: r.id, token: r.token, owner }; sessionStorage.setItem("chat", JSON.stringify(c)); setConv(c); setMsgs(r.messages); setHuman(false); } catch (e) { setErr((e as Error).message); } setStarting(false); }
  async function send(label: string, action = "") {
    if (!label.trim() || !conv || busy) return; setBusy(true); setErr(""); setText("");
    setMsgs((m) => [...m, { id: last + 0.5, role: "user", text: label }]);
    try { const r = await api<Row>(`/assistant/conversations/${conv.id}/messages`, { method: "POST", body: { text: label, action }, headers: { "X-Conversation-Token": conv.token } }); if (now.current !== owner) return; setMsgs((m) => [...m.map((x) => x.id === last + 0.5 ? { ...x, id: r.id - 0.5 } : x), r]); setHuman(r.handled_by === "human"); say(r.text); }
    catch (e) { if (now.current !== owner) return; setErr((e as Error).message); setText(action ? "" : label); setMsgs((m) => m.filter((x) => x.id !== last + 0.5)); }
    setBusy(false);
  }
  function listen() {
    const R = (window as Row).SpeechRecognition ?? (window as Row).webkitSpeechRecognition; if (!R) { setErr("This browser does not support voice input. Try Chrome or Edge."); return; }
    if (listening) { rec.current?.stop(); return; }
    const r = new R(); rec.current = r; r.lang = hearing; r.interimResults = false; r.onresult = (e: Row) => setText(e.results[0][0].transcript); r.onend = () => setListening(false); r.onerror = () => { setListening(false); setErr("Voice input did not work. Check microphone permission."); }; try { r.start(); setListening(true); } catch { setErr("Voice input did not work. Check microphone permission."); }
  }
  return <section className={panel ? "p-3" : "mx-auto max-w-4xl rounded-3xl border border-line bg-card p-4 shadow-card"}>
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl grad-deep px-4 py-3 text-white"><p className="flex items-center gap-3 font-bold"><span className="grid size-8 place-items-center rounded-full bg-white"><Icon name="spark" className="size-6" /></span>{t("HealthCare AI Assistant")}</p><span className="flex items-center gap-3">{conv && <button type="button" className="text-xs font-bold text-white underline-offset-2 hover:underline" onClick={() => { sessionStorage.removeItem("chat"); setConv(null); setMsgs([]); }}>{t("New chat")}</button>}<Pill tone={err || human || !config || config.ai_enabled === false ? "warn" : "ok"}>{t(err ? "PROBLEM" : human ? "WITH STAFF" : !config ? "CONNECTING" : config.ai_enabled === false ? "PAUSED" : "ONLINE")}</Pill></span></div>
    {!conv ? <div className={`mx-auto max-w-xl space-y-5 ${panel ? "py-5" : "py-12"}`}><p>{t("You are talking to an AI, not a person. You can ask for a person at any time.")}</p>{config && config.ai_provider !== "none" && <Check checked={consent} disabled={!!me?.consents && !me.consents.ai_processing} onChange={(e) => setConsent(e.target.checked)}>{t("Allow an AI language model to help understand my messages. Phone numbers and emails are masked first.")}</Check>}<Err text={err} />{voice && <Note>{t("Voice is on: replies will be read aloud. The microphone button appears after you start the chat.")}</Note>}<Btn onClick={start} disabled={!ready || starting}>{t(starting ? "Starting..." : "Start chat")}</Btn>{me && <p className="text-xs text-soft"><Link className="font-bold text-link underline" href="/app/settings#assistant-memory">{t("See or clear what the assistant remembers about you")}</Link></p>}</div>
    : <><div role="log" aria-live="polite" className={`space-y-4 overflow-y-auto px-1 py-5 ${panel ? "h-[42vh] min-h-44" : "h-[52vh] min-h-72 sm:px-5"}`}>{msgs.map((m, i) => <div key={m.id} className={m.role === "user" ? "flex justify-end" : ""}><div className="max-w-[88%] sm:max-w-[65%]">{m.role === "staff" && <p className="mb-1 text-xs font-bold text-ok">{t("Clinic")}</p>}
        <div className={`whitespace-pre-line rounded-2xl px-5 py-3.5 text-sm leading-6 ${m.role === "user" ? "grad-text text-white" : m.escalated ? "border border-bad bg-badbg" : "border border-line bg-mint"}`}>{m.text}</div>
        {!!m.sources?.length && <p className="mt-1.5 text-xs text-soft">{t("Source:")} {m.sources.map((s) => `${s.title} (v${s.version})`).join(", ")}</p>}
        {!!m.links?.length && <p className="mt-2 flex flex-wrap gap-2">{m.links.map((l) => <Link key={l.href} href={l.href} className="rounded-xl grad px-4 py-2.5 text-xs font-bold text-white">{l.label}</Link>)}</p>}
        {i === msgs.length - 1 && !!m.quick_replies?.length && <p className="mt-2 flex flex-wrap gap-2">{m.quick_replies.map((q, j) => <button type="button" key={j} disabled={busy} onClick={() => send(q.label, q.action)} className="rounded-xl border-[1.5px] border-brand bg-card px-5 py-2.5 text-xs font-bold text-link hover:bg-mint">{q.label}</button>)}</p>}</div></div>)}{busy && <p className="text-sm text-soft">{t("Thinking...")}</p>}<div ref={end} /></div>
      {!panel && <div className="px-1 sm:px-5"><p className="mb-3 text-[11px] font-bold text-soft">{t("SAFE HANDOFF")}</p><Steps done={human ? 4 : 3} items={["Your question", "General info", "Booking support", "Clinician handoff"]} className="mb-5" /></div>}<Err text={err} /><form onSubmit={(e) => { e.preventDefault(); send(text); }} className="mt-2 flex gap-2 sm:px-5"><input aria-label={t("Type your message...")} placeholder={t("Type your message...")} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} className="min-h-11 min-w-0 flex-1 rounded-xl border border-line px-4 text-sm" />{mic && <Btn kind="outline" className={panel ? "!px-3" : ""} onClick={listen} aria-pressed={listening} aria-label={t("Speak")}>{listening ? "■" : "🎤"}{!panel && <span className="hidden sm:inline">{t("Speak")}</span>}</Btn>}<Btn type="submit" disabled={busy || !text.trim()}>{t("Send")}</Btn></form>{listening && <p role="status" className="mt-2 text-sm font-bold text-bad">● {t("Listening... speak now")}</p>}{mic && <p className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-soft"><span>{t("Voice typing in")}</span><select aria-label={t("Voice typing in")} value={hearing} onChange={(e) => setSpoken(e.target.value as "bn-BD" | "en-US")} className="rounded-lg border border-line bg-card px-2 py-1"><option value="bn-BD">বাংলা</option><option value="en-US">English</option></select><span>{t("Your browser may send your voice to its own speech service.")}</span></p>}</>}
    <p className="mt-5 flex items-start gap-3 rounded-xl border border-warnline bg-warnbg px-4 py-4 text-xs leading-5 sm:mx-5"><span aria-hidden className="mt-1 size-3 shrink-0 rounded-full bg-amber-600" /><span>{t("Safety:")} {t("This assistant does not diagnose or prescribe. Urgent symptoms should be directed to emergency services.")} <b>{t("In an emergency, call")} {emergency}.</b></span></p></section>;
}
export function VoicePill({ on, set }: { on: boolean; set: (v: boolean) => void }) { return <Voice on={on} onClick={() => { set(!on); if (on && "speechSynthesis" in window) speechSynthesis.cancel(); }} />; }
