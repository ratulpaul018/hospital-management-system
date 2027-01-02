import { FloatingAssistant } from "@/components/floating-assistant";
import type { Metadata, Viewport } from "next";
import { AppProvider } from "@/lib/app";
import "./globals.css";

export const metadata: Metadata = { title: "HealthCare AI", description: "Appointments, records and patient support for your clinic." };
export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en" suppressHydrationWarning><body><AppProvider>{children}<FloatingAssistant /></AppProvider></body></html>;
}
