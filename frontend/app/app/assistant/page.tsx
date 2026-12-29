"use client";
import { useState } from "react";
import { Chat, VoicePill } from "@/components/chat";
import { LanguagePill, PageHead } from "@/components/ui";
export default function Assistant() { const [voice, setVoice] = useState(false); return <><PageHead workspace title="Your AI care assistant" sub="General information and booking support, with clear boundaries and clinician handoff" pills={<><LanguagePill /><VoicePill on={voice} set={setVoice} /></>} /><Chat voice={voice} /></>; }
