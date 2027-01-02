/** Details shown on the About and Contact pages. Anything left empty is not shown. Publish a person's details only with their agreement. */
export type Member = { name: string; role: string; role_bn?: string; contact?: string; photo?: string };
export const TEAM: Member[] = [
  { name: "Ratul Paul", role: "Administrator", role_bn: "অ্যাডমিন", contact: "ratulaibatch03@gmail.com" },
  { name: "Umma Honey Adrita", role: "Administrator", role_bn: "অ্যাডমিন", contact: "adritaelearning02@gmail.com" },
  { name: "Shahanaz Islam", role: "Administrator", role_bn: "অ্যাডমিন", contact: "heyshahanaz87@gmail.com" },
  { name: "Md Ariful Islam Sawon", role: "Administrator", role_bn: "অ্যাডমিন", contact: "arifulislam3160@gmail.com" },
  { name: "Sazzana Rahman Mim", role: "Administrator", role_bn: "অ্যাডমিন", contact: "mimsazzana@gmail.com" },
];
export const CONTACT = { email: "", phone: "", address: "" };
export const ABOUT = {
  en: "This website helps patients find hospitals and doctors, book appointments and remember their medicines. It is free to use.",
  bn: "এই ওয়েবসাইট রোগীদের হাসপাতাল ও ডাক্তার খুঁজতে, অ্যাপয়েন্টমেন্ট নিতে এবং ওষুধের সময় মনে রাখতে সাহায্য করে। ব্যবহার বিনামূল্যে।",
};
