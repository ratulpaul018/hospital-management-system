"use client";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { InfoPage, MessageForm, type Kind } from "@/components/site";
import { Team } from "@/components/team";
import { Card } from "@/components/ui";
import { useApp } from "@/lib/app";
import { CONTACT } from "@/lib/site";

/** /contact?kind=correction&about=... comes from a directory entry. */
function Form() {
  const q = useSearchParams(), asked = q.get("kind");
  const kind: Kind = asked === "correction" || asked === "data_request" ? asked : "contact";
  return <MessageForm key={q.toString()} kind={kind} about={(q.get("about") ?? "").slice(0, 200)} />;
}
export default function Contact() {
  const { t, config, emergency } = useApp();
  const phone = CONTACT.phone || config?.clinic?.phone, address = CONTACT.address || config?.clinic?.address;
  return <InfoPage title="Contact us" sub="Send us a question or a request" active="Contact">
    <div className="space-y-5">
      <Card className="max-w-2xl"><ul className="space-y-1 text-sm">
        {CONTACT.email && <li>{t("Email")}: <a className="font-bold text-link underline" href={`mailto:${CONTACT.email}`}>{CONTACT.email}</a></li>}
        {phone && <li>{t("Phone")}: <b>{phone}</b></li>}{address && <li>{t("Address")}: {address}</li>}
        <li className="font-bold text-bad">{t("In an emergency, call")} {emergency}.</li></ul></Card>
      <Suspense fallback={null}><Form /></Suspense><Team /></div></InfoPage>;
}
