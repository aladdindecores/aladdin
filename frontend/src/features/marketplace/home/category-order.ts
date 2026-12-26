/** The order the owner lists the product types in. A type that is not named here keeps its catalog order, after these. */
const ORDER = [
  "wallpaper", "wood_alternative", "marble_alternative", "sheeboard", "cornice", "corner_trim", "wall_panel", "skirting",
  "interior_door", "armored_door", "vinyl_flooring", "spc_flooring", "curtain", "poster", "paint",
];

const rank = (key: string) => {
  const i = ORDER.indexOf(key);
  return i === -1 ? ORDER.length : i;
};

export const byOwnerOrder = <T extends { key: string }>(items: T[]): T[] => [...items].sort((a, b) => rank(a.key) - rank(b.key));
