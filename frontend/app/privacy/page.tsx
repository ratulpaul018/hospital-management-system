"use client";
import { InfoPage } from "@/components/site";
import { Card, H2 } from "@/components/ui";
import { useApp } from "@/lib/app";

// [heading, text] in English, then in Bangla. A lawyer should check this text before real patients use the website.
const SECTIONS: [string, string, string, string][] = [
  [
    "What we keep",
    "Your name, date of birth, sex and contact details, your bookings, prescriptions, reports, medicine reminders and messages, and what you send through our forms.",
    "আমরা যা রাখি",
    "আপনার নাম, জন্মতারিখ, লিঙ্গ ও যোগাযোগের তথ্য, বুকিং, প্রেসক্রিপশন, রিপোর্ট, ওষুধের রিমাইন্ডার, বার্তা এবং ফর্মে পাঠানো তথ্য।"
  ],
  [
    "Why",
    "To book visits, provide care, send the reminders you agreed to and answer you. We do not sell your information or show advertising.",
    "কেন",
    "ভিজিট বুক করা, সেবা দেওয়া, আপনার সম্মতি অনুযায়ী রিমাইন্ডার পাঠানো এবং উত্তর দেওয়ার জন্য। আমরা আপনার তথ্য বিক্রি করি না, বিজ্ঞাপনও দেখাই না।"
  ],
  [
    "Who sees it",
    "The clinic staff and doctors who care for you, and administrators. Service providers process it for us: Supabase (database), Vercel (website), n8n and Google Gmail (emails). If you use voice typing, your browser may send your voice to its own speech service.",
    "কে দেখতে পায়",
    "যে কর্মী ও ডাক্তার আপনার সেবা দেন, এবং অ্যাডমিন। আমাদের হয়ে তথ্য প্রক্রিয়া করে: Supabase (ডেটাবেস), Vercel (ওয়েবসাইট), n8n ও Google Gmail (ইমেইল)। ভয়েস টাইপিং ব্যবহার করলে আপনার ব্রাউজার কণ্ঠস্বর তাদের নিজস্ব সেবায় পাঠাতে পারে।"
  ],
  [
    "Where it is kept",
    "The database is in Ireland, outside Bangladesh. We ask for your agreement to this.",
    "কোথায় রাখা হয়",
    "ডেটাবেস বাংলাদেশের বাইরে, আয়ারল্যান্ডে। এ বিষয়ে আমরা আপনার সম্মতি নিই।"
  ],
  [
    "Health information",
    "We ask for a separate agreement for health information. You can withdraw it in Settings at any time. Records the law requires a clinic to keep are not deleted.",
    "স্বাস্থ্য তথ্য",
    "স্বাস্থ্য তথ্যের জন্য আলাদা সম্মতি নেওয়া হয়। আপনি যেকোনো সময় সেটিংস থেকে তা তুলে নিতে পারেন। আইন অনুযায়ী যে রেকর্ড রাখতে হয় তা মুছে ফেলা হয় না।"
  ],
  [
    "Children",
    "For a patient under 18, a parent or guardian must agree.",
    "শিশু",
    "১৮ বছরের কম বয়সী রোগীর জন্য বাবা-মা বা অভিভাবকের সম্মতি লাগবে।"
  ],
  [
    "Your choices",
    "You can ask for a copy of your information, ask us to correct or remove it, and switch emails off. Use the Contact page and choose \"A request about my data\".",
    "আপনার অধিকার",
    "আপনি আপনার তথ্যের কপি চাইতে, ঠিক করতে বা মুছতে অনুরোধ করতে এবং ইমেইল বন্ধ করতে পারেন। যোগাযোগ পাতায় \"আমার তথ্য সম্পর্কে অনুরোধ\" বেছে নিন।"
  ],
  [
    "The directory",
    "Hospital details come from a public list, named on each entry. A doctor is listed only after written permission. Anyone listed can ask for a correction or removal.",
    "ডিরেক্টরি",
    "হাসপাতালের তথ্য একটি উন্মুক্ত তালিকা থেকে নেওয়া, যা প্রতিটি এন্ট্রিতে উল্লেখ আছে। লিখিত অনুমতি ছাড়া কোনো ডাক্তার তালিকাভুক্ত হন না। তালিকাভুক্ত যে কেউ সংশোধন বা অপসারণ চাইতে পারেন।"
  ]
];

export default function Privacy() {
  const { lang } = useApp(); const bn = lang === "bn";
  return <InfoPage title="Privacy policy" sub="What we keep about you and what you can do">
    <Card className="max-w-3xl space-y-4">{SECTIONS.map(([h, p, hb, pb]) => <div key={h}><H2>{bn ? hb : h}</H2><p className="mt-1 text-sm leading-6 text-soft">{bn ? pb : p}</p></div>)}</Card></InfoPage>;
}
