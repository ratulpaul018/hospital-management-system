"use client";
import { InfoPage, MessageForm } from "@/components/site";
export default function Feedback() {
  return <InfoPage title="Feedback" sub="Tell us what works and what does not" active="Feedback"><MessageForm kind="feedback" /></InfoPage>;
}
