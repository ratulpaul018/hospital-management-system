"use client";
import { useState } from "react";
import { Chat, VoicePill } from "@/components/chat";
import { LanguagePill, PageHead, PublicNav, Wrap } from "@/components/ui";
import { useApp } from "@/lib/app";
export default function Assistant() {
  const [voice, setVoice] = useState(false); const { me } = useApp();
  return <Wrap><PageHead workspace={!!me} title="Your AI care assistant" sub="General information and booking support, with clear boundaries and clinician handoff" pills={<><LanguagePill /><VoicePill on={voice} set={setVoice} /></>} /><PublicNav /><Chat voice={voice} /></Wrap>;
}
