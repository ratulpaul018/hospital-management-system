"use client";
/** The message button at the bottom right of public and patient pages. It opens the assistant over the page. */
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Chat } from "@/components/chat";
import { Icon } from "@/components/icons";
import { useApp } from "@/lib/app";

/** Not on sign-in pages, nor where the full assistant already is. */
const HIDDEN = ["/login", "/reset-password", "/assistant", "/app/assistant"];

export function FloatingAssistant() {
  const { t, me, ready } = useApp(); const path = usePathname();
  const [open, setOpen] = useState(false); const [hint, setHint] = useState(false); const [used, setUsed] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => { try { setHint(!localStorage.getItem("assistant-seen")); } catch { /* private mode */ } }, []);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); button.current?.focus(); } };
    document.addEventListener("keydown", esc); return () => document.removeEventListener("keydown", esc);
  }, [open]);
  if (!ready || HIDDEN.includes(path) || (me && me.role !== "patient")) return null;
  const toggle = () => { setOpen(!open); setUsed(true); setHint(false); try { localStorage.setItem("assistant-seen", "1"); } catch { /* private mode */ } };
  return <div className="noprint">
    {used && <div role="dialog" aria-label={t("HealthCare AI Assistant")} className={`fixed bottom-24 right-3 z-50 max-h-[calc(100dvh-7rem)] w-[380px] max-w-[calc(100vw-1.5rem)] overflow-y-auto rounded-3xl border border-line bg-card shadow-2xl sm:right-5 ${open ? "" : "hidden"}`}><Chat voice={false} panel /></div>}
    <div className="fixed bottom-5 right-3 z-50 flex items-center gap-2 sm:right-5">
      {hint && !open && <span aria-hidden className="rounded-full border border-line bg-card px-3 py-1.5 text-xs font-bold shadow-card">{t("Ask me")}</span>}
      <button ref={button} type="button" onClick={toggle} aria-expanded={open} aria-label={t(open ? "Close the assistant" : "Open the assistant")} title={t("HealthCare AI Assistant")} className="grad grid size-14 place-items-center rounded-full text-white shadow-xl ring-2 ring-white transition hover:brightness-110">
        {open ? <span aria-hidden className="text-2xl leading-none">×</span> : <Icon name="message" className="size-7" />}</button></div></div>;
}
