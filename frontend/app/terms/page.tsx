"use client";
import { InfoPage } from "@/components/site";
import { Card, H2 } from "@/components/ui";
import { useApp } from "@/lib/app";

// [heading, text] in English, then in Bangla. A lawyer should check this text before real patients use the website.
const SECTIONS: [string, string, string, string][] = [
  [
    "What this website does",
    "It helps you find hospitals and doctors, book visits with clinics that use it, and remember your medicines. It is free.",
    "ওয়েবসাইটটি কী করে",
    "এটি হাসপাতাল ও ডাক্তার খুঁজতে, অংশগ্রহণকারী ক্লিনিকে ভিজিট বুক করতে এবং ওষুধের সময় মনে রাখতে সাহায্য করে। এটি বিনামূল্যে।"
  ],
  [
    "Not medical advice",
    "The website and its assistant do not diagnose or prescribe. In an emergency call 999.",
    "চিকিৎসা পরামর্শ নয়",
    "ওয়েবসাইট ও সহকারী রোগ নির্ণয় করে না, ওষুধও দেয় না। জরুরি অবস্থায় ৯৯৯ নম্বরে কল করুন।"
  ],
  [
    "Reminders",
    "Emails can arrive late or not at all. Do not rely only on them for your medicines. Check what you enter against your prescription.",
    "রিমাইন্ডার",
    "ইমেইল দেরিতে আসতে পারে বা না-ও আসতে পারে। শুধু এর ওপর নির্ভর করবেন না। আপনি যা লিখছেন তা প্রেসক্রিপশনের সাথে মিলিয়ে নিন।"
  ],
  [
    "The directory",
    "Directory hospitals are not partners of this website. Call them to confirm details and times.",
    "ডিরেক্টরি",
    "ডিরেক্টরির হাসপাতালগুলো এই ওয়েবসাইটের অংশীদার নয়। তথ্য ও সময় জানতে তাদের কল করুন।"
  ],
  [
    "Your account",
    "Give true information, keep your password private and do not try to see other people's records.",
    "আপনার অ্যাকাউন্ট",
    "সঠিক তথ্য দিন, পাসওয়ার্ড গোপন রাখুন এবং অন্যের রেকর্ড দেখার চেষ্টা করবেন না।"
  ]
];

export default function Terms() {
  const { lang } = useApp(); const bn = lang === "bn";
  return <InfoPage title="Terms of use" sub="The rules for using this website">
    <Card className="max-w-3xl space-y-4">{SECTIONS.map(([h, p, hb, pb]) => <div key={h}><H2>{bn ? hb : h}</H2><p className="mt-1 text-sm leading-6 text-soft">{bn ? pb : p}</p></div>)}</Card></InfoPage>;
}
