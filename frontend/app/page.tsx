"use client";
import Link from "next/link";
import { useApp, useLoad, type Row } from "@/lib/app";
import { Card, CountryPill, Empty, LanguagePill, LinkBtn, PageHead, PublicNav, Wrap } from "@/components/ui";

export default function Home() {
  const { t, lang, config, emergency } = useApp();
  const { data: services } = useLoad<Row[]>("/public/services");
  const steps = [["Easy booking", "Choose a doctor and time", "/book"], ["Helpful AI", "General information, anytime", "/assistant"], ["Care reminders", "Stay on top of visits", "/app"]];
  return <Wrap>
    <PageHead title="A calmer, smarter way to manage care" sub="Welcoming, trustworthy care for you and your family" pills={<><CountryPill /><LanguagePill /></>} />
    <PublicNav active="Home" />
    <section className="grid items-center gap-8 rounded-3xl border border-line bg-card p-6 sm:p-10 md:grid-cols-2">
      <div>
        <h2 className="text-4xl font-bold leading-tight sm:text-5xl">{t("Your health,")}<br /><span className="text-teal">{t("our priority.")}</span></h2>
        <p className="mt-5 max-w-md leading-7">{t("Connected care, simpler appointments and helpful AI-powered support, so you can focus on feeling better.")}</p>
        <div className="mt-6 flex flex-wrap gap-3"><LinkBtn href="/book">{t("Book an appointment")}</LinkBtn><LinkBtn href="/assistant" kind="outline">{t("Ask the AI assistant")}</LinkBtn></div>
        <span className="mt-5 inline-block rounded-full bg-mint px-4 py-2 text-xs font-bold text-ok">{t("PATIENT-FIRST CARE")}</span>
      </div>
      <div className="rounded-3xl bg-mint px-8 pb-8 pt-10 md:ml-auto md:w-full md:max-w-md">
        <svg viewBox="0 0 172 172" role="img" aria-label="Medical cross" className="mx-auto w-44"><circle cx="86" cy="86" r="86" fill="#14b8a6" /><path d="M66 48a9 9 0 0 1 9-9h22a9 9 0 0 1 9 9v18h18a9 9 0 0 1 9 9v22a9 9 0 0 1-9 9h-18v18a9 9 0 0 1-9 9H75a9 9 0 0 1-9-9v-18H48a9 9 0 0 1-9-9V75a9 9 0 0 1 9-9h18z" fill="#fff" /></svg>
        <p className="mt-6 font-bold">{t("Care that fits your life")}</p></div>
    </section>
    <div className="mt-10 grid gap-5 md:grid-cols-3">{steps.map(([a, b, h], i) => <Link key={a} href={h} className="flex gap-4 rounded-2xl border border-line p-5 hover:bg-card"><span className="grid h-8 w-10 shrink-0 place-items-center rounded-2xl bg-mint text-xs font-bold text-link">{i + 1}</span><span><b>{t(a)}</b><span className="mt-2 block text-xs text-soft">{t(b)}</span></span></Link>)}</div>
    <div className="mt-10 grid gap-5 lg:grid-cols-2">
      <Card><h2 id="services" className="scroll-mt-6 text-xl font-bold">{t("Our services")}</h2>
        {services && !services.length ? <Empty>{t("No services are listed yet.")}</Empty> : <ul className="mt-3 divide-y divide-line text-sm">{services?.map((s) => <li key={s.id} className="flex justify-between gap-4 py-3"><span>{(lang === "bn" && s.name_bn) || s.name}</span><b className="text-right">{s.price_bdt != null ? `৳${Number(s.price_bdt).toLocaleString()}` : t("Ask the front desk")}</b></li>)}</ul>}
        <p className="mt-3 text-xs text-soft">{t("Prices are set by the clinic and can change.")}</p></Card>
      <Card><h2 id="about" className="scroll-mt-6 text-xl font-bold">{t("About the clinic")}</h2>
        <p className="mt-3 text-sm leading-6">{t("The AI assistant handles administration only. It never diagnoses, interprets test results or advises on medicines. Clinical questions always go to a qualified person.")}</p>
        {config?.clinic.address && <p className="mt-4 text-sm">{config.clinic.address}</p>}{config?.clinic.phone && <p className="mt-1 text-sm">{config.clinic.phone}</p>}
        <p className="mt-4 rounded-xl bg-badbg px-4 py-3 text-sm font-bold text-bad">{t("In an emergency, call")} {emergency}</p></Card>
    </div>
  </Wrap>;
}
