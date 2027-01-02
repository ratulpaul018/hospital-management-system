"use client";
import { LinkBtn } from "@/components/ui";
import { useApp } from "@/lib/app";

export function DirectoryTabs({ on }: { on: "book" | "directory" }) {
  const { t } = useApp();
  return <div className="mb-5 flex flex-wrap gap-3">
    <LinkBtn kind={on === "book" ? "primary" : "outline"} aria-current={on === "book" ? "page" : undefined} href="/doctors">{t("Doctors you can book here")}</LinkBtn>
    <LinkBtn kind={on === "directory" ? "primary" : "outline"} aria-current={on === "directory" ? "page" : undefined} href="/directory">{t("Hospital directory")}</LinkBtn></div>;
}
