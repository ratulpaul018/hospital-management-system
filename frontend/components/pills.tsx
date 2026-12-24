"use client";
import { LanguagePill, PageHead } from "@/components/ui";
export const AppHead = (p: { title: string; sub: string; today?: boolean }) => <PageHead {...p} workspace pills={<LanguagePill />} />;
