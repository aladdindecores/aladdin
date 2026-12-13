import { ProductCard } from "@/features/marketplace/live/product-card";
import { MarketplaceImagesProvider } from "@/features/marketplace/live/image-urls";
import styles from "@/features/marketplace/marketplace-v2.module.css";
import MarketplaceProviders from "@/app/market/layout";
import { getServerSupabase } from "@/lib/supabase/server";
import { marketplacePublicImageUrls } from "@/server/media/marketplace-public-images";
import type { PublicCard } from "@/features/marketplace/live/public-contract";
import type { Locale } from "@/lib/i18n/locales";

/** The public Marketplace's own cards (and its cart and wishlist providers), inside the Personal shell. */
export async function PersonalProductGrid({ items, locale }: { items: PublicCard[]; locale: Locale }) {
  const images = await marketplacePublicImageUrls(await getServerSupabase(), items.flatMap((i) => [i.image_id, ...(i.image_ids ?? [])]));
  return (
    <MarketplaceProviders>
      <MarketplaceImagesProvider images={images}>
        <ul className={`${styles.grid} ${styles.embedded}`}>
          {items.map((item) => (
            <li key={item.slug}><ProductCard item={item} locale={locale} /></li>
          ))}
        </ul>
      </MarketplaceImagesProvider>
    </MarketplaceProviders>
  );
}
