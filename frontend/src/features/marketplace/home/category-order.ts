/** The product types the Marketplace always lists, in the owner's order, whether or not anything is published in them yet. */
export const LISTED_TYPES: { key: string; name_ar: string; name_en: string }[] = [
  { key: "wallpaper", name_en: "Wallpaper", name_ar: "ورق حائط" },
  { key: "wood_alternative", name_en: "Wood alternative", name_ar: "بديل خشب" },
  { key: "marble_alternative", name_en: "Marble alternative", name_ar: "بديل رخام" },
  { key: "sheeboard", name_en: "Sheeboard", name_ar: "شيبورد" },
  { key: "cornice", name_en: "Cornices", name_ar: "كرانيش" },
  { key: "corner_trim", name_en: "Corner trims", name_ar: "زوايا" },
  { key: "wall_panel", name_en: "Wall panels", name_ar: "بانوهات" },
  { key: "skirting", name_en: "Skirting", name_ar: "وزر" },
  { key: "interior_door", name_en: "Interior doors", name_ar: "أبواب داخلية" },
  { key: "armored_door", name_en: "Armored doors", name_ar: "أبواب مصفحة" },
  { key: "vinyl_flooring", name_en: "Vinyl flooring", name_ar: "أرضيات فينيل" },
  { key: "spc_flooring", name_en: "SPC flooring", name_ar: "أرضيات SPC" },
  { key: "curtain", name_en: "Curtains", name_ar: "ستائر" },
  { key: "poster", name_en: "Posters", name_ar: "بوسترات" },
  { key: "paint", name_en: "Paints", name_ar: "دهانات" },
];
const ORDER = LISTED_TYPES.map((t) => t.key);

const rank = (key: string) => {
  const i = ORDER.indexOf(key);
  return i === -1 ? ORDER.length : i;
};

export const byOwnerOrder = <T extends { key: string }>(items: T[]): T[] => [...items].sort((a, b) => rank(a.key) - rank(b.key));
