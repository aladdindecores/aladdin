import type { Locale } from "@/lib/i18n/locales";
import type { LegalDocumentKey } from "./content";

export const LEGAL_PATHS: Record<LegalDocumentKey, string> = {
  terms: "/legal/terms",
  privacy: "/legal/privacy",
  dataDeletion: "/legal/data-deletion",
  refund: "/legal/refund",
};

/** Words around the documents: the index, the closing band, and the return tape. */
const ar = {
  of: "من",
  helpTitle: "لم تجد إجابتك؟",
  helpHours: "من السبت إلى الخميس، من ٨ صباحًا إلى ١١ مساءً.",
  contact: "تواصل معنا",
  others: "صفحات أخرى",
  tapeQuestion: "متى استلمت طلبك؟",
  tapeHint: "حرّك المؤشر على الشريط لتعرف ما يحق لك اليوم.",
  damageMark: ["٤٨ ساعة", "للإبلاغ عن تلف الشحن"],
  changeMark: ["١٤ يومًا", "للإرجاع دون إبداء سبب"],
  defectMark: ["٣٠ يومًا", "لإرجاع المعيب"],
  changeOfMind: "الإرجاع لتغيير الرأي",
  defect: "الإرجاع لعيب أو عدم مطابقة",
  damage: "الإبلاغ عن تلف الشحن",
  allEnded: "انتهت المدد. إذا كانت لديك مشكلة، تواصل معنا.",
};

const en: typeof ar = {
  of: "of",
  helpTitle: "Didn't find your answer?",
  helpHours: "Saturday to Thursday, 8 am to 11 pm.",
  contact: "Contact us",
  others: "Other pages",
  tapeQuestion: "When did your order arrive?",
  tapeHint: "Move the marker along the tape to see what you can do today.",
  damageMark: ["48 hours", "to report delivery damage"],
  changeMark: ["14 days", "to return for any reason"],
  defectMark: ["30 days", "to return a defect"],
  changeOfMind: "Return: change of mind",
  defect: "Return: defective or not as described",
  damage: "Report delivery damage",
  allEnded: "These periods have ended. If you have a problem, contact us.",
};

export const legalCopy = (locale: Locale) => (locale === "en" ? en : ar);
