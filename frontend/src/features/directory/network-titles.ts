import type { NetworkKind } from "@/server/queries/directory";

/** Page title and navigation label of each Network page (ar / en). */
export const NETWORK_TITLES: Record<NetworkKind, { ar: string; en: string }> = {
  showrooms: { ar: "المعارض", en: "Showrooms" },
  manufacturers: { ar: "المصانع", en: "Manufacturers" },
  importers: { ar: "المستوردين", en: "Importers" },
  suppliers: { ar: "الموردين", en: "Suppliers" },
  contractors: { ar: "المقاولين", en: "Contractors" },
  engineers: { ar: "المهندسين", en: "Engineers" },
};
