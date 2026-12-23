"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useApp } from "@/lib/app";
import { Btn, CountryPill, Err, Input, Label, LanguagePill, Note, PageHead, Wrap } from "@/components/ui";

const safeNext = () => { const n = new URLSearchParams(location.search).get("next") ?? ""; return /^\/[a-z]/i.test(n) ? n : "/app"; };

export default function Login() {
  const { t, supabase, config, me, mfaNeeded, loadError } = useApp();
  const router = useRouter();
  const [role, setRole] = useState("Patient");
  const [mode, setMode] = useState<"in" | "up" | "forgot">("in");
  const [f, setF] = useState({ name: "", email: "", password: "" });
  const [error, setError] = useState(""); const [info, setInfo] = useState(""); const [busy, setBusy] = useState(false);
  const [google, setGoogle] = useState(false);

  useEffect(() => { if (me || mfaNeeded) router.replace(safeNext()); }, [me, mfaNeeded, router]);
  useEffect(() => { // the button works only when Google is really enabled in Supabase
    if (config) fetch(`${config.supabase_url}/auth/v1/settings`, { headers: { apikey: config.supabase_key } }).then((r) => r.json()).then((s) => setGoogle(!!s.external?.google)).catch(() => {});
  }, [config]);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); if (!supabase) return; setError(""); setInfo(""); setBusy(true);
    try {
      if (mode === "in") { const { error } = await supabase.auth.signInWithPassword({ email: f.email, password: f.password }); if (error) throw error; }
      if (mode === "up") {
        const { data, error } = await supabase.auth.signUp({ email: f.email, password: f.password, options: { data: { full_name: f.name }, emailRedirectTo: `${location.origin}/login?next=/app/settings` } });
        if (error) throw error; if (!data.session) setInfo("Check your email and open the link to finish creating your account.");
      }
      if (mode === "forgot") { const { error } = await supabase.auth.resetPasswordForEmail(f.email, { redirectTo: `${location.origin}/reset-password` }); if (error) throw error; setInfo("If this email has an account, a reset link is on its way."); }
    } catch (x) { setError((x as Error).message); }
    setBusy(false);
  }
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const change = (m: typeof mode) => { setMode(m); setError(""); setInfo(""); };

  return <Wrap>
    <PageHead title="Welcome back" sub="Role-aware sign-in for patients, doctors and clinic staff" pills={<><CountryPill /><LanguagePill /></>} />
    <div className="mx-auto grid max-w-5xl gap-8 rounded-3xl border border-line bg-card p-4 sm:p-5 md:grid-cols-[2fr_3fr]">
      <div className="flex min-h-56 flex-col justify-between rounded-2xl bg-navy p-8 text-white md:min-h-[580px] md:py-16"><div><p className="text-3xl font-bold leading-snug">{t("Healthcare,")}<br /><span className="text-[#6ee7d0]">{t("made simpler.")}</span></p><p className="mt-6 text-sm leading-6 text-slate-200">{t("One secure place to manage appointments and patient support.")}</p></div>
        <span className="mt-6 w-fit rounded-full bg-[#1d4968] px-4 py-2 text-xs font-bold text-[#8ff0dd]">{t("PRIVACY BY DESIGN")}</span></div>
      <form onSubmit={submit} className="flex flex-col justify-center gap-5 px-2 py-4 sm:pr-16">
        <div><h2 className="text-2xl font-bold">{t(mode === "up" ? "Create your account" : mode === "forgot" ? "Forgot password?" : "Sign in to your account")}</h2>{mode === "in" && <p className="mt-2 text-sm text-soft">{t("Choose your role to continue securely.")}</p>}</div>
        {mode === "in" && <div role="group" aria-label="Role" className="grid grid-cols-2 gap-3 sm:grid-cols-4">{["Patient", "Doctor", "Staff", "Admin"].map((r) => <button type="button" key={r} aria-pressed={role === r} onClick={() => setRole(r)} className={`min-h-11 rounded-xl border text-sm font-bold ${role === r ? "border-brand bg-brand text-white" : "border-line bg-page text-soft"}`}>{t(r)}</button>)}</div>}
        {mode === "up" && <Label label={t("Full name")}><Input required minLength={2} autoComplete="name" value={f.name} onChange={set("name")} /></Label>}
        <Label label={t("Email address")}><Input required type="email" autoComplete="email" placeholder="name@example.com" value={f.email} onChange={set("email")} /></Label>
        {mode !== "forgot" && <Label label={t("Password")}><Input required type="password" minLength={mode === "up" ? 10 : 1} autoComplete={mode === "up" ? "new-password" : "current-password"} placeholder={mode === "up" ? t("At least 10 characters") : "••••••••••••"} value={f.password} onChange={set("password")} /></Label>}
        {mode === "in" && <button type="button" onClick={() => change("forgot")} className="w-fit text-xs font-bold text-link">{t("Forgot password?")}</button>}
        <Err text={error || loadError} />{info && <Note tone="ok">{info}</Note>}
        <Btn type="submit" disabled={busy || !supabase}>{t(mode === "up" ? "Create an account" : mode === "forgot" ? "Send" : "Sign in")}</Btn>
        <p className="text-sm text-soft">{mode === "in" ? (role === "Patient" ? <>{t("New here?")} <button type="button" className="font-bold text-link" onClick={() => change("up")}>{t("Create an account")}</button></> : t("Staff accounts are created by the clinic administrator."))
          : <>{t("Already have an account?")} <button type="button" className="font-bold text-link" onClick={() => change("in")}>{t("Sign in")}</button></>}</p>
        {mode !== "forgot" && <div><Btn kind="outline" className="w-full" disabled={!google} onClick={() => supabase?.auth.signInWithOAuth({ provider: "google", options: { redirectTo: `${location.origin}/login` } })}>{t("Continue with Google")}</Btn>{!google && <p className="mt-2 text-xs text-soft">{t("Google sign-in is not set up yet")}</p>}</div>}
      </form>
    </div>
  </Wrap>;
}
