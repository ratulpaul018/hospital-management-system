"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useApp } from "@/lib/app";
import { Btn, Card, Err, Input, Label, LanguagePill, Loading, PageHead, Wrap } from "@/components/ui";

export default function Reset() {
  const { t, supabase, me, ready, mfaNeeded } = useApp();
  const router = useRouter();
  const [pw, setPw] = useState(""); const [error, setError] = useState("");
  async function save(e: React.FormEvent) { e.preventDefault(); const r = await supabase!.auth.updateUser({ password: pw }); if (r.error) setError(r.error.message); else router.replace("/app"); }
  return <Wrap><PageHead title="Choose your password" sub="Use at least 10 characters that you do not use anywhere else" pills={<LanguagePill />} />
    <Card className="mx-auto max-w-md">{!ready ? <Loading /> : !me && !mfaNeeded ? <Err text="This link has expired or was already used. Ask for a new one from the sign-in page." /> :
      <form onSubmit={save} className="space-y-4"><Label label={t("Password")}><Input type="password" required minLength={10} autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></Label><Err text={error} /><Btn type="submit">{t("Save")}</Btn></form>}</Card></Wrap>;
}
