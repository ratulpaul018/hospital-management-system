"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { type Me, SUPABASE_KEY, SUPABASE_URL, useApp } from "@/lib/app";
import { Btn, CountryPill, Err, Input, Label, LanguagePill, Note, PageHead, Wrap } from "@/components/ui";

/** Which account roles each sign-in button accepts. */
const PORTALS: Record<string, string[]> = { Patient: ["patient"], Doctor: ["doctor"], Staff: ["receptionist", "nurse", "auditor"], Admin: ["admin"] };
const safeNext = () => { const n = new URLSearchParams(location.search).get("next") ?? ""; return /^\/[a-z]/i.test(n) ? n : "/app"; };

export default function Login() {
  const { t, supabase, api, me, mfaNeeded, loadError } = useApp();
  const checking = useRef(false); // holds the redirect back while the chosen role is compared with the account
  const router = useRouter();
  const [role, setRole] = useState("Patient");
  const [mode, setMode] = useState<"in" | "up" | "forgot">("in");
  const [f, setF] = useState({ name: "", email: "", password: "" });
  const [error, setError] = useState(""); const [info, setInfo] = useState(""); const [busy, setBusy] = useState(false);
  const [google, setGoogle] = useState(false);

  useEffect(() => {
    if (!supabase || checking.current || !(me || mfaNeeded)) return;
    supabase.auth.getSession().then(({ data }) => { if (data.session && !checking.current) router.replace(safeNext()); });
  }, [me, mfaNeeded, router, supabase]);
  useEffect(() => { try { sessionStorage.removeItem("signed-out"); } catch { /* private mode */ } }, []);
  useEffect(() => { try { const r = localStorage.getItem("role"); if (r && PORTALS[r]) setRole(r); } catch { /* private mode */ } }, []);
  /** Administrators cannot sign up: they are a fixed list on the server. */
  const roles = mode === "up" ? ["Patient", "Doctor", "Staff"] : ["Patient", "Doctor", "Staff", "Admin"], asks = mode === "up" && role !== "Patient";
  const pickRole = (r: string) => { setRole(r); setError(""); try { localStorage.setItem("role", r); } catch { /* private mode */ } };
  useEffect(() => { // the button works only when Google is really enabled in Supabase
    fetch(`${SUPABASE_URL}/auth/v1/settings`, { headers: { apikey: SUPABASE_KEY } }).then((r) => r.json()).then((s) => setGoogle(!!s.external?.google)).catch(() => {});
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); if (!supabase) return; setError(""); setInfo(""); setBusy(true);
    try {
      if (mode === "in") {
        checking.current = true;
        const { error } = await supabase.auth.signInWithPassword({ email: f.email, password: f.password }); if (error) throw error;
        // Only reached with a correct password, so this says nothing about which emails are registered.
        const account = await api<Pick<Me, "role" | "access_request">>("/me").catch(() => null); // two-step sign-in and other errors are handled after the redirect
        const waiting = account?.access_request?.status === "pending" && role !== "Admin"; // goes on to the waiting page
        if (account && !waiting && !PORTALS[role].includes(account.role)) {
          await supabase.auth.signOut({ scope: "local" });
          throw new Error(t(account.access_request?.status === "rejected" && account.role === "patient" ? "The clinic did not approve staff or doctor access for this account. You can sign in as a patient." : "This account cannot sign in here. Choose the role the clinic gave you and try again."));
        }
        checking.current = false; router.replace(safeNext());
      }
      if (mode === "up") {
        const { data, error } = await supabase.auth.signUp({ email: f.email, password: f.password, options: { data: { full_name: f.name, ...(asks && { requested_role: role.toLowerCase() }) }, emailRedirectTo: `${location.origin}/login${asks ? "" : "?next=/app/settings"}` } });
        if (error) throw error; if (!data.session) setInfo(t(asks ? "Check your email and open the link. After that, an administrator must approve your account before you can use it." : "Check your email and open the link to finish creating your account."));
      }
      if (mode === "forgot") { const { error } = await supabase.auth.resetPasswordForEmail(f.email, { redirectTo: `${location.origin}/reset-password` }); if (error) throw error; setInfo("If this email has an account, a reset link is on its way."); }
    } catch (x) { setError((x as Error).message); }
    checking.current = false; setBusy(false);
  }
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const change = (m: typeof mode) => { setMode(m); if (m === "up" && role === "Admin") setRole("Patient"); setError(""); setInfo(""); };

  return <Wrap>
    <PageHead title="Welcome back" sub="Role-aware sign-in for patients, doctors and clinic staff" pills={<><CountryPill /><LanguagePill /></>} />
    <div className="mx-auto grid max-w-4xl gap-6 rounded-3xl border border-line bg-card p-4 shadow-card md:grid-cols-[2fr_3fr]">
      <div className="grad-deep flex flex-col justify-between rounded-2xl p-8 text-white md:min-h-[600px] md:pt-14"><div><p className="text-[28px] font-bold leading-tight">{t("Healthcare,")}<br /><span className="text-[#5eead4]">{t("made simpler.")}</span></p><p className="mt-6 text-sm leading-6 text-[#eafaf5]">{t("One secure place to manage appointments and patient support.")}</p></div>
        <svg viewBox="0 0 240 190" aria-hidden className="mx-auto hidden w-full max-w-60 md:block"><path d="M120 100V12M120 100 14 62M120 100l106-32M120 100l-62 66M120 100l56 72" stroke="#2dd4bf" strokeWidth="1.5" />{[[120, 12], [14, 62], [226, 68], [58, 166], [176, 172]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="10" fill="#34d399" />)}<circle cx="120" cy="100" r="30" fill="#fff" /><path d="M120 82c2 11 7 16 18 18-11 2-16 7-18 18-2-11-7-16-18-18 11-2 16-7 18-18z" fill="#2dd4bf" /></svg>
        <span className="mt-6 w-fit rounded-full bg-[#ecfdf5] px-7 py-1.5 text-[11px] font-bold text-[#065f46]">{t("PRIVACY BY DESIGN")}</span></div>
      <form onSubmit={submit} className="flex flex-col justify-center gap-4 px-2 py-4 sm:px-6">
        <div><h2 className="text-2xl font-bold">{t(mode === "up" ? "Create your account" : mode === "forgot" ? "Forgot password?" : "Sign in to your account")}</h2>{mode !== "forgot" && <p className="mt-2 text-sm text-soft">{t("Choose your role to continue securely.")}</p>}</div>
        {mode !== "forgot" && <div role="group" aria-label={t("Role")} className={`grid gap-3 ${mode === "up" ? "grid-cols-3" : "grid-cols-2 sm:grid-cols-4"}`}>{roles.map((r) => <button type="button" key={r} aria-pressed={role === r} onClick={() => pickRole(r)} className={`min-h-10 rounded-xl text-xs font-bold ${role === r ? "grad text-white" : "border-[1.5px] border-brand bg-card text-link"}`}>{t(r)}</button>)}</div>}
        {asks && <Note tone="warn">{t("An administrator must approve doctor and staff accounts before they open.")}</Note>}
        {mode === "up" && <Label label={t("Full name")}><Input required minLength={2} autoComplete="name" value={f.name} onChange={set("name")} /></Label>}
        <Label label={t("Email address")}><Input required type="email" autoComplete="email" placeholder="name@example.com" value={f.email} onChange={set("email")} /></Label>
        {mode !== "forgot" && <Label label={t("Password")}><Input required type="password" minLength={mode === "up" ? 10 : 1} autoComplete={mode === "up" ? "new-password" : "current-password"} placeholder={mode === "up" ? t("At least 10 characters") : "••••••••••••"} value={f.password} onChange={set("password")} /></Label>}
        {mode === "in" && <button type="button" onClick={() => change("forgot")} className="w-fit text-xs font-bold text-link">{t("Forgot password?")}</button>}
        <Err text={error || loadError} />{info && <Note tone="ok">{info}</Note>}
        {mode === "up" && <p className="text-xs text-soft">{t("By creating an account you agree to these:")} <a className="font-bold text-link underline" href="/terms" target="_blank">{t("Terms of use")}</a> • <a className="font-bold text-link underline" href="/privacy" target="_blank">{t("Privacy policy")}</a></p>}
        <Btn type="submit" disabled={busy || !supabase}>{t(mode === "up" ? "Create an account" : mode === "forgot" ? "Send" : "Sign in")}</Btn>
        <p className="text-sm text-soft">{mode === "in" ? (role !== "Admin" ? <>{t("New here?")} <button type="button" className="font-bold text-link" onClick={() => change("up")}>{t("Create an account")}</button></> : t("Only the clinic's administrators can sign in here."))
          : <>{t("Already have an account?")} <button type="button" className="font-bold text-link" onClick={() => change("in")}>{t("Sign in")}</button></>}</p>
        {mode !== "forgot" && !asks && google && <Btn kind="outline" className="w-full" onClick={() => supabase?.auth.signInWithOAuth({ provider: "google", options: { redirectTo: `${location.origin}/login` } })}>{t("Continue with Google")}</Btn>}
      </form>
    </div>
  </Wrap>;
}
