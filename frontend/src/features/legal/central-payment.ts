import type { Locale } from "@/lib/i18n/locales";
import type { LegalBlock, LegalDocument } from "./content";

/** What `marketplace_public_payment_rules()` answers once buyers pay Aladdin. Null before that. */
export type CentralPaymentRules = { changeMind: "both" | "return_only" | "none"; since: string };

const CHANGE_MIND = {
  ar: {
    both: "تسترد ما دفعته، ناقص رسوم التوصيل وشحن الإرجاع",
    return_only: "تسترد ما دفعته، ناقص شحن الإرجاع",
    none: "تسترد كل ما دفعته",
  },
  en: {
    both: "What you paid, less the delivery fee and return shipping",
    return_only: "What you paid, less return shipping",
    none: "Everything you paid",
  },
} as const;

const text = {
  ar: {
    terms: [
      "أي شراء أو تعاقد أو تسليم أو تركيب أو ضمان يكون بينك وبين المستخدم الآخر.",
      "في طلبات السوق، تدفع لعلاء الدين. نحفظ المبلغ حتى تستلم طلبك وتنتهي مدة الإرجاع، ثم نحوّل للبائع مستحقاته بعد خصم عمولتنا. أي دفع خارج السوق يكون بينك وبين المستخدم الآخر، ولا يتولى علاء الدين تحصيله.",
      "إذا كنت بائعًا، نعرض عليك العمولة ومواعيد التحويل في حسابك. إذا وصّلت طلبًا وحصّلت ثمنه نقدًا، تُسجَّل عليك العمولة وتُخصم من مستحقاتك أو تحوّلها إلينا.",
    ],
    how: ["السبب", "ما تسترده"],
    rows: (mind: string) => [["عيب، أو منتج خاطئ، أو تلف في الشحن", "كل ما دفعته، وشحن الإرجاع مجاني"], ["تأخر التسليم عن الموعد", "كل ما دفعته، وشحن الإرجاع مجاني"], ["تغيير الرأي", mind]],
    howTitle: "كم تسترد؟",
    howNote: "نعرض لك المبلغ قبل تأكيد الطلب، وقبل إرسال طلب الإرجاع. إذا أرجعت جزءًا من الطلب، تسترد ثمن هذا الجزء.",
    refused: "إذا رفضت استلام الطلب بعد خروجه للتوصيل، تسترد ما دفعته مقدمًا ناقص رسوم التوصيل. لا يؤثر ذلك على حقك في رفض منتج معيب أو غير مطابق، ولا على حقك في الإرجاع بعد الاستلام.",
  },
  en: {
    terms: [
      "Any purchase, contract, delivery, installation or warranty is between you and the other user.",
      "For Marketplace orders you pay Aladdin. We hold the money until you receive your order and the return window ends, then pay the seller after taking our commission. Any payment outside the Marketplace is between you and the other user, and Aladdin does not collect it.",
      "If you are a seller, your account shows the commission and the transfer dates. If you deliver an order and collect its price in cash, the commission is recorded as owed by you, and is taken from what we owe you or transferred to us.",
    ],
    how: ["Reason", "What you get back"],
    rows: (mind: string) => [["Defect, wrong product or delivery damage", "Everything you paid, with free return shipping"], ["Delivered later than promised", "Everything you paid, with free return shipping"], ["Change of mind", mind]],
    howTitle: "How much do you get back?",
    howNote: "We show you the amount before you confirm an order and before you send a return request. If you return part of an order, you get back the price of that part.",
    refused: "If you refuse the order once it is out for delivery, you get back what you paid in advance, less the delivery fee. This does not affect your right to refuse a defective product or one that is not as described, or your right to return it after delivery.",
  },
} as const;

const mapBlocks = (doc: LegalDocument, id: string, change: (blocks: LegalBlock[]) => LegalBlock[]): LegalDocument => ({
  ...doc,
  sections: doc.sections.map((section) => (section.id === id ? { ...section, blocks: change(section.blocks) } : section)),
});

/** The Terms once Aladdin collects Marketplace payments: only the sentence about payments between users changes. */
export function centralTerms(doc: LegalDocument, locale: Locale): LegalDocument {
  const t = text[locale === "en" ? "en" : "ar"];
  return mapBlocks(doc, "dealings", (blocks) => blocks.map((block) =>
    block.kind === "list" ? { kind: "list", items: [block.items[0]!, ...t.terms, ...block.items.slice(2)] } : block));
}

/** The refund policy once Aladdin collects: what is deducted follows the admin's setting, so the page and the checkout cannot disagree. */
export function centralRefund(doc: LegalDocument, locale: Locale, rules: CentralPaymentRules): LegalDocument {
  const lang = locale === "en" ? "en" : "ar";
  const t = text[lang];
  const how = mapBlocks(doc, "how", (blocks) => [
    ...blocks.slice(0, 1),
    { kind: "h3", text: t.howTitle },
    { kind: "table", head: [t.how[0], t.how[1]], rows: t.rows(CHANGE_MIND[lang][rules.changeMind]).map(([a, b]) => [a!, b!]) },
    { kind: "p", text: t.howNote },
  ]);
  return mapBlocks(how, "cancel", (blocks) => [...blocks.slice(0, -1), { kind: "p", text: t.refused }]);
}
