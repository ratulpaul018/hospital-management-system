"use client";
import { Avatar, Card, H2 } from "@/components/ui";
import { useApp } from "@/lib/app";
import { TEAM } from "@/lib/site";

export function Team() {
  const { t, lang } = useApp();
  if (!TEAM.length) return null;
  return <div><div className="mb-3"><H2>{t("Our team")}</H2></div><div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">{TEAM.map((m) => <Card key={m.name} className="flex items-center gap-4">
    {/* eslint-disable-next-line @next/next/no-img-element */}
    {m.photo ? <img src={m.photo} alt="" className="size-16 shrink-0 rounded-full object-cover" /> : <Avatar name={m.name} className="size-16 text-sm" />}
    <div className="min-w-0"><h3 className="font-bold">{m.name}</h3><p className="text-xs text-soft">{(lang === "bn" && m.role_bn) || m.role}</p>
      {m.contact && <a className="text-xs font-bold text-link underline [overflow-wrap:anywhere]" href={`mailto:${m.contact}`}>{m.contact}</a>}</div></Card>)}</div></div>;
}
