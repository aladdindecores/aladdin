/** Real destinations for the landing footer and social icons. */
export const FOOTER_LINKS: Record<string, string> = {
  "الرئيسية": "#top",
  "المتجر": "/market",
  "الشركات والمعارض": "#roles",
  "المحترفون": "#roles",
  "عن علاء الدين": "#why",
  "مزايا المنصة": "#why",
  "كيف تعمل المنصة": "#how",
  "الأسئلة الشائعة": "#faq",
  "الباقات والاشتراكات": "/plans",
  "تواصل معنا": "/contact",
  "مركز المساعدة": "/contact",
  "سياسة الخصوصية": "/legal/privacy",
  "شروط الاستخدام": "/legal/terms",
  "حذف البيانات": "/legal/data-deletion",
  Home: "#top",
  Market: "/market",
  Companies: "#roles",
  Professionals: "#roles",
  About: "#why",
  Features: "#why",
  "How it works": "#how",
  FAQ: "#faq",
  Plans: "/plans",
  Contact: "/contact",
  "Help center": "/contact",
  "Privacy Policy": "/legal/privacy",
  "Terms of Use": "/legal/terms",
  "Data deletion": "/legal/data-deletion",
};

/** A section link from a page that is not the landing page: `homeHref` "/" turns `#why` into `/#why`. */
export const onHome = (href: string, homeHref: string) => (href.startsWith("#") ? homeHref + href : href);

export const SOCIAL_LINKS = {
  facebook: "https://www.facebook.com/Aladdin.com.eg",
  instagram: "https://www.instagram.com/aladdin.com.eg",
  tiktok: "https://www.tiktok.com/@aladdin.com.eg?is_from_webapp=1&sender_device=pc",
} as const;
