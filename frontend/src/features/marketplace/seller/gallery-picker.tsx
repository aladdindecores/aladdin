"use client";

import type { GalleryItem } from "@/server/actions/marketplace-seller";
import { GalleryDialog } from "./gallery-dialog";

/**
 * "Choose from the gallery": a dialog over the showroom's gallery. The chosen files come back as gallery items; the
 * caller shows them in the product (the same stored file, no new upload). At most `max` can be chosen, the free
 * slots of the product. A saved product can also choose one of the showroom's videos (`onPickVideo`).
 */
export function GalleryPicker({
  organizationId,
  max,
  kind = "image",
  onPick,
  onClose,
  onPickVideo,
}: {
  organizationId: string;
  max: number;
  kind?: "image" | "pdf";
  onPick: (items: GalleryItem[]) => void | Promise<void>;
  onClose: () => void;
  onPickVideo?: (videoId: string) => void | Promise<void>;
}) {
  return (
    <GalleryDialog
      organizationId={organizationId}
      max={max}
      kind={kind === "pdf" ? "pdf" : "image"}
      onPick={onPick}
      onClose={onClose}
      withVideos={onPickVideo !== undefined}
      onPickVideo={onPickVideo}
    />
  );
}
