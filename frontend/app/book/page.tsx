"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { Booking } from "@/components/booking";
import { Loading, Wrap } from "@/components/ui";
import { useApp } from "@/lib/app";

/** Visitors book here. A signed-in patient is moved into the workspace, with the same choices. */
export default function Page() {
  const { me, ready } = useApp(); const router = useRouter(); const patient = me?.role === "patient";
  useEffect(() => { if (patient) router.replace(`/app/book${location.search}`); }, [patient, router]);
  return !ready || patient ? <Wrap><Loading /></Wrap> : <Booking />;
}
