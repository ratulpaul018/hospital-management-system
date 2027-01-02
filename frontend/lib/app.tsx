"use client";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { bn } from "./bn";

export type Role = "patient" | "doctor" | "receptionist" | "nurse" | "admin" | "auditor";
export type Me = { id: string; email: string; full_name: string; role: Role; patient_id: string | null; doctor_id: string | null; identity_verified: boolean;
  hospital_id: string | null; hospital: string | null; is_manager: boolean; message_privacy: "everyone" | "care_team" | "admin_only";
  access_request: null | { requested: "staff" | "doctor"; status: "pending" | "approved" | "rejected" };
  profile: null | Record<string, string | null>; consents: null | Record<string, boolean> };
export type Config = { timezone: string; clinic: { name: string; phone: string; address: string; emergency_number: string }; hours?: { open: string; close: string; closed_days: number[] } | null; ai_enabled: boolean; ai_provider: string; demo: boolean; video_enabled?: boolean };
// Both are public by design. Supabase's secret key must never be in the website.
export const SUPABASE_URL = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/+$/, ""), SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
// The API returns plain JSON rows; pages read the fields they show.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Row = any;

export const COUNTRIES: Record<string, { name: string; number: string }> = {
  BD: { name: "Bangladesh", number: "999" }, IN: { name: "India", number: "112" }, AE: { name: "United Arab Emirates", number: "998" }, MY: { name: "Malaysia", number: "999" },
  GB: { name: "United Kingdom", number: "999" }, US: { name: "United States", number: "911" }, CA: { name: "Canada", number: "911" }, AU: { name: "Australia", number: "000" },
};

export class ApiError extends Error { constructor(public status: number, message: string) { super(message); } }

/** The role a person chooses on the sign-in page. */
const PORTAL: Record<Role, string> = { patient: "Patient", doctor: "Doctor", receptionist: "Staff", nurse: "Staff", auditor: "Staff", admin: "Admin" };

type Ctx = {
  config: Config | null; supabase: SupabaseClient | null; me: Me | null; ready: boolean; mfaNeeded: boolean; loadError: string;
  lang: "en" | "bn"; setLang: (l: "en" | "bn") => void; dark: boolean; setDark: (d: boolean) => void; country: string; setCountry: (c: string) => void; zone: string; setZone: (z: string) => void;
  t: (s: string) => string; api: <T = Row>(path: string, opt?: { method?: string; body?: unknown; form?: FormData; headers?: Record<string, string>; blob?: boolean }) => Promise<T>;
  signOut: () => Promise<void>; refresh: () => Promise<void>; refreshConfig: () => Promise<void>; emergency: string; fmt: (iso: string, style?: "full" | "date" | "time" | "short", zone?: string) => string;
};
const C = createContext<Ctx>(null as unknown as Ctx);
export const useApp = () => useContext(C);

function stored(key: string, fallback: string) { try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; } }
function store(key: string, v: string) { try { localStorage.setItem(key, v); } catch { /* private mode */ } }

/** The id of this sign-in, from the token. Used once to write "Signed in" to the audit log. */
export function sessionId(token: string): string { try { return JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).session_id ?? ""; } catch { return ""; } }

