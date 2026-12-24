import type { Locale } from "@/lib/i18n/locales";
import type { SupportStatus } from "./details";

type Topic = { id: string; title: string; hint: string; message: string };
export type ContactCopy = {
  metaTitle: string; heading: string; lead: string; status: Record<SupportStatus, string>;
  topicsTitle: string; topics: Topic[]; send: string;
  directTitle: string; phone: string; email: string; copy: string; copied: string; copyPhone: string; copyEmail: string; copyFailed: string;
  companyTitle: string; company: [string, string][];
  recovery: string; deletion: string;
};

const ar: ContactCopy = {
  metaTitle: "تواصل معنا · علاء الدين",
  heading: "كيف نساعدك؟",
  lead: "فريق الدعم يرد من السبت إلى الخميس، من ٨ صباحًا إلى ١١ مساءً. نرد على الرسائل خلال يوم عمل.",
  status: { open: "نحن متاحون الآن", today: "مغلق الآن. نعود اليوم ٨ صباحًا", tomorrow: "مغلق الآن. نعود غدًا ٨ صباحًا", saturday: "مغلق الآن. نعود السبت ٨ صباحًا" },
  topicsTitle: "اختر الموضوع، ونجهّز لك الرسالة",
  topics: [
    { id: "order", title: "مشكلة في طلب", hint: "اكتب رقم الطلب في الرسالة. ستجده في «طلباتي».", message: "مرحبًا، عندي مشكلة في طلب. رقم الطلب: " },
    { id: "payment", title: "الاشتراكات والمدفوعات", hint: "اكتب تاريخ العملية والمبلغ.", message: "مرحبًا، عندي استفسار عن دفعة. تاريخ العملية والمبلغ: " },
    { id: "access", title: "لا أستطيع الدخول إلى حسابي", hint: "لا ترسل كلمة المرور أو رمز التحقق لأي شخص، حتى فريق الدعم.", message: "مرحبًا، لا أستطيع الدخول إلى حسابي." },
    { id: "privacy", title: "الخصوصية وحذف البيانات", hint: "لحذف حسابك أو بياناتك، اتبع الخطوات في صفحة حذف البيانات.", message: "مرحبًا، عندي سؤال عن بياناتي." },
    { id: "other", title: "موضوع آخر", hint: "اشرح طلبك في سطر أو سطرين.", message: "مرحبًا، " },
  ],
  send: "اكتب لنا على واتساب",
  directTitle: "أو تواصل مباشرة",
  phone: "الهاتف وواتساب", email: "البريد الإلكتروني",
  copy: "نسخ", copied: "تم النسخ", copyPhone: "نسخ رقم الهاتف", copyEmail: "نسخ البريد الإلكتروني", copyFailed: "انسخه يدويًا",
  companyTitle: "بيانات الشركة",
  company: [["الاسم القانوني", "مودرن ارت لصناعة لوازم الديكور"], ["العنوان", "٦٠ شارع مصطفى النحاس، الدور السادس، مدينة نصر، القاهرة"], ["السجل التجاري", "١٠٠٩٢٨"], ["البطاقة الضريبية", "٥٣٧-٣٢٩-٨٨٩"]],
  recovery: "استعادة الحساب", deletion: "حذف البيانات",
};

const en: ContactCopy = {
  metaTitle: "Contact us · Aladdin",
  heading: "How can we help?",
  lead: "Support answers Saturday to Thursday, 8 am to 11 pm. We reply to messages within one working day.",
  status: { open: "We are available now", today: "Closed now. Back today at 8 am", tomorrow: "Closed now. Back tomorrow at 8 am", saturday: "Closed now. Back Saturday at 8 am" },
  topicsTitle: "Pick a topic and we will start the message for you",
  topics: [
    { id: "order", title: "A problem with an order", hint: "Add the order number to the message. You will find it in My orders.", message: "Hello, I have a problem with an order. Order number: " },
    { id: "payment", title: "Subscriptions and payments", hint: "Add the payment date and amount.", message: "Hello, I have a question about a payment. Date and amount: " },
    { id: "access", title: "I can't sign in to my account", hint: "Never send your password or a verification code to anyone, including support.", message: "Hello, I can't sign in to my account." },
    { id: "privacy", title: "Privacy and data deletion", hint: "To delete your account or data, follow the steps on the data deletion page.", message: "Hello, I have a question about my data." },
    { id: "other", title: "Something else", hint: "Describe what you need in a line or two.", message: "Hello, " },
  ],
  send: "Message us on WhatsApp",
  directTitle: "Or reach us directly",
  phone: "Phone and WhatsApp", email: "Email",
  copy: "Copy", copied: "Copied", copyPhone: "Copy the phone number", copyEmail: "Copy the email address", copyFailed: "Copy it by hand",
  companyTitle: "Company details",
  company: [["Legal name", "Modern Art for Decor Supplies Manufacturing (مودرن ارت لصناعة لوازم الديكور)"], ["Address", "60 Mostafa El Nahas St., 6th floor, Nasr City, Cairo"], ["Commercial register", "100928"], ["Tax card", "537-329-889"]],
  recovery: "Recover your account", deletion: "Data deletion",
};

export const contactCopy = (locale: Locale): ContactCopy => (locale === "en" ? en : ar);
