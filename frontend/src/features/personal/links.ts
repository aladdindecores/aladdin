/** The Personal (consumer) account's destinations, in the order the approved design lists them. */
export const PERSONAL_LINKS = [
  { id: "home", href: "/home", ar: "الرئيسية", en: "Home" },
  { id: "ideas", href: "/home/discover/ideas", ar: "أفكار وتصاميم", en: "Ideas & designs" },
  { id: "products", href: "/home/discover/products", ar: "المنتجات", en: "Products" },
  { id: "technicians", href: "/home/discover/technicians", ar: "الفنيون", en: "Technicians" },
  { id: "engineers", href: "/home/discover/engineers", ar: "المهندسون", en: "Engineers" },
  { id: "showrooms", href: "/home/discover/showrooms", ar: "المعارض", en: "Showrooms" },
  { id: "projects", href: "/home/discover/projects", ar: "مشاريعي", en: "My projects" },
  { id: "favorites", href: "/home/discover/favorites", ar: "المفضلة", en: "Favorites" },
  { id: "messages", href: "/home/discover/messages", ar: "الرسائل", en: "Messages" },
  { id: "offers", href: "/home/offers", ar: "العروض", en: "Offers" },
  { id: "settings", href: "/home/settings", ar: "الإعدادات", en: "Settings" },
] as const;

export type PersonalLinkId = (typeof PERSONAL_LINKS)[number]["id"];
