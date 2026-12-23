"use client";
import { useApp, useLoad } from "@/lib/app";
import { AppHead } from "@/components/pills";
import { RecordView } from "@/components/record";
import { Card, Err, LinkBtn, Loading } from "@/components/ui";
export default function Records() {
  const { t, me } = useApp(); const { data, error, reload } = useLoad(me?.patient_id ? `/patients/${me.patient_id}` : null);
  return <><AppHead title="My medical records" sub="Signed prescriptions, shared reports and follow-ups" /><Err text={error} />{!me?.patient_id ? <Card><p className="mb-4 text-sm">{t("Complete your patient profile first.")}</p><LinkBtn href="/app/settings">{t("Settings")}</LinkBtn></Card> : !data ? !error && <Loading /> : !data.clinical_access ? <Card><p className="mb-4 text-sm">{t("Confirm your identity to open your records.")}</p><LinkBtn href="/app/settings">{t("Verify identity")}</LinkBtn></Card> : <RecordView rec={data} reload={reload} />}</>;
}
