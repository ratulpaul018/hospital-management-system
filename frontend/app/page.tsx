"use client";
import Link from "next/link";
import { useApp, useLoad, type Row } from "@/lib/app";
import { Card, CountryPill, Empty, LanguagePill, LinkBtn, PageHead, PublicNav, Steps, Wrap } from "@/components/ui";

export default function Home() {
  const { t, lang, config, emergency } = useApp();
  const { data: services } = useLoad<Row[]>("/public/services");
  const steps = [["Easy booking", "Choose a doctor and time", "/book"], ["Helpful AI", "General information, anytime", "/assistant"], ["Care reminders", "Stay on top of visits", "/app"]];
  return <Wrap>
    <PageHead title="A calmer, smarter way to manage care" sub="Welcoming, trustworthy care for you and your family" pills={<><CountryPill /><LanguagePill /></>} />
    <PublicNav active="Home" />
    <section className="grid items-center gap-6 rounded-3xl border border-line bg-card p-5 shadow-card md:grid-cols-[3fr_2fr]">
      <div className="p-2 sm:p-5">
        <h2 className="text-4xl font-bold leading-[1.15] sm:text-[42px]">{t("Your health,")}<br /><span className="text-link">{t("our priority.")}</span></h2>
        <p className="mt-4 max-w-md text-[15px] leading-6 text-soft">{t("Connected care, simpler appointments and helpful AI-powered support, so you can focus on feeling better.")}</p>
        <div className="mt-6 flex flex-wrap gap-3"><LinkBtn href="/book" className="px-9">{t("Book an appointment")}</LinkBtn><LinkBtn href="/assistant" kind="outline">{t("Ask the AI assistant")}</LinkBtn></div>
        <span className="mt-7 inline-block rounded-full bg-mint px-8 py-1.5 text-[11px] font-bold text-ok">{t("PATIENT-FIRST CARE")}</span>
      </div>
      <div className="rounded-2xl bg-mint px-4 py-6 text-center">
        <svg viewBox="0 0 400 200" aria-hidden className="mx-auto w-full max-w-md"><path d="M54 44 200 100M346 58 200 100M66 166 200 100M340 174 200 100" stroke="#2dd4bf" strokeWidth="2.5" />
          {[[54, 44], [346, 58], [66, 166], [340, 174]].map(([x, y]) => <g key={x} transform={`translate(${x} ${y})`}><circle r="13" fill="var(--card)" /><path d="M0-9c1 5 4 8 9 9-5 1-8 4-9 9-1-5-4-8-9-9 5-1 8-4 9-9z" fill="#2dd4bf" /></g>)}
          <circle cx="200" cy="100" r="70" fill="var(--leaf)" /><circle cx="200" cy="100" r="56" fill="#0f766e" /><path d="M190 71h20v19h19v20h-19v19h-20v-19h-19V90h19z" fill="#fff" stroke="#fff" strokeWidth="4" strokeLinejoin="round" /></svg>
        <p className="mt-4 text-sm font-bold">{t("Care that fits your life")}</p></div>
    </section>
    <div className="mt-8 grid gap-5 md:grid-cols-3 md:gap-10">{steps.map(([a, b, h], i) => <Link key={a} href={h} className={`relative flex gap-4 rounded-2xl border border-line bg-card p-5 pb-8 shadow-card hover:bg-mint ${i ? "md:before:absolute md:before:-left-10 md:before:top-1/2 md:before:h-[3px] md:before:w-10 md:before:bg-teal" : ""}`}><span className="grad grid size-11 shrink-0 place-items-center rounded-xl text-sm font-bold text-white">{i + 1}</span><span><b className="text-[15px]">{t(a)}</b><span className="mt-1.5 block text-xs text-soft">{t(b)}</span></span></Link>)}</div>
    <section className="mt-8"><h2 className="text-[11px] font-bold text-soft">{t("PATIENT JOURNEY")}</h2><Steps className="mt-3" done={2} items={["Discover", "Book", "Confirm", "Visit", "Follow-up"]} /></section>
    <div className="mt-8 grid gap-5 lg:grid-cols-2">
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
