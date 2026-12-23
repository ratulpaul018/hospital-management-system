"use client";
import { useEffect, useState } from "react";
import { useApp } from "@/lib/app";
import { Btn, Card, Err, H2, Input, Label, Note } from "@/components/ui";

export function Mfa({ required }: { required?: boolean }) {
  const { t, supabase, refresh } = useApp();
  const [factor, setFactor] = useState(""); const [verified, setVerified] = useState(false); const [aal2, setAal2] = useState(false);
  const [qr, setQr] = useState<{ img: string; secret: string } | null>(null); const [code, setCode] = useState(""); const [err, setErr] = useState("");
  async function load() { if (!supabase) return; const f = (await supabase.auth.mfa.listFactors()).data?.totp?.find((x) => x.status === "verified"); setVerified(!!f); if (f) setFactor(f.id); setAal2((await supabase.auth.mfa.getAuthenticatorAssuranceLevel()).data?.currentLevel === "aal2"); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [supabase]);
  async function enroll() { setErr(""); const all = (await supabase!.auth.mfa.listFactors()).data?.all ?? []; for (const f of all) if (f.status !== "verified") await supabase!.auth.mfa.unenroll({ factorId: f.id });
    const { data, error } = await supabase!.auth.mfa.enroll({ factorType: "totp" }); if (error) return setErr(error.message); setFactor(data.id); setQr({ img: data.totp.qr_code, secret: data.totp.secret }); }
  async function verify(e: React.FormEvent) { e.preventDefault(); setErr(""); const { error } = await supabase!.auth.mfa.challengeAndVerify({ factorId: factor, code }); if (error) return setErr(error.message); setQr(null); setCode(""); await load(); await refresh(); }
  const ask = qr || (verified && !aal2);
  return <Card><H2>{t("Two-step sign-in")}</H2><p className="mt-2 text-sm text-soft">{t("Use an authenticator app for a second step when you sign in.")}</p><div className="mt-4 space-y-4">
    {verified && aal2 && <Note tone="ok">{t("Two-step sign-in is on.")}</Note>}{required && !verified && !qr && <Note tone="warn">The clinic requires two-step sign-in for staff.</Note>}
    {!verified && !qr && <Btn onClick={enroll}>{t("Turn on")}</Btn>}
    {qr && <div>{/* eslint-disable-next-line @next/next/no-img-element */}<img src={qr.img} alt="QR code for your authenticator app" className="size-48 rounded-xl bg-white p-2" /><p className="mt-2 break-all text-xs text-soft">{qr.secret}</p></div>}
    {ask && <form onSubmit={verify} className="flex flex-wrap items-end gap-3"><Label label={t("6-digit code")}><Input required inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} /></Label><Btn type="submit">{t("Verify")}</Btn></form>}<Err text={err} /></div></Card>;
}
