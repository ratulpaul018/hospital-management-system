"use client";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { useApp } from "@/lib/app";
import { Err, Loading, Wrap } from "@/components/ui";
import { Mfa } from "@/components/mfa";
import { Waiting } from "@/components/waiting";

export default function Shell({ children }: { children: React.ReactNode }) {
  const { me, ready, mfaNeeded, loadError } = useApp();
  const path = usePathname(), router = useRouter();
  useEffect(() => { if (ready && !me && !mfaNeeded && !loadError) router.replace(sessionStorage.getItem("signed-out") ? "/login" : `/login?next=${encodeURIComponent(path)}`); if (me?.role === "auditor" && path === "/app") router.replace("/app/audit"); if (me && me.role !== "patient" && path === "/app/assistant") router.replace("/app"); }, [ready, me, mfaNeeded, loadError, path, router]);
  if (mfaNeeded) return <Wrap><div className="mx-auto mt-10 max-w-lg"><Mfa required /></div></Wrap>;
  if (!me) return <Wrap><div className="mt-8">{loadError ? <Err text={loadError} /> : <Loading />}</div></Wrap>;
  if (me.access_request?.status === "pending") return <Wrap><div className="mx-auto mt-10 max-w-lg"><Waiting /></div></Wrap>;
  return <Wrap>{children}</Wrap>;
}
