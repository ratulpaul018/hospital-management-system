"use client";
import { DarkPill, LanguagePill, NotificationsPill, PageHead } from "@/components/ui";
export const AppHead = ({ title, sub }: { title: string; sub: string }) => <PageHead title={title} sub={sub} pills={<><LanguagePill /><NotificationsPill /><DarkPill /></>} />;
