"use client";
import Link from "next/link";
import { InfoPage } from "@/components/site";
import { Card, Err, Loading } from "@/components/ui";
import { useApp, useLoad, type Row } from "@/lib/app";

export default function Faq() {
  const { t, lang } = useApp(); const { data, error } = useLoad<Row[]>("/public/faq");
  const i = lang === "bn" ? 1 : 0;
  return <InfoPage title="Frequently asked questions" sub="Short answers about this website" active="FAQ">
    <Card className="max-w-3xl"><Err text={error} />{!data && !error && <Loading />}
      {data?.map((x) => <details key={x.q[0]} className="border-t border-line py-3 first:border-0"><summary className="cursor-pointer text-sm font-bold">{x.q[i]}</summary><p className="mt-2 text-sm text-soft">{x.a[i]}</p></details>)}
      <p className="mt-4 text-sm">{t("Did not find your answer?")} <Link className="font-bold text-link underline" href="/contact">{t("Contact us")}</Link></p></Card></InfoPage>;
}
