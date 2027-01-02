"use client";
import { InfoPage } from "@/components/site";
import { Team } from "@/components/team";
import { Card } from "@/components/ui";
import { useApp } from "@/lib/app";
import { ABOUT } from "@/lib/site";

export default function About() {
  const { lang } = useApp();
  return <InfoPage title="About us" sub="Who we are and what this website does" active="About">
    <Card className="max-w-3xl"><p className="text-sm leading-6">{ABOUT[lang]}</p></Card>
    <div className="mt-6"><Team /></div>
  </InfoPage>;
}