export function AppProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<Config | null>(null);
  const [supabase, setSupabase] = useState<SupabaseClient | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [ready, setReady] = useState(false);
  const [mfaNeeded, setMfa] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [lang, _lang] = useState<"en" | "bn">("en");
  const [dark, _dark] = useState(false);
  const [country, _country] = useState("BD");
  const [zone, setZone] = useState("Asia/Dhaka");

  const setLang = (l: "en" | "bn") => { _lang(l); store("lang", l); document.documentElement.lang = l; if (me) api("/me/language", { method: "PUT", body: { language: l } }).catch(() => {}); };
  const setDark = (d: boolean) => { _dark(d); store("dark", d ? "1" : ""); document.documentElement.classList.toggle("dark", d); };
  const setCountry = (c: string) => { _country(c); store("country", c); };

  const call = useCallback(async (client: SupabaseClient | null, path: string, opt: { method?: string; body?: unknown; form?: FormData; headers?: Record<string, string>; blob?: boolean } = {}) => {
    const headers: Record<string, string> = { ...opt.headers };
    const token = (await client?.auth.getSession())?.data.session?.access_token;
    if (token) headers.Authorization = `Bearer ${token}`;
    if (opt.body !== undefined) headers["Content-Type"] = "application/json";
    let r: Response;
    try { r = await fetch(`${SUPABASE_URL}/functions/v1/api${path}`, { method: opt.method ?? "GET", headers, body: opt.form ?? (opt.body !== undefined ? JSON.stringify(opt.body) : undefined) }); }
    catch { throw new ApiError(0, "Cannot reach the clinic server. Check your internet connection."); }
    if (!r.ok) {
      const d = await r.json().catch(() => null);
      const detail = typeof d?.detail === "string" ? d.detail : "Something went wrong. Please try again.";
      // The reference (or the HTTP status, if the server sent no message) lets a report be matched with the logs.
      const code = d?.ref ?? (typeof d?.detail === "string" ? "" : `HTTP ${r.status}`);
      throw new ApiError(r.status, code ? `${detail} [${code}]` : detail);
    }
    // Lets the notification badge refresh as soon as something is saved.
    if (opt.method && opt.method !== "GET") window.dispatchEvent(new Event("hms:changed"));
    return opt.blob ? r.blob() : r.json();
  }, []);
  const api = useCallback<Ctx["api"]>((path, opt) => call(supabase, path, opt) as never, [supabase, call]);

  const loadMe = useCallback(async (client: SupabaseClient) => {
    const { data } = await client.auth.getSession();
    if (!data.session) { setMe(null); setMfa(false); return; }
    try {
      setMe(await call(client, "/me")); setMfa(false); setLoadError("");
      const session = sessionId(data.session.access_token);
      if (session && stored("signed-in", "") !== session) call(client, "/me/session", { method: "POST", body: { event: "signed_in", session } }).then(() => store("signed-in", session), () => {});
    }
    catch (e) {
      setMe(null);
      if (e instanceof ApiError && e.message === "MFA_REQUIRED") setMfa(true);
      else if (e instanceof ApiError && e.status === 401) await client.auth.signOut({ scope: "local" });
      else setLoadError((e as Error).message);
    }
  }, [call]);

  useEffect(() => {
    const l = stored("lang", "en") === "bn" ? "bn" : "en"; _lang(l); document.documentElement.lang = l;
    const d = stored("dark", "") === "1"; _dark(d); document.documentElement.classList.toggle("dark", d);
    const c = stored("country", "BD"); if (COUNTRIES[c]) _country(c);
    let stop = () => {};
    (async () => {
      try {
        const cfg: Config = await call(null, "/public/config");
        setConfig(cfg); setZone(cfg.timezone);
        const client = createClient(SUPABASE_URL, SUPABASE_KEY);
        setSupabase(client);
        await loadMe(client);
        const sub = client.auth.onAuthStateChange((event) => {
          // Supabase calls must not run inside this callback, so the work is deferred.
          if (event === "SIGNED_OUT") { try { sessionStorage.removeItem("chat"); } catch { /* private mode */ } setMe(null); setMfa(false); }
          else if (event === "SIGNED_IN" || event === "MFA_CHALLENGE_VERIFIED") setTimeout(() => loadMe(client), 0);
        });
        stop = () => sub.data.subscription.unsubscribe();
      } catch (e) { setLoadError((e as Error).message); }
      setReady(true);
    })();
    return () => stop();
  }, [call, loadMe]);

  /** Ends the session without waiting for slow calls: the audit entry gets a short head start, and a server that does not answer cannot keep anyone signed in here. */
  const signOut = useCallback(async () => {
    if (!supabase) return;
    try {
      sessionStorage.removeItem("chat"); sessionStorage.setItem("signed-out", "1"); // the next sign-in opens the overview, not this page
      if (me && me.access_request?.status !== "pending") localStorage.setItem("role", PORTAL[me.role]); // the sign-in page opens on the same role
    } catch { /* private mode */ }
    const wait = (ms: number) => new Promise<"late">((r) => setTimeout(() => r("late"), ms));
    const token = (await supabase.auth.getSession()).data.session?.access_token, session = token && sessionId(token);
    if (session) await Promise.race([call(supabase, "/me/session", { method: "POST", body: { event: "signed_out", session } }).catch(() => {}), wait(300)]);
    const out = await Promise.race([supabase.auth.signOut().catch((error) => ({ error })), wait(3000)]);
    if (out === "late" || out.error) await supabase.auth.signOut({ scope: "local" }).catch(() => {});
    setMe(null); setMfa(false);
  }, [supabase, me, call]);

  const value = useMemo<Ctx>(() => {
    const locale = lang === "bn" ? "bn-BD" : "en-GB";
    return {
      config, supabase, me, ready, mfaNeeded, loadError, lang, setLang, dark, setDark, country, setCountry, zone, setZone, api, signOut,
      t: (s) => (lang === "bn" ? bn[s] ?? s : s), refresh: async () => { if (supabase) await loadMe(supabase); }, refreshConfig: async () => setConfig(await api("/public/config")),
      emergency: country === "BD" ? config?.clinic?.emergency_number || "999" : COUNTRIES[country].number,
      fmt: (iso, style = "full", at = zone) => new Intl.DateTimeFormat(locale, { timeZone: at, ...(style === "time" ? { hour: "2-digit", minute: "2-digit", hour12: true }
        : style === "date" ? { day: "numeric", month: "short", year: "numeric" } : style === "short" ? { day: "numeric", month: "short" }
        : { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: true }) }).format(new Date(iso)),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config, supabase, me, ready, mfaNeeded, loadError, lang, dark, country, zone, api, signOut, loadMe]);
  return <C.Provider value={value}>{children}</C.Provider>;
}

/** "20:00" -> "8:00 PM", the clinic's own clock. */
export const clock = (time: string, lang: "en" | "bn") => new Intl.DateTimeFormat(lang === "bn" ? "bn-BD" : "en-GB", { timeZone: "UTC", hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(`1970-01-01T${time.slice(0, 5)}:00Z`));

/** Loads data and reloads on demand. Data from an earlier path is never shown for a new one. */
export function useLoad<T = Row>(path: string | null, every = 0) {
  const { api, ready } = useApp();
  const [got, setGot] = useState<{ path: string; data: T | null; error: string } | null>(null);
  const current = useRef(path);
  current.current = path;
  const load = useCallback(async () => {
    if (!path || !ready) return;
    try { const data = await api<T>(path); if (current.current === path) setGot({ path, data, error: "" }); }
    catch (e) { if (current.current === path) setGot((old) => ({ path, data: old?.path === path ? old.data : null, error: (e as Error).message })); }
  }, [path, api, ready]);
  useEffect(() => { load(); if (every) { const i = setInterval(load, every); return () => clearInterval(i); } }, [load, every]);
  const mine = got && got.path === path ? got : null;
  return { data: mine?.data ?? null, error: mine?.error ?? "", reload: load };
}
